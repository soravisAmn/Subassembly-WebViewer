// เว็บ viewer สำหรับ subassembly (ไฟล์ .cs ตัวจริงที่เขียนด้วย Civil 3D API)
// รัน (host): dotnet run --project SA.Web   แล้วเปิด http://localhost:5050
//
// ลำดับงาน:
//   1) อ่านไฟล์ .cs จากโฟลเดอร์ (SubassemblyFolder ใน appsettings.json) หรือรับ source จากปุ่ม Open .cs
//   2) คอมไพล์ด้วย Roslyn โดยอ้างอิงตัวจำลอง Civil 3D API (SA.Civil3DShim)
//   3) รัน GetLogicalNames / GetInputParameters / Draw กับ surface ที่ลากในเว็บ
//   4) ส่ง points / links / shapes / error กลับไปวาด
//
// แถบแก้โค้ดในเว็บใช้ /api/source (อ่าน), /api/save (บันทึกอัตโนมัติ) และ /api/new (ไฟล์ใหม่จาก template)
// เว็บนี้รันโค้ด C# ที่ส่งเข้ามาบนเครื่องนี้จริง จึงเปิดให้เข้าได้เฉพาะ localhost (ดู SA.Web/Properties/launchSettings.json)
//
// Round 12: this was SA.Web/Program.cs. A host now calls builder.AddSaStudio(...), app.UseSaStudio() and app.Run();
// the endpoints are grouped as the old file's sections (MapSaStudio). Routes, response shapes and status codes unchanged.

using System.Text.Json;
using System.Text.Json.Serialization;
using SA.Drawing;
using SA.Ai;
using SA.Hosting;

[assembly: System.Reflection.Metadata.MetadataUpdateHandler(typeof(HotReloadTracker))]

namespace SA.Hosting;

// Round 12: which product build this server is. Desktop = everything (what run-viewer.bat runs); Web = no Build, no AI chat,
// no MCP (the endpoints are not mapped: 404, and nothing is started for them). docs/architecture.md.
public enum Edition { Desktop, Web }

// What an edition switches. Derived from the edition; only tests set it directly (SaStudioOptions.Features).
// Round 15: Browser (library folders through the server) is on in both editions for now; a public web edition needs another
// storage layer (docs/architecture.md).
// Round 16: Underlay (Reference tab: images read from local files through the server) likewise, on in both editions.
public sealed record SaFeatures(bool Build, bool Ai, bool Mcp, bool Browser = true, bool Underlay = true)
{
    public static SaFeatures For(Edition e) => e == Edition.Web ? new(false, false, false, true, true) : new(true, true, true, true, true);
}

// What a host decides. Unset = read from the host's configuration exactly as SA.Web did before round 12.
public sealed class SaStudioOptions
{
    // folder for requests without a project handle; null = configuration "SubassemblyFolder" (default "..") against the content root
    public string? SubassemblyFolder { get; set; }
    // start folder of the web file dialog; null = configuration "ProjectsFolder"; used only when it exists, else SubassemblyFolder
    public string? ProjectsFolder { get; set; }
    // null = configuration "Edition" (desktop | web, --Edition=web on the command line); default desktop
    public Edition? Edition { get; set; }
    // shown by /api/info and the page (installers and window titles use the same names)
    public string ProductName { get; set; } = SaStudio.ProductWeb;
    // machine settings, recent projects, scratch\, chat-work\; null = SA_STUDIO_MACHINE_DIR or %LOCALAPPDATA%\SA-Studio
    public string? MachineDir { get; set; }
    // tests only: features other than the edition's
    public SaFeatures? Features { get; set; }
    // round 13: the host can show native file / folder dialogs (desktop shell, js/host.js); never in the web edition.
    // The page uses them only when window.saHost exists too (a plain browser on this server keeps the web dialog).
    public bool NativeDialogs { get; set; }
}

// what this server is (one per server)
public sealed record StudioInfo(Edition Edition, SaFeatures Features, string Product, string Version, string Folder, string StartFolder, string MachineDir,
                                bool NativeDialogs = false)
{
    public string EditionName => Edition == Edition.Web ? "web" : "desktop";
}

// the tab's project for an endpoint (null = handle unknown: the page re-opens its project)
sealed class Studio(SA.Projects.ProjectRegistry projects, StudioInfo info, DateTime startedAt)
{
    public SA.Projects.ProjectRegistry Projects => projects;
    public StudioInfo Info => info;
    public string Folder => info.Folder;
    public DateTime StartedAt => startedAt;
    // round 13: the chat's provider (set by MapAi), read by the setup check for Claude Code's state
    public SA.Ai.IAiProvider? AiProvider { get; set; }
    public SA.Projects.ProjectContext? Proj(HttpContext h) => projects.Get(SA.Projects.ProjectHttp.HandleOf(h));
}

public static class SaStudio
{
    // the two products (docs/ideas/IDEA#2.md §1)
    public const string ProductWeb = "SA Drawing Studio", ProductDesktop = "Subassembly Drawer";

    // version of this build (Directory.Build.props), e.g. "0.12.0"
    public static string AppVersion => typeof(SaStudio).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "0.0.0";

    // Services. Call on the builder before Build().
    public static WebApplicationBuilder AddSaStudio(this WebApplicationBuilder builder, Action<SaStudioOptions>? configure = null)
    {
        var o = new SaStudioOptions();
        configure?.Invoke(o);

        // the UI files are static web assets of this library: Development serves them by itself, any other environment
        // (the desktop host) needs this. A published app has them in its own wwwroot and this does nothing.
        if (!builder.Environment.IsDevelopment()) builder.WebHost.UseStaticWebAssets();

        builder.Services.ConfigureHttpJsonOptions(o =>
        {
            o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
            o.SerializerOptions.NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals;
        });
        // Round 8: SubassemblyFolder = the old fixed folder (requests without a project handle, until the page sends handles);
        // ProjectsFolder = start folder of the web file dialog (default: SubassemblyFolder)
        var folder = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath,
            o.SubassemblyFolder ?? builder.Configuration["SubassemblyFolder"] ?? ".."));
        var startFolder = (o.ProjectsFolder ?? builder.Configuration["ProjectsFolder"]) is { Length: > 0 } pf && Directory.Exists(pf) ? pf : folder;
        // Round 12: edition → features. The old switch Features:Ai (round 11) still works: off wins.
        var edition = o.Edition ?? builder.Configuration.GetValue("Edition", Edition.Desktop);
        var f = o.Features ?? SaFeatures.For(edition);
        f = f with { Ai = f.Ai && builder.Configuration.GetValue("Features:Ai", true) };
        var machineDir = Path.GetFullPath(o.MachineDir ?? SA.Build.BuildPaths.DefaultMachineDir());
        var info = new StudioInfo(edition, f, o.ProductName, AppVersion, folder, startFolder, machineDir, o.NativeDialogs && edition != Edition.Web);
        builder.Services.AddSingleton(info);
        builder.Services.AddSingleton(new SA.Projects.MachineFolder(machineDir));

        if (f.Mcp) SA.Mcp.McpSetup.AddSaMcp(builder.Services);
        builder.Services.AddSingleton<SubassemblyCompiler>();
        builder.Services.AddSingleton<SubassemblyRunner>();
        builder.Services.AddSingleton(sp => new AssemblyService(
            sp.GetRequiredService<SubassemblyCompiler>(), sp.GetRequiredService<SubassemblyRunner>(), folder));
        if (f.Build)
            builder.Services.AddSingleton(sp => new SA.Build.BuildEngine(
                sp.GetRequiredService<SubassemblyCompiler>(), sp.GetRequiredService<SubassemblyRunner>(), folder, machineDir));
        // projects open in browser tabs (handle in the X-SA-Project header); no handle = the old folder
        builder.Services.AddSingleton(sp =>
        {
            var reg = new SA.Projects.ProjectRegistry(folder, Path.Combine(machineDir, "scratch"));
            if (sp.GetService<SA.Mcp.PageHub>() is { } hub)   // no MCP (web edition): no page sockets
            {
                reg.SocketHandles = () => hub.Handles;
                hub.Focused = reg.Focused;
            }
            return reg;
        });
        return builder;
    }

    // Middleware (guard first), static UI files and every endpoint. Returns the page token (tests read it).
    public static SA.Security.ApiToken UseSaStudio(this WebApplication app)
    {
        var info = app.Services.GetRequiredService<StudioInfo>();
        var (folder, startFolder) = (info.Folder, info.StartFolder);
        var projects = app.Services.GetRequiredService<SA.Projects.ProjectRegistry>();   // links the page hub now
        SA.Projects.ProjectHttp.MapProjectApi(app, startFolder);

        // round 11: Host / Origin on every request + X-SA-Token on /api/* (serves index.html with the token)
        // round 12: + the edition meta, so the page knows before its first paint what to hide
        // round 14: + the language meta (machine setting uiLang, read per request)
        var token = SA.Security.ApiGuard.UseSaApiGuard(app, () => EditionMeta(info) + "\r\n" + LangMeta(SA.Build.MachineSettings.Load(info.MachineDir).UiLang));
        if (info.Features.Mcp)
        {
            SA.Mcp.McpSetup.UseSaMcpGuard(app);
            SA.Mcp.McpSetup.MapSaMcp(app);
        }
        app.UseDefaultFiles();
        // หน้าเว็บแยกเป็นหลายไฟล์ (css/, js/) -> ให้เบราว์เซอร์ถามทุกครั้งว่าไฟล์เปลี่ยนไหม กันได้ js เก่าปนกับ html ใหม่
        app.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "no-cache" });
        var startedAt = DateTime.Now;

        app.Logger.LogInformation("Subassembly folder: {Folder}", folder);

        app.MapSaStudio(new Studio(projects, info, startedAt));
        return token;
    }

    // features the edition switches off are not mapped at all (404)
    static void MapSaStudio(this WebApplication app, Studio s)
    {
        MapInfo(app, s);
        MapFiles(app, s);
        MapAssembly(app, s);
        MapRun(app, s);
        MapSource(app, s);
        MapDrawing(app, s);
        if (s.Info.Features.Build) { MapBuild(app, s); MapSetup(app, s); }   // round 13: the setup check is about Build
        if (s.Info.Features.Ai) MapAi(app, s);
        if (s.Info.Features.Browser) SA.Projects.BrowserHttp.MapBrowserApi(app, s.Info.MachineDir);   // round 15
        if (s.Info.Features.Underlay) SA.Projects.UnderlayHttp.MapUnderlayApi(app);                    // round 16
    }

    static object EditionJson(StudioInfo i) => new
    {
        edition = i.EditionName,
        features = new { build = i.Features.Build, ai = i.Features.Ai, mcp = i.Features.Mcp, browser = i.Features.Browser, underlay = i.Features.Underlay },
        appVersion = i.Version, product = i.Product,
        host = new { nativeDialogs = i.NativeDialogs },   // round 13
    };

    // <meta name="sa-edition" content="{json}"> for index.html (read by js/edition.js before anything is drawn)
    public static string EditionMeta(StudioInfo i) =>
        $"<meta name=\"sa-edition\" content=\"{System.Net.WebUtility.HtmlEncode(JsonSerializer.Serialize(EditionJson(i)))}\">";

    // <meta name="sa-lang" content="en|th"> for index.html (read by js/i18n.js before anything is drawn)
    public static string LangMeta(string lang) => $"<meta name=\"sa-lang\" content=\"{SA.Build.MachineSettings.LangOrNull(lang) ?? "en"}\">";

    static void MapInfo(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        var folder = s.Folder;
        var startedAt = s.StartedAt;
        var i = s.Info;
        app.MapGet("/api/info", (HttpContext h) =>
        {
            var p = Proj(h);
            return new
            {
                buildId = $"{startedAt:O}#{HotReloadTracker.Version}",
                folder = p?.ProjectDir ?? folder,
                project = p?.ProjectFile, readOnly = p?.ReadOnly ?? false, projectLost = p == null,
                // round 12
                edition = i.EditionName,
                features = new { build = i.Features.Build, ai = i.Features.Ai, mcp = i.Features.Mcp, browser = i.Features.Browser, underlay = i.Features.Underlay },
                appVersion = i.Version, product = i.Product,
                host = new { nativeDialogs = i.NativeDialogs },   // round 13
            };
        });
    }

    // รายการไฟล์ .cs และไฟล์ .assembly.json ในโฟลเดอร์ (ไม่รวมโฟลเดอร์ย่อย) พร้อมเวลาแก้ไขล่าสุด
    static void MapFiles(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        app.MapGet("/api/files", (HttpContext h) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            var folder = p.ProjectDir;
            List<object> List(string pattern) => Directory.Exists(folder)
                ? Directory.GetFiles(folder, pattern, SearchOption.TopDirectoryOnly)
                    .Select(f => new FileInfo(f))
                    .OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase)
                    .Select(f => new { name = f.Name, mtime = Mtime(f.FullName), size = f.Length })
                    .ToList<object>()
                : new List<object>();
            return Results.Ok(new { folder, files = List("*.cs"), assemblies = List("*.assembly.json") });
        });
    }

    // ---------------- assembly: ประกอบหลาย subassembly ----------------
    static void MapAssembly(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        app.MapPost("/api/assembly", (HttpContext h, AssemblyReq req, AssemblyService svc) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            return Results.Ok(new { items = svc.Run(req, n => p.Resolve(n, ".cs")) });
        });

        // เปิด / บันทึกไฟล์ .assembly.json ในโฟลเดอร์
        app.MapGet("/api/assembly-file", (HttpContext h, string name) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            var folder = p.ProjectDir;
            var file = FileUtil.AssemblyFileName(name);
            var path = file == null ? null : Path.Combine(folder, file);
            if (path == null || !File.Exists(path)) return Results.NotFound(new { message = $"file {name} not found" });
            return Results.Text(ReadShared(path), "application/json");
        });

        app.MapPost("/api/assembly-file", (HttpContext h, AssemblySaveRequest req) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            if (p.ReadOnly) return SA.Projects.ProjectHttp.ReadOnly();
            var folder = p.ProjectDir;
            var file = FileUtil.AssemblyFileName(req.Name);
            if (file == null) return Results.BadRequest(new { message = "wrong file name" });
            try
            {
                FileUtil.WriteText(Path.Combine(folder, file), JsonSerializer.Serialize(req.Content, new JsonSerializerOptions { WriteIndented = true }));
                return Results.Ok(new { name = file });
            }
            catch (Exception e)
            {
                return Results.BadRequest(new { message = $"{file} cannot be saved: {e.Message}" });
            }
        });
    }

    static void MapRun(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        app.MapPost("/api/run", (HttpContext h, RunRequest req, SubassemblyCompiler compiler, SubassemblyRunner runner) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            var folder = p.ProjectDir;
            // 1) หา source
            string source, name;
            if (!string.IsNullOrEmpty(req.Source))
            {
                source = req.Source;
                name = Path.GetFileName(req.SourceName ?? "opened.cs");
            }
            else if (!string.IsNullOrEmpty(req.File))
            {
                name = Path.GetFileName(req.File);
                var path = p.Resolve(req.File, ".cs");
                if (path == null || !File.Exists(path))
                    return Results.Ok(new { ok = false, stage = "file", message = $"file {req.File} not found in folder {folder}" });
                source = ReadShared(path);
            }
            else
                return Results.Ok(new { ok = false, stage = "file", message = "no .cs file selected" });

            // 2) คอมไพล์
            var compiled = compiler.Compile(source, name);
            if (!compiled.Success)
                return Results.Ok(new { ok = false, stage = "compile", file = name, diagnostics = compiled.Diagnostics, compileMs = compiled.CompileMs });

            if (compiled.Classes.Count == 0)
                return Results.Ok(new
                {
                    ok = false, stage = "class", file = name, diagnostics = compiled.Diagnostics,
                    message = "no subassembly class found (it must be a public class with a method public void Draw() with no parameters)"
                });

            var type = compiled.Classes.FirstOrDefault(t => t.FullName == req.ClassName) ?? compiled.Classes[0];

            // 3) รัน
            var output = runner.Run(type, req.Params, req.World ?? new WorldInput());
            return Results.Ok(new
            {
                ok = true,
                file = name,
                classes = compiled.Classes.Select(c => c.FullName).ToList(),
                warnings = compiled.Diagnostics,
                compileMs = compiled.CompileMs,
                result = output
            });
        });
    }

    // ---------------- แถบแก้โค้ด: อ่าน / บันทึก / สร้างไฟล์ .cs ในโฟลเดอร์ ----------------
    // mtime ส่งเป็นข้อความ (ticks) เพราะตัวเลขขนาดนี้ JavaScript เก็บได้ไม่ครบทุกหลัก
    static void MapSource(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        app.MapGet("/api/source", (HttpContext h, string file) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            var folder = p.ProjectDir;
            var path = p.Resolve(file, ".cs");
            if (path == null) return Results.Ok(new { ok = false, message = $"wrong file name: {file}" });
            if (!File.Exists(path)) return Results.Ok(new { ok = false, message = $"file {file} not found in folder {folder}" });
            return Results.Ok(new { ok = true, file, source = ReadShared(path), mtime = Mtime(path) });
        });

        // บันทึกทับไฟล์เดิม: ถ้าไฟล์ถูกแก้จากโปรแกรมอื่นหลัง baseMtime จะไม่เขียนทับ (ตอบ conflict) เว้นแต่ force = true
        app.MapPost("/api/save", (HttpContext h, SaveRequest req) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            if (p.ReadOnly) return SA.Projects.ProjectHttp.ReadOnly();
            var path = p.Resolve(req.File, ".cs");
            if (path == null) return Results.Ok(new { ok = false, message = $"wrong file name: {req.File}" });
            if (req.Source == null) return Results.Ok(new { ok = false, message = "nothing to save" });

            if (File.Exists(path) && !req.Force && !string.IsNullOrEmpty(req.BaseMtime) && Mtime(path) != req.BaseMtime)
            {
                var disk = ReadShared(path);
                if (disk != req.Source)
                    return Results.Ok(new { ok = false, conflict = true, mtime = Mtime(path), source = disk,
                                            message = $"{Path.GetFileName(path)} was changed by another program after it was opened in the web app" });
            }

            try
            {
                FileUtil.WriteText(path, req.Source);
                return Results.Ok(new { ok = true, file = req.File, mtime = Mtime(path) });
            }
            catch (Exception e)
            {
                return Results.Ok(new { ok = false, message = $"{Path.GetFileName(path)} cannot be saved: {e.Message}" });
            }
        });

        // สร้างไฟล์ .cs ใหม่จาก template (ไม่เขียนทับไฟล์ที่มีอยู่)
        app.MapPost("/api/new", (HttpContext h, NewRequest req) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            if (p.ReadOnly) return SA.Projects.ProjectHttp.ReadOnly();
            var name = (req.Name ?? "").Trim();
            if (name.Length > 0 && !name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) name += ".cs";
            var path = FolderFile(p.ProjectDir, name);
            if (path == null) return Results.Ok(new { ok = false, message = $"a file cannot have this name: {req.Name}" });
            if (File.Exists(path)) return Results.Ok(new { ok = false, message = $"a file named {Path.GetFileName(path)} already exists" });
            try
            {
                FileUtil.WriteText(path, SubassemblyTemplate.Create(Path.GetFileNameWithoutExtension(path)));
                return Results.Ok(new { ok = true, file = Path.GetFileName(path), mtime = Mtime(path) });
            }
            catch (Exception e)
            {
                return Results.Ok(new { ok = false, message = $"the file cannot be created: {e.Message}" });
            }
        });
    }

    // ---------------- ส่วนที่วาดในเว็บ (DrawingSpec) -> โค้ด C# ----------------
    static void MapDrawing(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        // ดูโค้ดที่สร้าง (แถบโค้ด read-only): ไม่มีไฟล์ = ทั้งไฟล์ใหม่; มีไฟล์ที่มีช่วง SA-DRAWING = ไฟล์เดิมที่แทนช่วงนั้นแล้ว
        app.MapPost("/api/drawing/code", (HttpContext h, DrawingReq req) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            try
            {
                var spec = DrawingSpec.Parse(req.Spec);
                var raw = req.Spec.GetRawText();
                var path = string.IsNullOrEmpty(req.File) ? null : p.Resolve(req.File, ".cs");
                if (path != null && File.Exists(path))
                {
                    var src = ReadShared(path);
                    var block = CodeGenerator.FindBlock(src);
                    if (block == null) return Results.Ok(new { ok = false, message = $"{Path.GetFileName(path)} has no SA-DRAWING block yet (hand-written file: Milestone 4)" });
                    return Results.Ok(new { ok = true, source = CodeGenerator.ReplaceBlock(src, block, CodeGenerator.GenerateBlock(spec, raw, block.Indent)) });
                }
                var name = req.FileName ?? spec.ClassName + ".cs";
                return Results.Ok(new { ok = true, source = CodeGenerator.GenerateFile(spec, raw, Path.GetFileName(name)) });
            }
            catch (Exception e) when (e is FormatException or JsonException)
            {
                return Results.Ok(new { ok = false, message = "the code cannot be generated: " + e.Message });
            }
        });

        // อ่านส่วนที่วาดกลับจากไฟล์ (sa-spec) ตอน import / เปิด project
        app.MapGet("/api/drawing/spec", (HttpContext h, string file) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            var path = p.Resolve(file, ".cs");
            if (path == null || !File.Exists(path)) return Results.Ok(new { ok = false, message = $"file {file} not found" });
            var block = CodeGenerator.FindBlock(ReadShared(path));
            if (block?.SpecJson == null) return Results.Ok(new { ok = true, spec = (JsonElement?)null, edited = false });
            try
            {
                using var doc = JsonDocument.Parse(block.SpecJson);
                return Results.Ok(new { ok = true, spec = (JsonElement?)doc.RootElement.Clone(), edited = !CodeGenerator.BlockMatchesSpec(block) });
            }
            catch (JsonException e)
            {
                return Results.Ok(new { ok = false, message = $"sa-spec in {file} cannot be read: {e.Message}" });
            }
        });

        // Save .cs: ไฟล์ยังไม่มี = สร้างทั้งไฟล์; มีช่วง SA-DRAWING = แทนที่เฉพาะช่วงนั้น (ส่วนอื่นไม่เปลี่ยนแม้แต่ไบต์เดียว)
        //   ชื่อซ้ำกับไฟล์ที่ไม่มีช่วงนี้ -> ถาม (overwrite) · ช่วงในไฟล์ถูกแก้ด้วยมือ -> ถาม (force)
        app.MapPost("/api/drawing/save", (HttpContext h, DrawingReq req) =>
        {
            var p = Proj(h);
            if (p == null) return SA.Projects.ProjectHttp.Lost();
            if (p.ReadOnly) return SA.Projects.ProjectHttp.ReadOnly();
            var path = p.Resolve(req.File, ".cs");
            if (path == null) return Results.Ok(new { ok = false, message = $"a file cannot have this name: {req.File}" });
            var name = Path.GetFileName(path);
            try
            {
                var spec = DrawingSpec.Parse(req.Spec);
                var raw = req.Spec.GetRawText();
                string text;
                bool created = false;
                if (!File.Exists(path))
                {
                    text = CodeGenerator.GenerateFile(spec, raw, name);
                    created = true;
                }
                else
                {
                    var src = ReadShared(path);
                    var block = CodeGenerator.FindBlock(src);
                    if (req.Rename && block?.SpecJson != null)
                    {
                        // Build dialog: namespace / class renamed (Logic API setClassName) -> rename them outside SA-DRAWING too
                        if (!req.Force && !CodeGenerator.BlockMatchesSpec(block))
                            return Results.Ok(new { ok = false, edited = true, message = $"the SA-DRAWING block in {name} was edited by hand (it does not match sa-spec)" });
                        var old = DrawingSpec.Parse(block.SpecJson);
                        string Ns(DrawingSpec d) => string.IsNullOrWhiteSpace(d.Namespace) ? "TestSubassembly" : d.Namespace!;
                        var renamed = CodeGenerator.RenameClass(src, Ns(old), old.ClassName, Ns(spec), spec.ClassName);
                        var b2 = CodeGenerator.FindBlock(renamed)!;
                        text = CodeGenerator.ReplaceBlock(renamed, b2, CodeGenerator.GenerateBlock(spec, raw, b2.Indent));
                        var missing = CodeGenerator.MissingCalls(text, spec);
                        if (missing.Count > 0)
                            return Results.Ok(new { ok = false, message = $"the rename in {name} is incomplete ({string.Join(", ", missing)} not found): rename it in the code yourself" });
                    }
                    else if (block == null)
                    {
                        if (!req.Overwrite)
                            return Results.Ok(new { ok = false, exists = true, message = $"a file named {name} already exists and was not made by the web app" });
                        text = CodeGenerator.GenerateFile(spec, raw, name);
                    }
                    else
                    {
                        if (!req.Force && !CodeGenerator.BlockMatchesSpec(block))
                            return Results.Ok(new { ok = false, edited = true, message = $"the SA-DRAWING block in {name} was edited by hand (it does not match sa-spec)" });
                        var miss = CodeGenerator.MissingCalls(src, spec);
                        if (miss.Count > 0)
                            return Results.Ok(new { ok = false, message = $"{name} has no line {string.Join(", ", miss)} that calls the drawing: inserting it by itself comes in Milestone 4" });
                        text = CodeGenerator.ReplaceBlock(src, block, CodeGenerator.GenerateBlock(spec, raw, block.Indent));
                    }
                }
                FileUtil.WriteText(path, text);
                return Results.Ok(new { ok = true, file = req.File, created, mtime = Mtime(path) });
            }
            catch (Exception e) when (e is FormatException or JsonException)
            {
                return Results.Ok(new { ok = false, message = "the code cannot be generated: " + e.Message });
            }
            catch (IOException e)
            {
                return Results.Ok(new { ok = false, message = $"{name} cannot be saved: {e.Message}" });
            }
        });
    }

    // ---------------- Build (round 7): DLL for Civil 3D from the files of a project ----------------
    // versions = Civil 3D installs found + whether this machine can build them; plan = files / classes / checks (no build);
    // build = dotnet build per ticked version (docs/build.md)
    static void MapBuild(WebApplication app, Studio st)
    {
        var Proj = st.Proj;
        app.MapGet("/api/build/versions", (SA.Build.BuildEngine eng) => new { versions = eng.Installs() });

        // the tab's project folder (round 8); a read-only tab cannot build (a build writes build\ next to the project)
        SA.Build.BuildEngine? Eng(HttpContext h, SA.Build.BuildEngine eng) { var p = Proj(h); return p == null ? null : eng.For(p.ProjectDir, p.Referenced.Contains); }

        app.MapPost("/api/build/plan", (HttpContext h, SA.Build.BuildRequest req, SA.Build.BuildEngine eng) =>
            Eng(h, eng) is { } e ? Results.Ok(e.Plan(req)) : SA.Projects.ProjectHttp.Lost());

        app.MapPost("/api/build", (HttpContext h, SA.Build.BuildRequest req, SA.Build.BuildEngine eng) =>
            Proj(h) is { ReadOnly: true } ? SA.Projects.ProjectHttp.ReadOnly() : Eng(h, eng) is { } e ? Results.Ok(e.Build(req)) : SA.Projects.ProjectHttp.Lost());

        // source package (zip for a machine with Civil 3D): build\<DLL>\<DLL>-source.zip next to the project, no build here
        app.MapPost("/api/build/source", (HttpContext h, SA.Build.BuildRequest req, SA.Build.BuildEngine eng) =>
            Proj(h) is { ReadOnly: true } ? SA.Projects.ProjectHttp.ReadOnly() : Eng(h, eng) is { } e ? Results.Ok(e.SourcePackage(req)) : SA.Projects.ProjectHttp.Lost());

        // pre-build checks for the dialog (simulator runs, codes, locked / same-name DLL, parameter changes); no build
        app.MapPost("/api/build/check", (HttpContext h, SA.Build.CheckRequest req, SA.Build.BuildEngine eng) =>
            Eng(h, eng) is { } e ? Results.Ok(e.Check(req)) : SA.Projects.ProjectHttp.Lost());

        // machine settings (Copy-to folder): %LOCALAPPDATA%\SA-Studio\settings.json, never in a project
        app.MapGet("/api/build/settings", (SA.Build.BuildEngine eng) => SA.Build.MachineSettings.Load(eng.MachineDir));
        app.MapPost("/api/build/settings", (SA.Build.MachineSettings s, SA.Build.BuildEngine eng) =>
        {
            s.CopyTo = string.IsNullOrWhiteSpace(s.CopyTo) ? null : s.CopyTo.Trim();
            var err = s.CopyToOn ? SA.Build.MachineSettings.CopyToError(s.CopyTo) : null;
            if (err != null) return Results.Ok(new { ok = false, message = "Copy to: " + err });
            // round 8: only the Copy-to fields change here (the settings dialog owns the rest)
            SA.Build.MachineSettings.Update(eng.MachineDir, m => { m.CopyTo = s.CopyTo; m.CopyToOn = s.CopyToOn; });
            return Results.Ok(new { ok = true });
        });
    }

    // Round 11: in-app AI chat (docs/ai-chat.md). Mapped only when the edition has AI (round 12; Features:Ai = off still wins).
    // Round 13: is this PC ready for Build? (docs/architecture.md "Setup check"). Reads only; never installs or downloads.
    //   GET  /api/setup/check -> Civil 3D rows, .NET SDKs, Claude Code state (no account data), setupSeen
    //   POST /api/setup/seen  -> the first-run dialog was shown
    static void MapSetup(WebApplication app, Studio s)
    {
        app.MapGet("/api/setup/check", async (HttpContext h, SA.Build.BuildEngine eng) =>
        {
            var r = SA.Build.SetupCheck.Build(eng.Installs(), SA.Build.C3DVersions.SdkVersions());
            object? claude = null;
            if (s.Info.Features.Ai && s.AiProvider is { } ai)
            {
                var st = await ai.StatusAsync();
                claude = new { state = st.State, version = st.Version };   // no message / plan: they can name the account
            }
            var m = SA.Build.MachineSettings.Load(s.Info.MachineDir);
            return Results.Ok(new
            {
                ok = true, product = s.Info.Product, version = s.Info.Version, edition = s.Info.EditionName,
                os = System.Runtime.InteropServices.RuntimeInformation.OSDescription,
                runtime = System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription,
                civil3d = r.Civil3D, sdks = r.Sdks, anyCivil3D = r.AnyCivil3D, buildReady = r.BuildReady, summary = r.Summary,
                c3dInstall = m.C3dInstall, claude, setupSeen = m.SetupSeen,
            });
        });
        app.MapPost("/api/setup/seen", () =>
        {
            SA.Build.MachineSettings.Update(s.Info.MachineDir, m => m.SetupSeen = true);
            return Results.Ok(new { ok = true });
        });
    }

    static void MapAi(WebApplication app, Studio s)
    {
        var Proj = s.Proj;
        var projects = s.Projects;
        var machineDir = s.Info.MachineDir;   // = BuildEngine.MachineDir, as before round 12
        var claude = new SA.Ai.ClaudeCodeProvider(machineDir, () => SA.Build.MachineSettings.Load(machineDir).ClaudePath);
        s.AiProvider = claude;
        var chats = new SA.Ai.AiChats();
        var features = new SA.Ai.Features { Ai = s.Info.Features.Ai };
        projects.Closed += h => chats.Stop(h);   // tab closed: its running answer stops (the broken stream stops it too)
        app.MapChatHistory(features, h => Proj(h));   // round 11 M4: {project}.chat.json
        app.MapAiApi(features, claude, chats, h =>
        {
            var p = Proj(h);
            return (SA.Projects.ProjectHttp.HandleOf(h) ?? "", p?.ProjectFile, p?.ProjectFile == null ? null : p.Name);
        });
    }

    // ชื่อไฟล์ .cs ที่อยู่ชั้นบนสุดของโฟลเดอร์เท่านั้น (กันชื่อที่พาออกนอกโฟลเดอร์ เช่น ..\x.cs)
    static string? FolderFile(string folder, string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        name = name.Trim();
        if (name != Path.GetFileName(name) || name.StartsWith('.') || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
        if (!name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) || name.Length <= 3) return null;
        var full = Path.GetFullPath(Path.Combine(folder, name));
        return string.Equals(Path.GetDirectoryName(full), folder.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase) ? full : null;
    }

    static string Mtime(string path) => File.GetLastWriteTimeUtc(path).Ticks.ToString();

    // อ่านไฟล์แม้ editor กำลังเปิด/เขียนอยู่
    static string ReadShared(string path)
    {
        for (int i = 0; ; i++)
        {
            try
            {
                using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var sr = new StreamReader(fs);
                return sr.ReadToEnd();
            }
            catch (IOException) when (i < 5) { Thread.Sleep(80); }
        }
    }
}

record SaveRequest(string? File, string? Source, string? BaseMtime, bool Force);
record NewRequest(string? Name);
record AssemblySaveRequest(string? Name, JsonElement Content);
record DrawingReq(JsonElement Spec, string? File, string? FileName, bool Overwrite, bool Force, bool Rename = false);

record RunRequest(string? File, string? Source, string? SourceName, string? ClassName,
                  Dictionary<string, JsonElement>? Params, WorldInput? World);

// นับจำนวนครั้งที่ dotnet watch ทำ hot reload ของตัวเว็บเอง
internal static class HotReloadTracker
{
    public static int Version;
    public static void ClearCache(Type[]? types) { }
    public static void UpdateApplication(Type[]? types) => Interlocked.Increment(ref Version);
}

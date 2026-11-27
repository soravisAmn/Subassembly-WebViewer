// Round 8: endpoints for project folders (design section 2.2). Localhost only, like the rest of the server.
//   GET  /api/fs/list?path=        drives + recent folders, or one folder: sub-folders + *.assembly.json / *.style.json / *.cs / *.png / *.zip
//                                  (&images=1, round 16: sub-folders + *.png *.jpg *.jpeg *.webp *.bmp)
//   POST /api/project/open         {path, tab}         -> handle (header X-SA-Project from then on), v3 content, migration report
//   POST /api/project/new          {parent, name, tab} -> parent\name\name.assembly.json, opened
//   POST /api/project/save         {content, path?}    -> writes v3 (path = Save as; item paths rebased to the new folder)
//   POST /api/project/scratch      {tab}               -> handle for no project (scratch folder in the machine folder)
//   POST /api/project/close                            -> releases the handle
//   POST /api/project/relink       {path, sep?}        -> relative path of a .cs / .style.json chosen for a missing one (or Open style file…)
//   POST /api/project/pack         {content, out, includeBuild, dryRun} -> zip of the project (ProjectPack.cs)
//   GET  /api/style?file=          the project's style file text (round 10; *.style.json, same path rules as the .cs files)
//   POST /api/style/save           {file, text}        -> writes *.style.json (valid JSON object; not in a read-only tab / without a project file)
//   GET/POST /api/settings                             -> machine settings (%LOCALAPPDATA%\SA-Studio\settings.json)
// Read only for the file system except: project files (*.assembly.json), style files (*.style.json) and the new project folder. No delete.

using System.Text.Json;
using System.Text.Json.Nodes;
using SA.Build;

namespace SA.Projects;

public record OpenReq(string? Path, string? Tab);
public record NewProjectReq(string? Parent, string? Name, string? Tab);
public record SaveProjectReq(JsonObject? Content, string? Path);
public record RelinkReq(string? Path, string? Sep);
public record ScratchReq(string? Tab);
public record StyleSaveReq(string? File, string? Text);
// Round 12: the machine folder (settings.json, recent projects, scratch\) as a service, so project endpoints work without
// BuildEngine (the web edition has no Build). Same folder as BuildEngine.MachineDir (SA_STUDIO_MACHINE_DIR or %LOCALAPPDATA%\SA-Studio).
public sealed record MachineFolder(string Dir);

public static class ProjectHttp
{
    public const string Header = "X-SA-Project";

    public static string? HandleOf(HttpContext h) => h.Request.Headers[Header].FirstOrDefault();

    public static IResult Lost() => Results.Json(new { ok = false, projectLost = true, message = "the server no longer knows the project of this tab (just restarted?): open the project again" }, statusCode: 409);
    public static IResult ReadOnly() => Results.Json(new { ok = false, readOnly = true, message = "this project is open in another tab: this tab is read-only" }, statusCode: 409);
    static IResult Fail(string message) => Results.Ok(new { ok = false, message });

    static readonly string[] ListExts = { ".assembly.json", ".style.json", ".cs", ".png", ".zip" };

    static bool IsProjectPath(string? p) => !string.IsNullOrWhiteSpace(p) && Path.IsPathFullyQualified(p)
        && p.EndsWith(ProjectFile.Ext, StringComparison.OrdinalIgnoreCase) && Path.GetFileName(p).Length > ProjectFile.Ext.Length;

    static bool ValidName(string? n) => !string.IsNullOrWhiteSpace(n) && n.Trim() == n && !n.StartsWith('.') && !n.EndsWith('.')
        && n.IndexOfAny(Path.GetInvalidFileNameChars()) < 0;

    // GET /api/fs/list
    //   images = true (round 16, Reference › Attach): folders + *.png *.jpg *.jpeg *.webp *.bmp only
    public static object List(string? path, MachineSettings settings, string startFolder, bool images = false)
    {
        var exts = images ? Underlay.Exts : ListExts;
        if (string.IsNullOrWhiteSpace(path))
        {
            var drives = DriveInfo.GetDrives().Where(d => d.IsReady).Select(d => new { name = d.Name.TrimEnd('\\'), path = d.Name, kind = "drive" });
            var recent = settings.Recent.Select(r => Path.GetDirectoryName(r)!).Distinct(StringComparer.OrdinalIgnoreCase)
                .Select(d => new { name = Path.GetFileName(d), path = d, kind = Directory.Exists(d) ? "recent" : "missing" });
            return new { ok = true, path = (string?)null, parent = (string?)null, start = startFolder, entries = drives.Concat(recent).ToList() };
        }
        if (!Path.IsPathFullyQualified(path) || !Directory.Exists(path)) return new { ok = false, message = $"folder {path} not found" };
        var dir = new DirectoryInfo(Path.GetFullPath(path));
        try
        {
            var hidden = FileAttributes.Hidden | FileAttributes.System;
            var folders = dir.EnumerateDirectories().Where(d => (d.Attributes & hidden) == 0 && !d.Name.StartsWith('.'))
                .OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
                .Select(d => new { name = d.Name, path = d.FullName, kind = "folder", size = (long?)null, mtime = (string?)null });
            var files = dir.EnumerateFiles().Where(f => (f.Attributes & hidden) == 0 && !f.Name.StartsWith('.') && exts.Any(e => f.Name.EndsWith(e, StringComparison.OrdinalIgnoreCase)))
                .OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase)
                .Select(f => new { name = f.Name, path = f.FullName, kind = f.Name.EndsWith(ProjectFile.Ext, StringComparison.OrdinalIgnoreCase) ? "project" : f.Name.EndsWith(ProjectFile.StyleExt, StringComparison.OrdinalIgnoreCase) ? "style" : f.Extension.TrimStart('.').ToLowerInvariant(),
                                   size = (long?)f.Length, mtime = (string?)f.LastWriteTimeUtc.Ticks.ToString() });
            return new { ok = true, path = dir.FullName, parent = dir.Parent?.FullName, start = startFolder, entries = folders.Concat(files).ToList() };
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException)
        {
            return new { ok = false, message = $"folder {path} cannot be read: {e.Message}" };
        }
    }

    static object Opened(ProjectContext ctx, ProjectOpenResult r) => new
    {
        ok = true, handle = ctx.Handle, readOnly = ctx.ReadOnly,
        warning = ctx.ReadOnly ? "this project is open in another tab: opened read-only (cannot be saved)" : null,
        path = ctx.ProjectFile, dir = ctx.ProjectDir, name = ctx.Name,
        content = r.Content, fromVersion = r.FromVersion, changed = r.Changed, questions = r.Questions, missing = r.Missing,
    };

    // Opens a project file for a tab (also used by tests)
    public static object Open(ProjectRegistry reg, string machineDir, OpenReq req)
    {
        if (!IsProjectPath(req.Path)) return new { ok = false, message = "it must be a full path of a *.assembly.json file" };
        var path = Path.GetFullPath(req.Path!);
        if (!File.Exists(path)) return new { ok = false, missingProject = true, message = $"file {path} not found" };
        ProjectOpenResult r;
        try { r = ProjectFile.Open(FileUtil.ReadShared(path), Path.GetDirectoryName(path)!); }
        catch (Exception e) when (e is JsonException or FormatException) { return new { ok = false, message = $"{Path.GetFileName(path)} cannot be read: {e.Message}" }; }
        var ctx = reg.Open(path, req.Tab, ProjectFile.Referenced(r.Content, Path.GetDirectoryName(path)!));
        Underlay.Register(ctx, r.Content, replace: true);   // round 16: the images this tab may load
        MachineSettings.Update(machineDir, s => s.AddRecent(path));
        return Opened(ctx, r);
    }

    public static object New(ProjectRegistry reg, string machineDir, NewProjectReq req)
    {
        if (string.IsNullOrWhiteSpace(req.Parent) || !Path.IsPathFullyQualified(req.Parent) || !Directory.Exists(req.Parent))
            return new { ok = false, message = $"folder {req.Parent} not found" };
        if (!ValidName(req.Name)) return new { ok = false, message = $"a project cannot have this name: {req.Name}" };
        var dir = Path.Combine(Path.GetFullPath(req.Parent), req.Name!);
        var path = Path.Combine(dir, req.Name + ProjectFile.Ext);
        if (File.Exists(path)) return new { ok = false, message = $"project {path} already exists" };
        var content = new JsonObject
        {
            ["version"] = ProjectFile.Version,
            ["assemblies"] = new JsonArray(new JsonObject { ["id"] = "a1", ["name"] = req.Name, ["baseline"] = new JsonObject { ["x"] = 0, ["y"] = 0 }, ["items"] = new JsonArray() }),
            ["scenarios"] = new JsonArray(),
        };
        try
        {
            Directory.CreateDirectory(dir);
            FileUtil.WriteText(path, ProjectFile.Serialize(content));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return new { ok = false, message = $"the project cannot be created: {e.Message}" }; }
        return Open(reg, machineDir, new OpenReq(path, req.Tab));
    }

    public static object Save(ProjectRegistry reg, string machineDir, ProjectContext ctx, SaveProjectReq req)
    {
        if (req.Content == null) return new { ok = false, message = "nothing to save" };
        var err = ProjectFile.Validate(req.Content);
        if (err != null) return new { ok = false, message = err };
        var path = ctx.ProjectFile;
        // round 11 M4: Save as takes the AI chat history along (copied, the old one stays); computed before the paths change
        var oldChat = ctx.ProjectFile != null ? ProjectFile.ChatPath(req.Content, ctx.ProjectDir, ctx.Name) : null;
        if (!string.IsNullOrWhiteSpace(req.Path))
        {
            if (!IsProjectPath(req.Path)) return new { ok = false, message = "it must be a full path of a *.assembly.json file" };
            var newPath = Path.GetFullPath(req.Path);
            var newDir = Path.GetDirectoryName(newPath)!;
            if (!Directory.Exists(Path.GetDirectoryName(newDir))) return new { ok = false, message = $"folder {Path.GetDirectoryName(newDir)} not found" };
            var bad = ProjectFile.Rebase(req.Content, ctx.ProjectDir, newDir);
            if (bad.Count > 0) return new { ok = false, message = $"files cannot be referenced relative to the new folder (another drive): {string.Join(", ", bad)}" };
            if (!reg.Move(ctx, newPath)) return new { ok = false, message = $"{Path.GetFileName(newPath)} is open in another tab" };
            path = newPath;
        }
        if (path == null) return new { ok = false, needPath = true, message = "no project file yet: use Save as" };
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            FileUtil.WriteText(path, ProjectFile.Serialize(req.Content));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return new { ok = false, message = $"{Path.GetFileName(path)} cannot be saved: {e.Message}" }; }
        if (oldChat != null && File.Exists(oldChat) && ProjectFile.ChatPath(req.Content, ctx.ProjectDir, ctx.Name) is var newChat
            && !string.Equals(oldChat, newChat, StringComparison.OrdinalIgnoreCase) && !File.Exists(newChat))
        {
            try { File.Copy(oldChat, newChat); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            SA.Ai.ChatFiles.CopyFolder(SA.Ai.ChatFiles.FolderOf(oldChat), SA.Ai.ChatFiles.FolderOf(newChat));   // round 11b: attachments too
        }
        ctx.Referenced = ProjectFile.Referenced(req.Content, ctx.ProjectDir);
        Underlay.Register(ctx, req.Content, replace: false);   // round 16: ids of this session stay (Undo of Remove)
        MachineSettings.Update(machineDir, s => s.AddRecent(path));
        return new { ok = true, path, dir = ctx.ProjectDir, name = ctx.Name, content = req.Content };
    }

    public static object Relink(ProjectContext ctx, RelinkReq req)
    {
        if (string.IsNullOrWhiteSpace(req.Path) || !Path.IsPathFullyQualified(req.Path)
            || !(req.Path.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) || req.Path.EndsWith(ProjectFile.StyleExt, StringComparison.OrdinalIgnoreCase)))
            return new { ok = false, message = "it must be a full path of a .cs or .style.json file" };
        var full = Path.GetFullPath(req.Path);
        if (!File.Exists(full)) return new { ok = false, message = $"file {full} not found" };
        var rel = ProjectPaths.ToRelative(ctx.ProjectDir, full, req.Sep == "/" ? '/' : '\\');
        if (rel == null) return new { ok = false, message = "the file is on another drive than the project: copy it into the project folder first" };
        ctx.Referenced.Add(full);
        return new { ok = true, file = rel, outside = !ProjectPaths.IsInside(ctx.ProjectDir, full) };
    }

    // GET /api/style?file=   the style file of the project (relative path; outside the folder only when the project references it)
    public static object StyleRead(ProjectContext ctx, string? file)
    {
        var path = ctx.Resolve(file, ProjectFile.StyleExt);
        if (path == null) return new { ok = false, message = $"wrong style file name (it must be *.style.json): {file}" };
        if (!File.Exists(path)) return new { ok = false, notFound = true, message = $"file {file} not found" };
        try { return new { ok = true, file, text = FileUtil.ReadShared(path) }; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return new { ok = false, message = $"{Path.GetFileName(path)} cannot be read: {e.Message}" }; }
    }

    // POST /api/style/save   {file, text}: only *.style.json, only valid JSON objects, same path rules as reading
    public static object StyleSave(ProjectContext ctx, StyleSaveReq req)
    {
        if (ctx.ReadOnly) return new { ok = false, readOnly = true, message = "This project is open in another tab, so this tab cannot save the style" };
        if (ctx.ProjectFile == null) return new { ok = false, message = "Save the project first: the style file sits next to the project file" };
        var path = ctx.Resolve(req.File, ProjectFile.StyleExt);
        if (path == null) return new { ok = false, message = $"a style file cannot have this name (it must be *.style.json): {req.File}" };
        if (string.IsNullOrWhiteSpace(req.Text)) return new { ok = false, message = "nothing to save" };
        if (req.Text.Length > 1_000_000) return new { ok = false, message = "the style file is too large" };
        try
        {
            using var doc = JsonDocument.Parse(req.Text);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return new { ok = false, message = "the style file must be a JSON object" };
        }
        catch (JsonException e) { return new { ok = false, message = $"the style file is not JSON: {e.Message}" }; }
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            FileUtil.WriteText(path, req.Text.ReplaceLineEndings("\r\n"));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return new { ok = false, message = $"{Path.GetFileName(path)} cannot be saved: {e.Message}" }; }
        return new { ok = true, file = req.File };
    }

    static object SettingsView(MachineSettings s, string startFolder) => new
    {
        s.CopyTo, s.CopyToOn, s.C3dInstall, s.ReopenLast, s.StartFolder, s.Recent, s.UiLang,
        recentInfo = s.Recent.Select(r => new { path = r, name = Path.GetFileName(r)[..^ProjectFile.Ext.Length], exists = File.Exists(r) }),
        startEffective = string.IsNullOrWhiteSpace(s.StartFolder) ? startFolder : s.StartFolder,
    };

    public static void MapProjectApi(this WebApplication app, string startFolder)
    {
        app.MapGet("/api/fs/list", (string? path, string? images, MachineFolder machine) => List(path, MachineSettings.Load(machine.Dir), startFolder, images == "1"));

        app.MapPost("/api/project/open", (OpenReq req, ProjectRegistry reg, MachineFolder machine) => Open(reg, machine.Dir, req));
        app.MapPost("/api/project/new", (NewProjectReq req, ProjectRegistry reg, MachineFolder machine) => New(reg, machine.Dir, req));
        app.MapPost("/api/project/save", (HttpContext h, SaveProjectReq req, ProjectRegistry reg, MachineFolder machine) =>
        {
            var ctx = reg.Get(HandleOf(h));
            if (ctx == null) return Lost();
            if (ctx.Legacy) return Fail("no project open yet (use Open / New project)");
            if (ctx.ReadOnly) return ReadOnly();
            return Results.Ok(Save(reg, machine.Dir, ctx, req));
        });
        app.MapPost("/api/project/scratch", (ScratchReq req, ProjectRegistry reg) =>
        {
            Directory.CreateDirectory(reg.ScratchDir);
            var c = reg.Open(null, req.Tab);
            return Results.Ok(new { ok = true, handle = c.Handle, readOnly = false, dir = c.ProjectDir });
        });
        // Pack project (M4): dry run = the list for the dialog; a read-only tab may pack (it only reads the project)
        app.MapPost("/api/project/pack", (HttpContext h, PackReq req, ProjectRegistry reg) =>
        {
            var ctx = reg.Get(HandleOf(h));
            if (ctx == null) return Lost();
            if (ctx.Legacy) return Fail("no project open yet");
            return Results.Ok(ProjectPack.Pack(ctx, req));
        });
        app.MapPost("/api/project/close", (HttpContext h, ProjectRegistry reg) => { reg.Close(HandleOf(h)); return Results.Ok(new { ok = true }); });
        app.MapPost("/api/project/relink", (HttpContext h, RelinkReq req, ProjectRegistry reg) =>
        {
            var ctx = reg.Get(HandleOf(h));
            if (ctx == null) return Lost();
            if (ctx.ReadOnly) return ReadOnly();
            return Results.Ok(Relink(ctx, req));
        });

        app.MapGet("/api/style", (HttpContext h, string? file, ProjectRegistry reg) =>
        {
            var ctx = reg.Get(HandleOf(h));
            return ctx == null ? Lost() : Results.Ok(StyleRead(ctx, file));
        });
        app.MapPost("/api/style/save", (HttpContext h, StyleSaveReq req, ProjectRegistry reg) =>
        {
            var ctx = reg.Get(HandleOf(h));
            if (ctx == null) return Lost();
            if (ctx.ReadOnly) return ReadOnly();
            return Results.Ok(StyleSave(ctx, req));
        });

        app.MapGet("/api/settings", (MachineFolder machine) => SettingsView(MachineSettings.Load(machine.Dir), startFolder));
        // fields that are present replace the stored ones; "clearRecent": true empties the recent list
        app.MapPost("/api/settings", (JsonObject body, MachineFolder machine) =>
        {
            string? Str(string k) => body[k] is JsonValue v && v.TryGetValue<string>(out var s) ? (string.IsNullOrWhiteSpace(s) ? null : s.Trim()) : null;
            bool? Bool(string k) => body[k] is JsonValue v && v.TryGetValue<bool>(out var b) ? b : null;
            var cur = MachineSettings.Load(machine.Dir);
            var copyTo = body.ContainsKey("copyTo") ? Str("copyTo") : cur.CopyTo;
            var copyOn = Bool("copyToOn") ?? cur.CopyToOn;
            var err = copyOn ? MachineSettings.CopyToError(copyTo) : null;
            if (err != null) return Fail("Copy to: " + err);
            var c3d = body.ContainsKey("c3dInstall") ? Str("c3dInstall") : cur.C3dInstall;
            if (c3d != null && !Directory.Exists(c3d)) return Fail($"Civil 3D folder {c3d} not found");
            var start = body.ContainsKey("startFolder") ? Str("startFolder") : cur.StartFolder;
            if (start != null && !Directory.Exists(start)) return Fail($"folder {start} not found");
            var s = MachineSettings.Update(machine.Dir, s =>
            {
                s.CopyTo = copyTo; s.CopyToOn = copyOn; s.C3dInstall = c3d; s.StartFolder = start;
                if (Bool("reopenLast") is { } r) s.ReopenLast = r;
                if (Bool("clearRecent") == true) s.Recent.Clear();
                if (MachineSettings.LangOrNull(Str("uiLang")) is { } lang) s.UiLang = lang;   // round 14: an unknown value is ignored
            });
            return Results.Ok(new { ok = true, settings = SettingsView(s, startFolder) });
        });
    }
}

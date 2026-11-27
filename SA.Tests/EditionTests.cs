// Round 12 M3: editions. The real host wiring (SA.Server/SaStudio.cs: AddSaStudio / UseSaStudio) started twice:
// desktop (everything, as before) and web (--Edition=web: no Build, no AI chat, no MCP — endpoints not mapped, nothing started).
// Temp folders only (subassembly folder, machine folder, a small wwwroot); never the user's settings or projects.

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Text;
using System.Text.Json;
using SA.Hosting;
using SA.Security;

static class EditionTests
{
    internal sealed class Host : IDisposable
    {
        public WebApplication App = null!;
        public string Url = "", Root = "", Machine = "";
        public ApiToken Token = null!;
        public bool McpRegistered;
        readonly HttpClient _http = new();

        public static Host Start(string[] args, Action<SaStudioOptions>? configure = null)
        {
            var h = new Host { Root = Path.Combine(Path.GetTempPath(), "sa-edition-test-" + Guid.NewGuid().ToString("N")) };
            h.Machine = Path.Combine(h.Root, "machine");
            var web = Path.Combine(h.Root, "wwwroot");
            Directory.CreateDirectory(Path.Combine(h.Root, "old"));
            Directory.CreateDirectory(web);
            File.WriteAllText(Path.Combine(web, "index.html"), "<!doctype html>\r\n<html><head>\r\n<title>t</title>\r\n</head><body>x</body></html>\r\n");
            // Production like the desktop host (not dotnet run); the UI files come from the temp wwwroot here
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = h.Root, WebRootPath = web, EnvironmentName = "Production" });
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            builder.Logging.ClearProviders();
            builder.AddSaStudio(o =>
            {
                o.SubassemblyFolder = Path.Combine(h.Root, "old");
                o.ProjectsFolder = h.Root;
                o.MachineDir = h.Machine;
                configure?.Invoke(o);
            });
            h.McpRegistered = builder.Services.Any(d => d.ServiceType.Namespace?.StartsWith("ModelContextProtocol") == true);
            h.App = builder.Build();
            h.Token = h.App.UseSaStudio();
            h.App.StartAsync().Wait();
            h.Url = h.App.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
            return h;
        }

        public HttpResponseMessage Send(HttpMethod m, string path, string? body = null, bool token = true, Action<HttpRequestMessage>? tweak = null)
        {
            var req = new HttpRequestMessage(m, Url + path);
            if (m == HttpMethod.Post) req.Content = new StringContent(body ?? "{}", Encoding.UTF8, "application/json");
            if (token) req.Headers.Add(ApiToken.Header, Token.Value);
            tweak?.Invoke(req);
            return _http.SendAsync(req).Result;
        }
        public int Get(string path) => (int)Send(HttpMethod.Get, path).StatusCode;
        public int Post(string path, string? body = null) => (int)Send(HttpMethod.Post, path, body).StatusCode;
        public JsonElement Info() => JsonDocument.Parse(Send(HttpMethod.Get, "/api/info").Content.ReadAsStringAsync().Result).RootElement;
        public int McpInit() => (int)Send(HttpMethod.Post, "/mcp",
            """{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}""",
            token: false, tweak: q => q.Headers.Add("Accept", "application/json, text/event-stream")).StatusCode;
        public string Index() => Send(HttpMethod.Get, "/", token: false).Content.ReadAsStringAsync().Result;

        public void Dispose()
        {
            try { App.StopAsync().Wait(); } catch { }
            _http.Dispose();
            try { Directory.Delete(Root, true); } catch { }
        }
    }

    public static void Run(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 12: editions (desktop / web)");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }
        string Feats(JsonElement i) => $"{i.GetProperty("features").GetProperty("build").GetBoolean()},{i.GetProperty("features").GetProperty("ai").GetBoolean()},{i.GetProperty("features").GetProperty("mcp").GetBoolean()}";

        // ---------- desktop (default: no Edition anywhere) ----------
        using (var d = Host.Start(Array.Empty<string>()))
        {
            test("desktop (default): /api/info says desktop, all features, version 0.16.1, product; old fields unchanged", () =>
            {
                var i = d.Info();
                Is(i.GetProperty("edition").GetString() == "desktop", "edition");
                Is(Feats(i) == "True,True,True", "features " + Feats(i));
                Is(i.GetProperty("appVersion").GetString() == "0.16.1", "version " + i.GetProperty("appVersion"));
                Is(i.GetProperty("product").GetString() == SaStudio.ProductWeb, "product");
                foreach (var k in new[] { "buildId", "folder", "project", "readOnly", "projectLost" }) Is(i.TryGetProperty(k, out _), "missing " + k);
            });
            test("desktop: Build, AI history and MCP answer as before; services are there", () =>
            {
                Is(d.Get("/api/build/settings") == 200, "build settings " + d.Get("/api/build/settings"));
                Is(d.Get("/api/ai/history") == 200, "ai history");
                Is(d.McpInit() == 200, "mcp");
                Is(d.App.Services.GetService<SA.Build.BuildEngine>() != null, "BuildEngine");
                Is(d.App.Services.GetService<SA.Mcp.PageHub>() != null && d.McpRegistered, "MCP services");
            });
            test("desktop: index.html carries the edition meta after the token meta", () =>
            {
                var html = d.Index();
                int tk = html.IndexOf("name=\"sa-token\""), ed = html.IndexOf("name=\"sa-edition\"");
                Is(tk > 0 && ed > tk, "order");
                Is(html.Contains("&quot;edition&quot;:&quot;desktop&quot;"), "html-encoded json");
            });
        }

        // ---------- web (command line, as run-viewer-web.bat) ----------
        using (var w = Host.Start(new[] { "--Edition=web" }))
        {
            test("web (--Edition=web): /api/info says web, no features, same version / product", () =>
            {
                var i = w.Info();
                Is(i.GetProperty("edition").GetString() == "web", "edition");
                Is(Feats(i) == "False,False,False", "features " + Feats(i));
                Is(i.GetProperty("appVersion").GetString() == "0.16.1", "version");
            });
            test("web: /api/build/*, /api/ai/*, /mcp, /mcp-page are not mapped (404)", () =>
            {
                foreach (var p in new[] { "/api/build/versions", "/api/build/settings", "/api/ai/status", "/api/ai/history", "/api/ai/attachment?id=A1", "/api/setup/check" })
                    Is(w.Get(p) == 404, "GET " + p + " " + w.Get(p));
                foreach (var p in new[] { "/api/build", "/api/build/plan", "/api/build/check", "/api/build/source", "/api/build/settings", "/api/ai/chat", "/api/ai/stop", "/api/ai/history", "/api/setup/seen" })
                    Is(w.Post(p) == 404, "POST " + p + " " + w.Post(p));
                Is(w.McpInit() == 404, "mcp " + w.McpInit());
                Is((int)w.Send(HttpMethod.Get, "/mcp-page", token: false).StatusCode == 404, "mcp-page");
            });
            test("web: everything else answers as in desktop (info, files, settings, fs list, scratch project, run)", () =>
            {
                Is(w.Get("/api/files") == 200, "files");
                Is(w.Get("/api/settings") == 200, "settings");
                Is(w.Get("/api/fs/list") == 200, "fs list");
                Is(w.Post("/api/project/scratch", """{"tab":"t1"}""") == 200, "scratch");
                Is(w.Post("/api/run", """{"source":"public class X { public void Draw() {} }","sourceName":"x.cs"}""") == 200, "run (hand-written .cs stays on)");
                Is(w.Post("/api/drawing/code", """{"spec":{"version":1,"className":"T"}}""") == 200, "drawing code");
            });
            test("web: the guard still holds (no token → 403 on /api, foreign Origin → 403)", () =>
            {
                Is((int)w.Send(HttpMethod.Get, "/api/info", token: false).StatusCode == 403, "token");
                Is((int)w.Send(HttpMethod.Get, "/api/info", tweak: q => q.Headers.Add("Origin", "http://evil.example")).StatusCode == 403, "origin");
            });
            test("web: nothing is started for the features that are off (no BuildEngine, no MCP services, no Claude Code work folder)", () =>
            {
                Is(w.App.Services.GetService<SA.Build.BuildEngine>() == null, "BuildEngine registered");
                Is(w.App.Services.GetService<SA.Mcp.PageHub>() == null, "PageHub registered");
                Is(!w.McpRegistered, "MCP SDK services registered");
                w.Get("/api/ai/status");
                Is(!Directory.Exists(Path.Combine(w.Machine, "chat-work")), "chat-work created");
                Is(w.App.Services.GetRequiredService<SA.Projects.ProjectRegistry>() != null, "project registry without MCP");
            });
            test("web: index.html says web", () => Is(w.Index().Contains("&quot;edition&quot;:&quot;web&quot;"), "meta"));
        }

        // ---------- options and the old Features:Ai switch ----------
        test("options: Edition = Web set by the host (no configuration) also turns everything off", () =>
        {
            using var h = Host.Start(Array.Empty<string>(), o => o.Edition = Edition.Web);
            Is(h.Info().GetProperty("edition").GetString() == "web" && h.Get("/api/build/settings") == 404, "web by options");
        });
        test("Features:Ai = false (round 11 switch) still turns the chat off in desktop; Build and MCP stay", () =>
        {
            using var h = Host.Start(new[] { "--Features:Ai=false" });
            var i = h.Info();
            Is(Feats(i) == "True,False,True", "features " + Feats(i));
            Is(h.Get("/api/ai/history") == 404 && h.Get("/api/build/settings") == 200 && h.McpInit() == 200, "endpoints");
        });
        // ---------- round 13: host.nativeDialogs ----------
        test("round 13: host.nativeDialogs is false by default (SA.Web, run-viewer.bat) in /api/info and the meta", () =>
        {
            using var h = Host.Start(Array.Empty<string>());
            Is(!h.Info().GetProperty("host").GetProperty("nativeDialogs").GetBoolean(), "info");
            Is(h.Index().Contains("&quot;host&quot;:{&quot;nativeDialogs&quot;:false}"), "meta");
        });
        test("round 13: a desktop host that sets NativeDialogs says true; the web edition never does", () =>
        {
            using (var h = Host.Start(Array.Empty<string>(), o => o.NativeDialogs = true))
            {
                Is(h.Info().GetProperty("host").GetProperty("nativeDialogs").GetBoolean(), "desktop info");
                Is(h.Index().Contains("&quot;nativeDialogs&quot;:true"), "desktop meta");
            }
            using var w = Host.Start(Array.Empty<string>(), o => { o.NativeDialogs = true; o.Edition = Edition.Web; });
            Is(!w.Info().GetProperty("host").GetProperty("nativeDialogs").GetBoolean() && w.Index().Contains("&quot;nativeDialogs&quot;:false"), "web");
        });
        // ---------- round 14: page language (machine setting uiLang + <meta name="sa-lang">) ----------
        string Lang(Host h) => JsonDocument.Parse(h.Send(HttpMethod.Get, "/api/settings").Content.ReadAsStringAsync().Result).RootElement.GetProperty("uiLang").GetString()!;
        foreach (var web in new[] { false, true })
            test($"round 14 ({(web ? "web" : "desktop")}): uiLang defaults to en; th is saved and served in the sa-lang meta; an unknown value is ignored", () =>
            {
                using var h = Host.Start(web ? new[] { "--Edition=web" } : Array.Empty<string>());
                Is(Lang(h) == "en", "default " + Lang(h));
                var html = h.Index();
                int ed = html.IndexOf("name=\"sa-edition\""), lg = html.IndexOf("<meta name=\"sa-lang\" content=\"en\">");
                Is(ed > 0 && lg > ed, "meta en after the edition meta");
                Is(h.Post("/api/settings", """{"uiLang":"th"}""") == 200 && Lang(h) == "th", "saved th");
                Is(h.Index().Contains("<meta name=\"sa-lang\" content=\"th\">"), "meta th without a restart");
                Is(File.ReadAllText(Path.Combine(h.Machine, "settings.json")).Contains("\"uiLang\": \"th\""), "in settings.json");
                Is(h.Post("/api/settings", """{"uiLang":"fr"}""") == 200 && Lang(h) == "th", "unknown value ignored");
                Is(h.Post("/api/settings", """{"reopenLast":false}""") == 200 && Lang(h) == "th", "other fields keep it");
            });
        test("round 14: settings.json with a bad uiLang reads as en (old files without it too)", () =>
        {
            var dir = Path.Combine(Path.GetTempPath(), "sa-lang-test-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            try
            {
                Is(SA.Build.MachineSettings.Load(dir).UiLang == "en", "no file");
                File.WriteAllText(Path.Combine(dir, "settings.json"), """{"reopenLast": true}""");
                Is(SA.Build.MachineSettings.Load(dir).UiLang == "en", "old file");
                File.WriteAllText(Path.Combine(dir, "settings.json"), """{"uiLang": "<script>"}""");
                Is(SA.Build.MachineSettings.Load(dir).UiLang == "en", "bad value");
                Is(SaStudio.LangMeta("<x>") == "<meta name=\"sa-lang\" content=\"en\">", "meta never echoes a bad value");
            }
            finally { Directory.Delete(dir, true); }
        });
        test("round 13: setup check (desktop, Build on; Claude off here so no process is started): rows, SDKs, setupSeen flag", () =>
        {
            using var h = Host.Start(Array.Empty<string>(), o => o.Features = new SaFeatures(true, false, false));
            var r = JsonDocument.Parse(h.Send(HttpMethod.Get, "/api/setup/check").Content.ReadAsStringAsync().Result).RootElement;
            Is(r.GetProperty("ok").GetBoolean() && r.GetProperty("edition").GetString() == "desktop", "ok");
            Is(r.GetProperty("civil3d").GetArrayLength() >= 3 && r.GetProperty("sdks").ValueKind == JsonValueKind.Array, "rows");
            Is(r.GetProperty("claude").ValueKind == JsonValueKind.Null, "no Claude row without the AI feature");
            Is(!r.GetProperty("setupSeen").GetBoolean(), "first run");
            Is(h.Send(HttpMethod.Get, "/api/setup/check", token: false).StatusCode == System.Net.HttpStatusCode.Forbidden, "token needed");
            Is(h.Post("/api/setup/seen") == 200, "seen");
            r = JsonDocument.Parse(h.Send(HttpMethod.Get, "/api/setup/check").Content.ReadAsStringAsync().Result).RootElement;
            Is(r.GetProperty("setupSeen").GetBoolean(), "remembered");
            Is(File.ReadAllText(Path.Combine(h.Machine, "settings.json")).Contains("\"setupSeen\": true"), "in settings.json");
        });
        test("tests can switch single features (Build off, AI and MCP on)", () =>
        {
            using var h = Host.Start(Array.Empty<string>(), o => o.Features = new SaFeatures(false, true, true));
            Is(h.Get("/api/build/settings") == 404 && h.Get("/api/ai/history") == 200 && h.McpInit() == 200, "endpoints");
        });
    }
}

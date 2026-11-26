// Round 11 M1: Host / Origin check on every request and the X-SA-Token on /api/* (SA.Server/Security/ApiGuard.cs).
// A small app wired like SA.Server/SaStudio.cs (UseSaStudio) (guard, MCP guard, /mcp, two fake /api endpoints, static files from a temp wwwroot).

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Text;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using SA.Mcp;
using SA.Security;

static class SecurityTests
{
    public static void Run(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 11: API token / Origin guard");
        var web = Path.Combine(Path.GetTempPath(), "sa-sec-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(web);
        File.WriteAllText(Path.Combine(web, "index.html"), "<!doctype html>\r\n<html><head>\r\n<title>t</title>\r\n</head><body>x</body></html>\r\n");
        File.WriteAllText(Path.Combine(web, "app.js"), "// static\r\n");

        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { WebRootPath = web });
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        builder.Services.AddSaMcp();
        var app = builder.Build();
        var token = app.UseSaApiGuard();
        app.UseSaMcpGuard();
        app.MapSaMcp();
        app.UseDefaultFiles();
        app.UseStaticFiles();
        app.MapGet("/api/info", () => new { folder = "D:\\secret" });
        app.MapPost("/api/save", () => new { ok = true });
        app.StartAsync().Wait();
        var url = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        using var http = new HttpClient();
        void Is(bool c, string m) { if (!c) throw new Exception(m); }

        HttpResponseMessage Send(HttpMethod m, string path, Action<HttpRequestMessage>? tweak = null)
        {
            var req = new HttpRequestMessage(m, url + path);
            if (m == HttpMethod.Post) req.Content = new StringContent("{}", Encoding.UTF8, "application/json");
            tweak?.Invoke(req);
            return http.SendAsync(req).Result;
        }
        void Tok(HttpRequestMessage q) => q.Headers.Add(ApiToken.Header, token.Value);
        int Code(HttpResponseMessage r) => (int)r.StatusCode;

        try
        {
            test("token: 256-bit hex, new per start, compared exactly", () =>
            {
                Is(token.Value.Length == 64 && token.Value.All(Uri.IsHexDigit), "format");
                Is(new ApiToken().Value != token.Value, "same token twice");
                Is(token.Matches(token.Value) && !token.Matches(null) && !token.Matches("") && !token.Matches(token.Value[..63]), "matches");
            });
            test("POST /api without token → 403 tokenStale; wrong token → 403; right token → 200", () =>
            {
                var r = Send(HttpMethod.Post, "/api/save");
                Is(Code(r) == 403 && r.Content.ReadAsStringAsync().Result.Contains("\"tokenStale\":true"), "no token " + Code(r));
                Is(Code(Send(HttpMethod.Post, "/api/save", q => q.Headers.Add(ApiToken.Header, new string('0', 64)))) == 403, "wrong token");
                Is(Code(Send(HttpMethod.Post, "/api/save", Tok)) == 200, "right token");
            });
            test("GET /api needs the token too (project data, local paths)", () =>
            {
                Is(Code(Send(HttpMethod.Get, "/api/info")) == 403, "no token");
                Is(Code(Send(HttpMethod.Get, "/api/info", Tok)) == 200, "token");
            });
            test("foreign Host or Origin → 403 even with the right token", () =>
            {
                Is(Code(Send(HttpMethod.Post, "/api/save", q => { Tok(q); q.Headers.Host = "evil.example"; })) == 403, "host");
                Is(Code(Send(HttpMethod.Post, "/api/save", q => { Tok(q); q.Headers.Add("Origin", "http://evil.example"); })) == 403, "origin");
                Is(Code(Send(HttpMethod.Post, "/api/save", q => { Tok(q); q.Headers.Add("Origin", "http://localhost:1"); })) == 403, "other local port");
                Is(Code(Send(HttpMethod.Post, "/api/save", q => { Tok(q); q.Headers.Add("Origin", url); })) == 200, "own origin");
            });
            test("DNS rebinding cannot read the token: index.html with a foreign Host → 403", () =>
            {
                var r = Send(HttpMethod.Get, "/", q => q.Headers.Host = "evil.example");
                Is(Code(r) == 403 && !r.Content.ReadAsStringAsync().Result.Contains(token.Value), "served " + Code(r));
            });
            test("GET / and /index.html need no token and carry it in <meta name=\"sa-token\">, not cached", () =>
            {
                foreach (var p in new[] { "/", "/index.html" })
                {
                    var r = Send(HttpMethod.Get, p);
                    var html = r.Content.ReadAsStringAsync().Result;
                    Is(Code(r) == 200, p + " " + Code(r));
                    Is(html.Contains("<meta name=\"sa-token\" content=\"" + token.Value + "\">"), p + " meta");
                    Is(html.IndexOf("sa-token") < html.IndexOf("<title>"), p + " meta inside <head> first");
                    Is(r.Headers.CacheControl?.NoStore == true, p + " no-store");
                }
            });
            test("static files need no token", () => Is(Code(Send(HttpMethod.Get, "/app.js")) == 200, "app.js"));
            test("no CORS headers on any response (a foreign page cannot read the token or data)", () =>
            {
                var rs = new[]
                {
                    Send(HttpMethod.Get, "/"), Send(HttpMethod.Get, "/api/info", Tok),
                    Send(HttpMethod.Options, "/api/save", q => { q.Headers.Add("Origin", "http://evil.example"); q.Headers.Add("Access-Control-Request-Method", "POST"); }),
                    Send(HttpMethod.Get, "/api/info", q => { Tok(q); q.Headers.Add("Origin", "http://evil.example"); }),
                };
                foreach (var r in rs)
                    Is(!r.Headers.Any(h => h.Key.StartsWith("Access-Control-", StringComparison.OrdinalIgnoreCase)), "CORS header on " + r.RequestMessage!.RequestUri);
            });
            test("/mcp still works without a token (MCP clients send no Origin)", () =>
            {
                var r = Send(HttpMethod.Post, "/mcp", q =>
                {
                    q.Content = new StringContent("""{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}""", Encoding.UTF8, "application/json");
                    q.Headers.Add("Accept", "application/json, text/event-stream");
                });
                Is(Code(r) == 200 && r.Content.ReadAsStringAsync().Result.Contains("sa-drawing-studio"), "mcp " + Code(r));
            });
            test("SA.Server/SaStudio.cs puts the guard before the static files", () =>
            {
                var dir = AppContext.BaseDirectory;
                while (dir != null && !File.Exists(Path.Combine(dir, "SubassemblyViewer.sln"))) dir = Path.GetDirectoryName(dir);
                var src = File.ReadAllText(Path.Combine(dir!, "SA.Server", "SaStudio.cs"));
                int g = src.IndexOf("UseSaApiGuard(app)"), d = src.IndexOf("app.UseDefaultFiles()");
                Is(g > 0 && d > g, "order");
            });
            test("InjectToken: after <head>, or at the start when there is none", () =>
            {
                Is(ApiGuard.InjectToken("<HTML><HEAD><x>", "ab").StartsWith("<HTML><HEAD>\r\n<meta name=\"sa-token\" content=\"ab\">"), "head");
                Is(ApiGuard.InjectToken("<p>", "ab") == "<meta name=\"sa-token\" content=\"ab\"><p>", "none");
            });
        }
        finally
        {
            app.StopAsync().Wait();
            try { Directory.Delete(web, true); } catch { }
        }
    }
}

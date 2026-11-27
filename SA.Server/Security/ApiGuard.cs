// Round 11 M1: guard for every request (docs/security.md).
//   - Host must be loopback and Origin, when present, must be this app (same rule as the /mcp guard: blocks DNS rebinding
//     and other web pages open in the same browser).
//   - Every /api/* request (GET included) must carry header X-SA-Token = a random token made at server start.
//   - The token reaches the page only inside index.html (<meta name="sa-token">), served after the Host / Origin check.
//     No CORS header is ever sent, so a page of another origin cannot read it.
// /mcp and /mcp-page need no token (MCP clients send no Origin; browsers always do on cross-origin requests).
// The token is never logged.

using System.Net;
using System.Security.Cryptography;
using System.Text;

namespace SA.Security;

public sealed class ApiToken
{
    public const string Header = "X-SA-Token";
    public string Value { get; } = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();   // 256 bits

    public bool Matches(string? given)
    {
        if (string.IsNullOrEmpty(given)) return false;
        var a = Encoding.ASCII.GetBytes(Value);
        var b = Encoding.ASCII.GetBytes(given);
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }
}

public static class ApiGuard
{
    const string Meta = "<meta name=\"sa-token\" content=\"{0}\">";

    // Call before UseDefaultFiles / UseStaticFiles. Returns the token (tests read it here).
    // extraHead (round 12): more <head> markup served right after the token meta (the edition meta, SA.Server/SaStudio.cs).
    //   Round 14: built for every request (the language meta follows the machine setting without a restart).
    public static ApiToken UseSaApiGuard(this WebApplication app, Func<string>? extraHead = null)
    {
        var token = new ApiToken();
        var web = app.Environment.WebRootFileProvider;
        app.Use(async (ctx, next) =>
        {
            var req = ctx.Request;
            if (!SA.Mcp.McpSetup.Allowed(req))
            {
                ctx.Response.StatusCode = (int)HttpStatusCode.Forbidden;
                await ctx.Response.WriteAsync("Forbidden origin");
                return;
            }
            if (req.Path.StartsWithSegments("/api"))
            {
                if (!token.Matches(req.Headers[ApiToken.Header].ToString()))
                {
                    ctx.Response.StatusCode = (int)HttpStatusCode.Forbidden;
                    await ctx.Response.WriteAsJsonAsync(new { ok = false, tokenStale = true, message = "Missing or old page token. Reload the page." });
                    return;
                }
            }
            else if (HttpMethods.IsGet(req.Method) && (req.Path == "/" || req.Path.Equals("/index.html", StringComparison.OrdinalIgnoreCase)))
            {
                var f = web.GetFileInfo("index.html");
                if (f.Exists)
                {
                    using var s = f.CreateReadStream();
                    var html = await new StreamReader(s, Encoding.UTF8).ReadToEndAsync();
                    html = InjectToken(html, token.Value);
                    if (extraHead != null)
                    {
                        var meta = string.Format(Meta, token.Value);
                        html = html.Insert(html.IndexOf(meta, StringComparison.Ordinal) + meta.Length, "\r\n" + extraHead());
                    }
                    ctx.Response.ContentType = "text/html; charset=utf-8";
                    ctx.Response.Headers.CacheControl = "no-store";
                    await ctx.Response.WriteAsync(html);
                    return;
                }
            }
            await next();
        });
        return token;
    }

    // The meta goes right after <head> so scripts anywhere in the page can read it.
    public static string InjectToken(string html, string token)
    {
        var meta = string.Format(Meta, token);
        int i = html.IndexOf("<head>", StringComparison.OrdinalIgnoreCase);
        return i < 0 ? meta + html : html.Insert(i + "<head>".Length, "\r\n" + meta);
    }
}

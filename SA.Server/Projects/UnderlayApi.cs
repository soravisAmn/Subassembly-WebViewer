// Round 16 M1: endpoints of the image underlays (feature "underlay"; docs/underlay.md, docs/security.md "Underlay").
//   POST /api/underlay/attach    { path, id?, taken? }  a full path the user picked -> registered, { id, path (relative), copied }
//   POST /api/underlay/paste     raw PNG / JPEG bytes (?taken=U1,U2) -> <project>\underlay\pasted-….png, registered
//   POST /api/underlay/register  { id, path }  a relative path the project names (inside the folder, or referenced) -> registered
//   GET  /api/underlay/image?id= the registered file only (never a free path), no-store, nosniff
// Registered = ctx.Underlays of the calling tab's project handle (filled from the project file on open / save, see Underlay.Register).

using System.Text.Json.Nodes;

namespace SA.Projects;

public static class UnderlayHttp
{
    static IResult Fail(string message) => Results.Ok(new { ok = false, message });

    static IResult? Writable(ProjectContext? ctx)
    {
        if (ctx == null) return ProjectHttp.Lost();
        if (ctx.ProjectFile == null) return Results.Ok(new { ok = false, needProject = true, message = "save the project first: images are kept in the project folder" });
        if (ctx.ReadOnly) return ProjectHttp.ReadOnly();
        return null;
    }

    static string? S(JsonObject b, string k) => b[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    static IEnumerable<string> Taken(JsonNode? n) =>
        n is JsonArray a ? a.OfType<JsonValue>().Select(v => v.TryGetValue<string>(out var s) ? s : null).Where(s => s != null).Select(s => s!) : Enumerable.Empty<string>();

    static bool ValidId(string? id) => id != null && id.Length is > 0 and <= 32 && id.All(ch => char.IsAsciiLetterOrDigit(ch) || ch is '_' or '-');

    static string NewId(ProjectContext ctx, IEnumerable<string> taken) => Underlay.NextId(ctx.Underlays.Keys.Concat(taken));

    public static void MapUnderlayApi(this WebApplication app)
    {
        ProjectContext? Ctx(HttpContext h, ProjectRegistry reg) => reg.Get(ProjectHttp.HandleOf(h));

        app.MapPost("/api/underlay/attach", (HttpContext h, JsonObject body, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (Writable(ctx) is { } no) return no;
            UnderlayFile f;
            try { f = Underlay.Attach(ctx!.ProjectDir, S(body, "path"), DateTime.Now); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fail($"the image cannot be read: {e.Message}"); }
            if (!f.Ok) return Fail(f.Message!);
            // Locate… keeps the image's id (its matrix stays on the page); a new image gets a fresh one
            var want = S(body, "id");
            var id = ValidId(want) ? want! : NewId(ctx, Taken(body["taken"]));
            ctx.Underlays[id] = f.Full!;
            ctx.Referenced.Add(f.Full!);
            return Results.Ok(new { ok = true, id, path = f.Rel, name = Path.GetFileName(f.Full), copied = f.Copied });
        });

        app.MapPost("/api/underlay/paste", async (HttpContext h, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (Writable(ctx) is { } no) return no;
            if (h.Request.ContentLength is long len && len > Underlay.MaxBytes) return Fail($"the picture is larger than {Underlay.MaxBytes / 1024 / 1024} MB");
            using var ms = new MemoryStream();
            var buf = new byte[81920];
            int n;
            while ((n = await h.Request.Body.ReadAsync(buf)) > 0)
            {
                if (ms.Length + n > Underlay.MaxBytes) return Fail($"the picture is larger than {Underlay.MaxBytes / 1024 / 1024} MB");
                ms.Write(buf, 0, n);
            }
            UnderlayFile f;
            try { f = Underlay.Paste(ctx!.ProjectDir, ms.ToArray(), h.Request.ContentType, DateTime.Now); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fail($"the picture cannot be saved: {e.Message}"); }
            if (!f.Ok) return Fail(f.Message!);
            var taken = (h.Request.Query["taken"].ToString() ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var id = NewId(ctx, taken);
            ctx.Underlays[id] = f.Full!;
            return Results.Ok(new { ok = true, id, path = f.Rel, name = Path.GetFileName(f.Full) });
        });

        // after a server restart the page re-registers images that are not in the saved project file yet
        app.MapPost("/api/underlay/register", (HttpContext h, JsonObject body, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (ctx == null) return ProjectHttp.Lost();
            var id = S(body, "id");
            if (!ValidId(id)) return Fail("bad image id");
            var full = ctx.Resolve(S(body, "path"), Underlay.Exts);
            if (full == null) return Fail("the image must be in the project folder or named by the project file");
            if (!File.Exists(full)) return Fail($"file {S(body, "path")} not found");
            ctx.Underlays[id!] = full;
            return Results.Ok(new { ok = true });
        });

        app.MapGet("/api/underlay/image", (HttpContext h, string? id, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (ctx == null) return ProjectHttp.Lost();
            if (!ValidId(id) || !ctx.Underlays.TryGetValue(id!, out var full) || !Underlay.IsImageName(full) || !File.Exists(full)) return Results.NotFound();
            FileStream s;
            try
            {
                if (new FileInfo(full).Length > Underlay.MaxBytes) return Results.NotFound();
                s = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Results.NotFound(); }
            h.Response.Headers["X-Content-Type-Options"] = "nosniff";
            h.Response.Headers.CacheControl = "no-store";
            return Results.Stream(s, Underlay.ContentType(full));
        });
    }
}

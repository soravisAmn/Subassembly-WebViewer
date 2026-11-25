// Round 11 M4: the AI chat history of a project, {project}.chat.json beside the project file (docs/ai-chat.md).
//   { "version": 1, "sessionId": "…", "messages": [ { "id": "m1", "role": "user|assistant|note", "text": "…", "t": "…", "proposals": ["AI3"] } ] }
//   GET  /api/ai/history  → { ok, history, readOnly, file }   (missing / broken file = empty history, never an error)
//   POST /api/ai/history { history } → written whole (atomic); refused for a read-only tab and a tab with no project
// Not inside the .assembly.json (size). Pack leaves it out unless ticked. Proposals are not saved (round 6): old ids are "expired".

using System.Text.Json;
using System.Text.Json.Nodes;
using SA.Projects;

namespace SA.Ai;

public static class ChatHistory
{
    public const int Version = 1, MaxMessages = 2000, MaxBytes = 4 * 1024 * 1024, MaxText = 200_000;
    static readonly string[] Roles = { "user", "assistant", "note" };

    public static JsonObject Empty() => new() { ["version"] = Version, ["sessionId"] = null, ["messages"] = new JsonArray() };

    // The file of the tab's project (null = no project: scratch tab or old folder)
    public static string? PathOf(ProjectContext? ctx)
    {
        if (ctx?.ProjectFile == null) return null;
        JsonObject? content = null;
        try { content = ProjectFile.Open(FileUtil.ReadShared(ctx.ProjectFile), ctx.ProjectDir).Content; }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException or InvalidOperationException) { }
        return ProjectFile.ChatPath(content, ctx.ProjectDir, ctx.Name);
    }

    public static JsonObject Read(string? path)
    {
        if (path == null || !File.Exists(path)) return Empty();
        try { return Clean(JsonNode.Parse(FileUtil.ReadShared(path)) as JsonObject, out _) ?? Empty(); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return Empty(); }
    }

    // Only the known fields of valid messages are kept; error = why the whole thing is refused (for a write)
    public static JsonObject? Clean(JsonObject? h, out string? error)
    {
        error = null;
        if (h == null) { error = "not a JSON object"; return null; }
        if (!(h["version"] is JsonValue v && v.TryGetValue<int>(out var n) && n == Version)) { error = "history version must be 1"; return null; }
        if (h["messages"] is not JsonArray ms) { error = "no messages"; return null; }
        if (ms.Count > MaxMessages) { error = $"more than {MaxMessages} messages"; return null; }
        var outMs = new JsonArray();
        foreach (var m in ms.OfType<JsonObject>())
        {
            var role = Str(m["role"]);
            var text = Str(m["text"]) ?? "";
            if (role == null || !Roles.Contains(role) || Str(m["id"]) is not { Length: > 0 and < 40 } id) continue;
            if (text.Length > MaxText) text = text[..MaxText];
            var o = new JsonObject { ["id"] = id, ["role"] = role, ["text"] = text };
            if (Str(m["t"]) is { Length: < 40 } t) o["t"] = t;
            if (m["proposals"] is JsonArray ps)
            {
                var ids = ps.Select(p => Str(p)).Where(p => p is { Length: > 0 and < 20 }).Select(p => (JsonNode)JsonValue.Create(p)!).ToArray();
                if (ids.Length > 0) o["proposals"] = new JsonArray(ids);
            }
            outMs.Add(o);
        }
        var sid = Str(h["sessionId"]);
        return new JsonObject { ["version"] = Version, ["sessionId"] = sid is { Length: > 0 and < 100 } ? sid : null, ["messages"] = outMs };
    }

    public static string? Write(string path, JsonObject history)
    {
        var text = history.ToJsonString(new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping })
                          .ReplaceLineEndings("\r\n") + "\r\n";
        if (System.Text.Encoding.UTF8.GetByteCount(text) > MaxBytes) return "The chat history is too large (over 4 MB). Clear it or delete old messages.";
        try { FileUtil.WriteText(path, text); return null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return $"Could not write {Path.GetFileName(path)}: {e.Message}"; }
    }

    public static void MapChatHistory(this WebApplication app, Features f, Func<HttpContext, ProjectContext?> tab)
    {
        if (!f.Ai) return;
        app.MapGet("/api/ai/history", (HttpContext h) =>
        {
            var ctx = tab(h);
            var path = PathOf(ctx);
            return Results.Ok(new { ok = true, history = Read(path), readOnly = ctx?.ReadOnly ?? false, file = path == null ? null : Path.GetFileName(path) });
        });
        app.MapPost("/api/ai/history", (HttpContext h, JsonObject body) =>
        {
            var ctx = tab(h);
            if (ctx?.ReadOnly == true) return Results.Ok(new { ok = false, readOnly = true, message = "This tab is read-only: the chat history is not written." });
            var path = PathOf(ctx);
            if (path == null) return Results.Ok(new { ok = false, noProject = true, message = "No project in this tab: the chat history is kept in memory only." });
            var clean = Clean(body["history"] as JsonObject, out var err);
            if (clean == null) return Results.Ok(new { ok = false, message = "Bad chat history: " + err });
            var werr = Write(path, clean);
            return Results.Ok(werr == null ? new { ok = true, message = (string?)null } : new { ok = false, message = (string?)werr });
        });
    }

    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}

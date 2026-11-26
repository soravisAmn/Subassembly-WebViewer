// Round 11 M4: the AI chat history of a project, {project}.chat.json beside the project file (docs/ai-chat.md).
//   { "version": 1, "sessionId": "…", "messages": [ { "id": "m1", "role": "user|assistant|note", "text": "…", "t": "…", "proposals": ["AI3"] } ] }
//   GET  /api/ai/history  → { ok, history, readOnly, file }   (missing / broken file = empty history, never an error)
//   POST /api/ai/history { history } → written whole (atomic); refused for a read-only tab and a tab with no project
// Not inside the .assembly.json (size). Pack leaves it out unless ticked. Proposals are not saved (round 6): old ids are "expired".
// Round 11b M3: user messages may hold "attachments": [{ id, name, kind, mime, size, w?, h?, reduced? }]; the files live in
// {chat}.chat-files\ (ChatFiles.cs). A history write deletes the files of attachments it no longer refers to.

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
            if (role == "user" && ChatFiles.CleanList(m["attachments"]) is { } atts) o["attachments"] = atts;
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
            return Results.Ok(new { ok = true, history = Read(path), readOnly = ctx?.ReadOnly ?? false, file = path == null ? null : Path.GetFileName(path),
                                    filesBytes = path == null ? 0 : ChatFiles.Bytes(ChatFiles.FolderOf(path)), maxFilesBytes = ChatFiles.MaxFolderBytes });
        });
        app.MapPost("/api/ai/history", (HttpContext h, JsonObject body) =>
        {
            var ctx = tab(h);
            if (ctx?.ReadOnly == true) return Results.Ok(new { ok = false, readOnly = true, message = "This tab is read-only: the chat history is not written." });
            var path = PathOf(ctx);
            if (path == null) return Results.Ok(new { ok = false, noProject = true, message = "No project in this tab: the chat history is kept in memory only." });
            var clean = Clean(body["history"] as JsonObject, out var err);
            if (clean == null) return Results.Ok(new { ok = false, message = "Bad chat history: " + err });
            var before = ChatFiles.Referenced(Read(path));
            var werr = Write(path, clean);
            if (werr == null) ChatFiles.Prune(ChatFiles.FolderOf(path), before, ChatFiles.Referenced(clean));   // Clear / delete message
            return Results.Ok(werr == null ? new { ok = true, message = (string?)null } : new { ok = false, message = (string?)werr });
        });

        // ---- round 11b M3: attachment files ----
        app.MapPost("/api/ai/attachment", (HttpContext h, JsonObject body) =>
        {
            var ctx = tab(h);
            if (ctx?.ReadOnly == true) return Results.Ok(new { ok = false, readOnly = true, message = "This tab is read-only: attachments are kept in memory only." });
            var path = PathOf(ctx);
            if (path == null) return Results.Ok(new { ok = false, noProject = true, message = "No project in this tab: attachments are kept in memory only." });
            var kind = Str(body["kind"]);
            byte[] data;
            try
            {
                data = kind == "image" ? Convert.FromBase64String(Str(body["data"]) is { Length: < 3_000_000 } d ? d : throw new FormatException())
                     : System.Text.Encoding.UTF8.GetBytes(Str(body["text"]) is { Length: <= ChatFiles.MaxTextBytes } t ? t : throw new FormatException());
            }
            catch (FormatException) { return Results.Ok(new { ok = false, message = "Bad or too large attachment data." }); }
            var err = ChatFiles.Save(ChatFiles.FolderOf(path), Str(body["id"]), Str(body["name"]), kind, data, out var file);
            return Results.Ok(err == null ? new { ok = true, file, message = (string?)null } : new { ok = false, file = (string?)null, message = (string?)err });
        });
        app.MapGet("/api/ai/attachment", (HttpContext h) =>
        {
            var id = h.Request.Query["id"].ToString();
            var path = PathOf(tab(h));
            if (path == null || !ChatFiles.ValidId(id) || !ChatFiles.List(ChatFiles.FolderOf(path)).TryGetValue(id, out var f))
                return Results.Ok(new { ok = false, missing = true });
            byte[] bytes;
            try { bytes = File.ReadAllBytes(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Results.Ok(new { ok = false, missing = true }); }
            var ext = Path.GetExtension(f).TrimStart('.');
            if (ext.Equals("txt", StringComparison.OrdinalIgnoreCase))
                return Results.Ok(new { ok = true, id, kind = "text", mime = "text/plain", text = System.Text.Encoding.UTF8.GetString(bytes), data = (string?)null });
            if (ChatFiles.Sniff(bytes) is not { } real) return Results.Ok(new { ok = false, missing = true });   // changed on disk: never serve it
            return Results.Ok(new { ok = true, id, kind = "image", mime = ChatFiles.MimeOf(real), text = (string?)null, data = Convert.ToBase64String(bytes) });
        });
    }

    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
}

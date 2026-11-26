// Round 11b M3: files attached in the AI chat, kept beside the history (docs/ai-chat.md, design docs/prompts/prompt-11b-design.md).
//   {chat}.chat-files\A3-section.png   = the copy the page made (resized image, or the text as UTF-8)
//   The folder sits next to the chat file ("X.chat.json" → "X.chat-files"), so it follows the project key chatFile.
//   File name = <id>-<safe name>.<extension of the DETECTED type> (png / jpg / webp / txt), never the user's own extension.
//   Only files named like that are ever read, listed, copied or deleted; anything else in the folder is left alone.
// Endpoints (mapped by ChatHistory.MapChatHistory, same tab / token rules as the history):
//   POST /api/ai/attachment { id, name, kind, data (base64, images) | text }  → stored; refused for read-only / no project / over 50 MB
//   GET  /api/ai/attachment?id=A3  → { ok, id, kind, mime, data | text } or { ok:false, missing:true } (read-only tabs may read)
// The history POST deletes the files of attachments that the new history no longer refers to (Clear, delete message).

using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace SA.Ai;

public static class ChatFiles
{
    public const long MaxFolderBytes = 50L * 1024 * 1024;    // user question 4
    public const int MaxImageBytes = 2 * 1024 * 1024;         // the page keeps images under 1.5 MB; a little room
    public const int MaxTextBytes = 200 * 1024;               // user decision 4
    public const string FolderExt = ".chat-files";
    static readonly Regex IdRx = new(@"^A\d{1,6}$");
    static readonly Regex FileRx = new(@"^(A\d{1,6})-[A-Za-z0-9._-]{1,60}\.(png|jpg|webp|txt)$", RegexOptions.IgnoreCase);
    static readonly HashSet<string> Reserved = new(StringComparer.OrdinalIgnoreCase)
        { "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9" };

    public static bool ValidId(string? id) => id != null && IdRx.IsMatch(id);

    public static string FolderOf(string chatPath) =>
        (chatPath.EndsWith(SA.Projects.ProjectFile.ChatExt, StringComparison.OrdinalIgnoreCase) ? chatPath[..^SA.Projects.ProjectFile.ChatExt.Length] : chatPath) + FolderExt;

    // Image type by magic bytes; null = not PNG / JPEG / WebP
    public static string? Sniff(byte[] b)
    {
        bool At(int i, params byte[] xs) => b.Length >= i + xs.Length && xs.Select((x, k) => b[i + k] == x).All(v => v);
        if (At(0, 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return "png";
        if (At(0, 0xFF, 0xD8, 0xFF)) return "jpg";
        if (At(0, 0x52, 0x49, 0x46, 0x46) && At(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
        return null;
    }
    public static string MimeOf(string ext) => ext.ToLowerInvariant() switch { "png" => "image/png", "jpg" => "image/jpeg", "webp" => "image/webp", _ => "text/plain" };

    // The user's name without its extension, only [A-Za-z0-9._-], no leading dot, at most 40, never a reserved device name
    public static string SafeBase(string? name)
    {
        var s = Path.GetFileNameWithoutExtension((name ?? "").Replace('\\', '/').Split('/').Last());
        s = Regex.Replace(s, @"[^A-Za-z0-9._-]", "_").Trim('.', '_', ' ');
        if (s.Length > 40) s = s[..40].TrimEnd('.');
        if (s.Length == 0) s = "file";
        if (Reserved.Contains(s.Split('.')[0])) s = "_" + s;
        return s;
    }

    // Attachment files of the folder: id → full path (only names this code writes)
    public static Dictionary<string, string> List(string folder)
    {
        var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (!Directory.Exists(folder)) return d;
        foreach (var f in Directory.GetFiles(folder))
            if (FileRx.Match(Path.GetFileName(f)) is { Success: true } m) d[m.Groups[1].Value] = f;
        return d;
    }
    public static long Bytes(string folder) => List(folder).Values.Sum(f => new FileInfo(f).Length);

    // null = stored; else the English reason
    public static string? Save(string folder, string? id, string? name, string? kind, byte[] data, out string? file)
    {
        file = null;
        if (!ValidId(id)) return "Bad attachment id.";
        string ext;
        if (kind == "image")
        {
            ext = Sniff(data) ?? "";
            if (ext == "") return "Not a PNG, JPEG or WebP image.";
            if (data.Length > MaxImageBytes) return "The image is too large.";
        }
        else if (kind == "text")
        {
            ext = "txt";
            if (data.Length > MaxTextBytes) return "The text file is too large (limit 200 KB).";
            if (Array.IndexOf(data, (byte)0) >= 0) return "Not a text file.";
            try { new UTF8Encoding(false, true).GetString(data); } catch (DecoderFallbackException) { return "Not a UTF-8 text file."; }
        }
        else return "Bad attachment kind.";

        var have = List(folder);
        long old = have.TryGetValue(id!, out var prev) ? new FileInfo(prev).Length : 0;
        if (have.Values.Sum(f => new FileInfo(f).Length) - old + data.Length > MaxFolderBytes)
            return "The chat attachments of this project would pass 50 MB. Clear old chat history to free space.";

        var full = Path.GetFullPath(folder);
        var name1 = $"{id}-{SafeBase(name)}.{ext}";
        var path = Path.GetFullPath(Path.Combine(full, name1));
        if (!path.StartsWith(full + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !FileRx.IsMatch(name1)) return "Bad attachment name.";
        try
        {
            Directory.CreateDirectory(full);
            var tmp = path + ".tmp";
            File.WriteAllBytes(tmp, data);
            File.Move(tmp, path, true);
            if (prev != null && !string.Equals(prev, path, StringComparison.OrdinalIgnoreCase)) File.Delete(prev);   // same id, other name
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return $"Could not write {name1}: {e.Message}"; }
        file = name1;
        return null;
    }

    // Ids of the attachments a history refers to
    public static HashSet<string> Referenced(JsonObject? history)
    {
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (history?["messages"] is JsonArray ms)
            foreach (var m in ms.OfType<JsonObject>())
                if (m["attachments"] is JsonArray atts)
                    foreach (var a in atts.OfType<JsonObject>())
                        if (a["id"] is JsonValue v && v.TryGetValue<string>(out var id) && ValidId(id)) ids.Add(id);
        return ids;
    }

    // Deletes the files of ids the old history referred to and the new one does not (never any other file); the folder goes when empty
    public static int Prune(string folder, ISet<string> before, ISet<string> after)
    {
        int n = 0;
        foreach (var (id, f) in List(folder))
            if (before.Contains(id) && !after.Contains(id))
                try { File.Delete(f); n++; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        try { if (Directory.Exists(folder) && !Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return n;
    }

    // Save as: the attachment files go along with the copied history (only if the target folder does not exist yet)
    public static void CopyFolder(string from, string to)
    {
        var files = List(from);
        if (files.Count == 0 || Directory.Exists(to)) return;
        try { Directory.CreateDirectory(to); foreach (var f in files.Values) File.Copy(f, Path.Combine(to, Path.GetFileName(f))); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    // A message's attachments as kept in the history: known fields only (no bytes)
    public static JsonArray? CleanList(JsonNode? n)
    {
        if (n is not JsonArray arr) return null;
        var o = new JsonArray();
        var seen = new HashSet<string>();
        foreach (var a in arr.OfType<JsonObject>().Take(4))
        {
            var id = Str(a["id"]);
            var kind = Str(a["kind"]);
            if (!ValidId(id) || kind is not ("image" or "text") || !seen.Add(id!)) continue;
            var x = new JsonObject { ["id"] = id, ["name"] = AiAttachment.CleanName(Str(a["name"])), ["kind"] = kind,
                                     ["mime"] = (Str(a["mime"]) ?? "") is var mm && mm.Length <= 40 ? mm : "", ["size"] = Num(a["size"]) };
            if (kind == "image")
            {
                x["w"] = Num(a["w"]); x["h"] = Num(a["h"]);
                if (Num(a["reduced"]) > 0) x["reduced"] = Num(a["reduced"]);
            }
            o.Add(x);
        }
        return o.Count > 0 ? o : null;
    }
    static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
    // any JSON number (int- or double-backed); strings, negatives, huge values = 0
    static long Num(JsonNode? n) => n is JsonValue v && v.GetValueKind() == System.Text.Json.JsonValueKind.Number
        && double.TryParse(v.ToJsonString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d) && d > 0 && d < 1e12 ? (long)d : 0;
}

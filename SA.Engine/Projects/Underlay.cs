// Round 16: image underlays of a project (docs/underlay.md, docs/security.md "Underlay").
//   The project file key "underlays" = [{ id, name, path (relative, like a .cs path), m, points, mode, opacity, ... }].
//   The page never reads an image by path: the server keeps, per project handle, the images it may serve (ctx.Underlays,
//   id -> full path) and serves only those (SA.Server/Projects/UnderlayApi.cs). Images never reach the .cs, Build or Civil 3D.

using System.Text.Json.Nodes;

namespace SA.Projects;

public record UnderlayFile(bool Ok, string? Message = null, string? Full = null, string? Rel = null, bool Copied = false);

public static class Underlay
{
    public const string Key = "underlays";
    public const string Folder = "underlay";                          // <project>\underlay\ (pasted images, copies from another drive)
    public const long MaxBytes = 50L * 1024 * 1024;
    public static readonly string[] Exts = { ".png", ".jpg", ".jpeg", ".webp", ".bmp" };
    static readonly StringComparison Cmp = StringComparison.OrdinalIgnoreCase;

    public static bool IsImageName(string? name) =>
        !string.IsNullOrWhiteSpace(name) && Exts.Any(e => name.EndsWith(e, Cmp) && name.Length > e.Length);

    public static string ContentType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        ".bmp" => "image/bmp",
        _ => "application/octet-stream",
    };

    // the kind of picture the first bytes say (null = not one of ours): png, jpeg, webp, bmp
    public static string? Magic(ReadOnlySpan<byte> b)
    {
        if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47 && b[4] == 0x0D && b[5] == 0x0A && b[6] == 0x1A && b[7] == 0x0A) return "png";
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "jpeg";
        if (b.Length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "webp";
        if (b.Length >= 2 && b[0] == 'B' && b[1] == 'M') return "bmp";
        return null;
    }

    static string? MagicOf(string path)
    {
        var head = new byte[16];
        using var s = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        int n = s.Read(head, 0, head.Length);
        return Magic(head.AsSpan(0, n));
    }

    // the entries of a project file content (objects only)
    public static IEnumerable<JsonObject> Entries(JsonObject c) =>
        c[Key] is JsonArray a ? a.OfType<JsonObject>() : Enumerable.Empty<JsonObject>();

    // "U" + a number not taken
    public static string NextId(IEnumerable<string> taken)
    {
        var set = new HashSet<string>(taken, StringComparer.Ordinal);
        int n = 1;
        foreach (var id in set)
            if (id.Length > 1 && id[0] == 'U' && int.TryParse(id[1..], out var k)) n = Math.Max(n, k + 1);
        while (set.Contains("U" + n)) n++;
        return "U" + n;
    }

    static bool ValidId(string? id) => id != null && id.Length is > 0 and <= 32 && id.All(ch => char.IsAsciiLetterOrDigit(ch) || ch is '_' or '-');

    // Open: ids made present and unique (the page does the rest of the clean-up); true = something changed
    public static bool Normalize(JsonObject c)
    {
        if (!c.ContainsKey(Key)) return false;
        if (c[Key] is not JsonArray a) { c.Remove(Key); return true; }
        bool changed = false;
        foreach (var bad in a.Where(n => n is not JsonObject).ToList()) { a.Remove(bad); changed = true; }
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var all = Entries(c).Select(e => ProjectFile.Str(e["id"])).Where(ValidId).Select(x => x!).ToList();
        foreach (var e in Entries(c))
        {
            var id = ProjectFile.Str(e["id"]);
            if (!ValidId(id) || !seen.Add(id!))
            {
                id = NextId(all.Concat(seen));
                e["id"] = id; seen.Add(id); changed = true;
            }
        }
        return changed;
    }

    // Save / Pack: the content from the page. Null = fine.
    public static string? Validate(JsonObject c)
    {
        if (!c.ContainsKey(Key) || c[Key] == null) return null;
        if (c[Key] is not JsonArray a) return "underlays must be a list";
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var n in a)
        {
            if (n is not JsonObject e) return "underlays must be a list of objects";
            var id = ProjectFile.Str(e["id"]);
            if (!ValidId(id)) return "every underlay needs an id (letters, digits, _ or -)";
            if (!ids.Add(id!)) return $"underlay id {id} is used twice";
            var p = ProjectFile.Str(e["path"]);
            if (p == null || Path.IsPathRooted(p) || p.Contains(':') || p.IndexOfAny(Path.GetInvalidPathChars()) >= 0)
                return $"underlay paths must be relative: {p}";
            if (!IsImageName(p)) return $"an underlay must be a .png, .jpg, .jpeg, .webp or .bmp file: {p}";
        }
        return null;
    }

    // id -> full path of every underlay of a content (the server registry is filled from it)
    public static Dictionary<string, string> Paths(JsonObject c, string dir)
    {
        var d = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var e in Entries(c))
            if (ProjectFile.Str(e["id"]) is { } id && ProjectFile.Str(e["path"]) is { } p && IsImageName(p) && ProjectPaths.Entry(dir, p) is { } full)
                d[id] = full;
        return d;
    }

    // a project file content becomes the registry of a handle (open) or joins it (save: ids of this session stay, so Undo of
    // Remove still finds its image until the next open)
    public static void Register(ProjectContext ctx, JsonObject c, bool replace)
    {
        if (replace) ctx.Underlays.Clear();
        foreach (var (id, full) in Paths(c, ctx.ProjectDir)) ctx.Underlays[id] = full;
    }

    // a full path the user picked -> checked, and its project-file path (copied into underlay\ when there is none: another drive)
    public static UnderlayFile Attach(string projectDir, string? path, DateTime now)
    {
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path)) return new(false, "it must be a full path of an image file");
        var full = Path.GetFullPath(path);
        if (!IsImageName(full)) return new(false, "only .png, .jpg, .jpeg, .webp and .bmp images can be attached");
        if (!File.Exists(full)) return new(false, $"file {full} not found");
        var check = CheckFile(full);
        if (check != null) return new(false, check);
        var rel = ProjectPaths.ToRelative(projectDir, full);
        if (rel != null) return new(true, Full: full, Rel: rel);
        // another drive: a copy in <project>\underlay\ (never over an existing file)
        var dir = Path.Combine(projectDir, Folder);
        Directory.CreateDirectory(dir);
        var name = Path.GetFileNameWithoutExtension(full);
        var ext = Path.GetExtension(full);
        var dst = Path.Combine(dir, name + ext);
        for (int i = 2; File.Exists(dst); i++) dst = Path.Combine(dir, $"{name}-{i}{ext}");
        File.Copy(full, dst);
        return new(true, Full: dst, Rel: ProjectPaths.ToRelative(projectDir, dst), Copied: true);
    }

    // size and first bytes of an image file on disk; null = fine
    public static string? CheckFile(string full)
    {
        var len = new FileInfo(full).Length;
        if (len > MaxBytes) return $"the image is larger than {MaxBytes / 1024 / 1024} MB";
        if (len == 0) return "the image file is empty";
        var kind = MagicOf(full);
        if (kind == null) return "the file is not a PNG, JPEG, WEBP or BMP picture";
        return null;
    }

    // pasted-yyyyMMdd-HHmmss[-n].png in <project>\underlay\ (never overwrites)
    public static string PastePath(string projectDir, DateTime now, string ext)
    {
        var dir = Path.Combine(projectDir, Folder);
        var stem = $"pasted-{now:yyyyMMdd-HHmmss}";
        var p = Path.Combine(dir, stem + ext);
        for (int i = 2; File.Exists(p); i++) p = Path.Combine(dir, $"{stem}-{i}{ext}");
        return p;
    }

    // bytes of a pasted picture -> a new file. contentType image/png | image/jpeg, and the bytes must say the same
    public static UnderlayFile Paste(string projectDir, byte[] bytes, string? contentType, DateTime now)
    {
        var ct = (contentType ?? "").Split(';')[0].Trim().ToLowerInvariant();
        string? ext = ct switch { "image/png" => ".png", "image/jpeg" => ".jpg", _ => null };
        if (ext == null) return new(false, "only PNG or JPEG pictures can be pasted");
        if (bytes.Length == 0) return new(false, "the clipboard picture is empty");
        if (bytes.Length > MaxBytes) return new(false, $"the picture is larger than {MaxBytes / 1024 / 1024} MB");
        var kind = Magic(bytes);
        if (kind == null || (ext == ".png") != (kind == "png") || (ext == ".jpg") != (kind == "jpeg")) return new(false, "the pasted data is not a PNG or JPEG picture");
        var p = PastePath(projectDir, now, ext);
        Directory.CreateDirectory(Path.GetDirectoryName(p)!);
        using (var fs = new FileStream(p, FileMode.CreateNew, FileAccess.Write)) fs.Write(bytes);
        return new(true, Full: p, Rel: ProjectPaths.ToRelative(projectDir, p), Copied: false);
    }

    // Save as: underlay paths relative to the new folder; the ones that cannot be (another drive) are returned and nothing changes
    public static List<string> Rebase(JsonObject c, string oldDir, string newDir, char sep, bool apply = true)
    {
        var bad = new List<string>();
        var map = new List<(JsonObject E, string Rel)>();
        foreach (var e in Entries(c))
            if (ProjectFile.Str(e["path"]) is { } p && ProjectPaths.Entry(oldDir, p) is { } full)
            {
                if (ProjectPaths.ToRelative(newDir, full, sep) is { } rel) map.Add((e, rel)); else bad.Add(p);
            }
        if (bad.Count == 0 && apply) foreach (var (e, rel) in map) e["path"] = rel;
        return bad;
    }
}

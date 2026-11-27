// Round 15: the Browser palette's file side (docs/prompts/prompt-15-design.md, docs/security.md "Browser").
//   Roots = folders the user added (machine setting browserRoots, max 20) + the open project's folder (not stored).
//   The page never sends a free path (except when the user adds a root): every request names a root id and a path
//   relative to that root. Only folders, .cs and .png are listed or served. Read only: nothing here writes a file.
//   Every file-system call runs with a time limit so an offline share cannot block a request for long.

using System.Diagnostics;
using System.Text.RegularExpressions;

namespace SA.Projects;

public sealed class BrowserRoot
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Path { get; set; } = "";
    public string Kind { get; set; } = "library";        // library | shared (stored) · project (the open project, never stored)
}

public sealed class BrowserTimeoutException(string message) : Exception(message);

public static class BrowserPaths
{
    public const string ProjectId = "project";
    public const int MaxRoots = 20, MaxName = 60;
    public const long MaxCs = 5 * 1024 * 1024, MaxPng = 5 * 1024 * 1024;
    // folders never shown, counted or searched (build output, tools, backups of round 15 M4)
    public static readonly string[] Skipped = { "bin", "obj", ".git", "node_modules", ".backup" };
    static readonly StringComparison Cmp = StringComparison.OrdinalIgnoreCase;
    static readonly Regex Device = new(@"^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(\..*)?$", RegexOptions.IgnoreCase);
    static readonly Regex DriveRoot = new(@"^[A-Za-z]:\\?$");

    public static bool IsSkipped(string name) => Skipped.Contains(name, StringComparer.OrdinalIgnoreCase);

    // One segment of a relative path: a plain name (no ".", "..", hidden names, streams, devices, trailing dot / space)
    static bool GoodSegment(string p) => p.Length > 0 && p.Length <= 255 && !p.StartsWith('.') && !p.EndsWith('.') && !p.EndsWith(' ')
        && p.IndexOfAny(System.IO.Path.GetInvalidFileNameChars()) < 0 && !Device.IsMatch(p);

    // Absolute path of rel inside root, or null when it is not allowed.
    //   kind "dir" = a folder ("" = the root itself), "cs" / "png" = a file with that extension.
    //   Refused: rooted paths, ":" (drive letters, NTFS streams), "..", hidden names, other extensions, and any path
    //   that leaves the root, also through a symbolic link or junction on the way.
    public static string? Resolve(string root, string? rel, string kind)
    {
        rel ??= "";
        if (rel.Contains(':') || rel.StartsWith('\\') || rel.StartsWith('/') || rel.Length > 1024) return null;
        rel = rel.Replace('/', '\\');
        var parts = rel.Length == 0 ? Array.Empty<string>() : rel.Split('\\');
        if (parts.Any(p => !GoodSegment(p))) return null;
        if (kind == "dir") { }
        else if (kind is "cs" or "png")
        {
            if (parts.Length == 0) return null;
            var ext = "." + kind;
            if (!parts[^1].EndsWith(ext, Cmp) || parts[^1].Length <= ext.Length) return null;
        }
        else return null;
        var rootFull = System.IO.Path.GetFullPath(root);
        var full = parts.Length == 0 ? rootFull : System.IO.Path.GetFullPath(System.IO.Path.Combine(rootFull, rel));
        if (!ProjectPaths.IsInside(rootFull, full) && !Same(rootFull, full)) return null;
        // links on the way (each existing folder below the root, and the file itself) must point inside the root
        var cur = rootFull;
        foreach (var p in parts)
        {
            cur = System.IO.Path.Combine(cur, p);
            if (!LinkStaysInside(rootFull, cur)) return null;
        }
        return full;
    }

    static bool Same(string a, string b) => string.Equals(a.TrimEnd('\\', '/'), b.TrimEnd('\\', '/'), Cmp);

    // root itself may be a link (the user chose it): inside = under its own path or under its real target
    static string? RealOf(string path)
    {
        try
        {
            FileSystemInfo fi = Directory.Exists(path) ? new DirectoryInfo(path) : new FileInfo(path);
            if (!fi.Exists || (fi.Attributes & FileAttributes.ReparsePoint) == 0) return null;
            return fi.ResolveLinkTarget(true)?.FullName;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    public static bool LinkStaysInside(string rootFull, string path)
    {
        FileSystemInfo fi = Directory.Exists(path) ? new DirectoryInfo(path) : new FileInfo(path);
        try
        {
            if (!fi.Exists || (fi.Attributes & FileAttributes.ReparsePoint) == 0) return true;
            var target = fi.ResolveLinkTarget(true)?.FullName;
            if (target == null) return false;
            var rootReal = RealOf(rootFull);
            return Inside(rootFull, target) || (rootReal != null && Inside(rootReal, target));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    static bool Inside(string dir, string full) => ProjectPaths.IsInside(dir, full) || Same(dir, full);

    // A folder the user wants to add as a root: null = fine, else the reason (English, shown by the page)
    public static string? RootError(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return "no folder chosen";
        if (!System.IO.Path.IsPathFullyQualified(path)) return "it must be a full path, e.g. D:\\SA-Library or \\\\server\\share\\SA";
        if (DriveRoot.IsMatch(path.Trim())) return "a whole drive cannot be a Browser folder: choose a folder on it";
        return null;
    }

    public static string Normal(string path)
    {
        var p = System.IO.Path.GetFullPath(path.Trim()).TrimEnd('\\', '/');
        return p.EndsWith(':') ? p + "\\" : p;
    }

    public static string KindOf(string path) => path.StartsWith(@"\\") || path.StartsWith("//") ? "shared" : "library";

    public static string? CleanName(string? name)
    {
        if (name == null) return null;
        name = name.Trim();
        if (name.Length == 0 || name.Length > MaxName || name.Any(char.IsControl)) return null;
        return name;
    }

    // Stored roots as they may be read: bad ones (hand-edited settings.json) are dropped, names made unique
    public static List<BrowserRoot> Clean(IEnumerable<BrowserRoot?>? roots)
    {
        var list = new List<BrowserRoot>();
        foreach (var r in roots ?? Enumerable.Empty<BrowserRoot?>())
        {
            if (r == null || list.Count >= MaxRoots) continue;
            if (string.IsNullOrWhiteSpace(r.Id) || !Regex.IsMatch(r.Id, "^r[0-9a-f]{8}$")) continue;
            if (RootError(r.Path) != null) continue;
            var path = Normal(r.Path);
            if (list.Any(x => x.Id == r.Id || string.Equals(x.Path, path, Cmp))) continue;
            var name = CleanName(r.Name) ?? DefaultName(path);
            list.Add(new BrowserRoot { Id = r.Id, Path = path, Kind = KindOf(path), Name = Unique(name, list, r.Id) });
        }
        return list;
    }

    public static string DefaultName(string path)
    {
        var n = System.IO.Path.GetFileName(path.TrimEnd('\\', '/'));
        return CleanName(string.IsNullOrEmpty(n) ? path : n.Length > MaxName ? n[..MaxName] : n) ?? "Folder";
    }

    // origin.root (M3) finds a root by its name, so two roots never share one
    public static string Unique(string name, IEnumerable<BrowserRoot> others, string? selfId = null)
    {
        bool Taken(string n) => others.Any(o => o.Id != selfId && string.Equals(o.Name, n, Cmp));
        if (!Taken(name)) return name;
        for (int i = 2; ; i++)
        {
            var n = $"{name} ({i})";
            if (n.Length > MaxName) n = $"{name[..(MaxName - 6)]} ({i})";
            if (!Taken(n)) return n;
        }
    }

    public static string NewId(IEnumerable<BrowserRoot> others)
    {
        for (;;)
        {
            var id = "r" + Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(4)).ToLowerInvariant();
            if (!others.Any(o => o.Id == id)) return id;
        }
    }
}

// Listing, search and thumbnails. All read only; every call has a time limit.
public static class BrowserFs
{
    // per file-system call (offline share); tests make it shorter
    public static TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(5);
    public static TimeSpan CountBudget { get; set; } = TimeSpan.FromSeconds(2);
    public static TimeSpan SearchBudget { get; set; } = TimeSpan.FromSeconds(10);
    public const int MaxCount = 10000, MaxResults = 500;
    const FileAttributes Hidden = FileAttributes.Hidden | FileAttributes.System;
    static readonly StringComparison Cmp = StringComparison.OrdinalIgnoreCase;

    public static T Timed<T>(Func<T> f, string what)
    {
        var task = Task.Run(f);
        try
        {
            if (!task.Wait(Timeout)) throw new BrowserTimeoutException($"{what} did not answer within {Timeout.TotalSeconds:0} s (network folder offline?)");
            return task.Result;
        }
        catch (AggregateException e) when (e.InnerException != null) { throw e.InnerException; }
    }

    public static bool Exists(string dir)
    {
        try { return Timed(() => Directory.Exists(dir), "the folder"); }
        catch (BrowserTimeoutException) { return false; }
    }

    static bool Visible(FileSystemInfo f) => (f.Attributes & Hidden) == 0 && !f.Name.StartsWith('.');

    public sealed record Folder(string Name, string Dir, int? Count);
    public sealed record CsFile(string Name, string File, long Size, string Mtime, bool HasPng);
    public sealed record Listing(List<Folder> Folders, List<CsFile> Files);

    static string Rel(string rootFull, string full) => System.IO.Path.GetRelativePath(rootFull, full) is var r && r == "." ? "" : r;

    // One folder: its sub-folders (with the number of .cs files below each) and its .cs files
    public static Listing List(string root, string dirFull)
    {
        var rootFull = System.IO.Path.GetFullPath(root);
        var (dirs, files) = Timed(() =>
        {
            var d = new DirectoryInfo(dirFull);
            var ds = d.EnumerateDirectories().Where(x => Visible(x) && !BrowserPaths.IsSkipped(x.Name) && BrowserPaths.LinkStaysInside(rootFull, x.FullName))
                      .OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase).ToList();
            var fs = d.EnumerateFiles("*.cs").Where(x => Visible(x) && x.Extension.Equals(".cs", Cmp) && BrowserPaths.LinkStaysInside(rootFull, x.FullName))
                      .OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase).ToList();
            var pngs = d.EnumerateFiles("*.png").Where(Visible).Select(x => x.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
            return (ds, fs.Select(f => new CsFile(f.Name, Rel(rootFull, f.FullName), f.Length, f.LastWriteTimeUtc.ToString("O"),
                                                  pngs.Contains(System.IO.Path.ChangeExtension(f.Name, ".png")))).ToList());
        }, "the folder");
        var sw = Stopwatch.StartNew();
        var folders = dirs.Select(d => new Folder(d.Name, Rel(rootFull, d.FullName), CountCs(d.FullName, sw))).ToList();
        return new Listing(folders, files);
    }

    // .cs files below dir (skipped folders and links left out); null = ran out of the request's count budget
    static int? CountCs(string dir, Stopwatch sw)
    {
        if (sw.Elapsed > CountBudget) return null;
        try
        {
            return Timed(() =>
            {
                int n = 0;
                var stack = new Stack<string>(); stack.Push(dir);
                while (stack.Count > 0)
                {
                    if (sw.Elapsed > CountBudget) return (int?)null;
                    var d = new DirectoryInfo(stack.Pop());
                    try
                    {
                        n += d.EnumerateFiles("*.cs").Count(f => Visible(f) && f.Extension.Equals(".cs", Cmp));
                        if (n >= MaxCount) return MaxCount;
                        foreach (var s in d.EnumerateDirectories())
                            if (Visible(s) && !BrowserPaths.IsSkipped(s.Name) && (s.Attributes & FileAttributes.ReparsePoint) == 0) stack.Push(s.FullName);
                    }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
                }
                return n;
            }, "counting");
        }
        catch (BrowserTimeoutException) { return null; }
    }

    public sealed record Hit(string Root, string RootName, string File, string Dir, string Name, bool HasPng);
    public sealed record SearchResult(List<Hit> Results, bool Truncated, bool Timeout);

    // File-name search over the roots (case-insensitive substring, recursive, links not followed)
    public static SearchResult Search(IEnumerable<BrowserRoot> roots, string q)
    {
        var hits = new List<Hit>();
        var sw = Stopwatch.StartNew();
        bool truncated = false, timeout = false;
        foreach (var r in roots)
        {
            if (truncated) break;
            var rootFull = System.IO.Path.GetFullPath(r.Path);
            if (!Exists(rootFull)) continue;
            var queue = new Queue<string>(); queue.Enqueue(rootFull);
            while (queue.Count > 0)
            {
                if (sw.Elapsed > SearchBudget) { truncated = timeout = true; break; }
                var dir = queue.Dequeue();
                List<FileInfo> fs; List<DirectoryInfo> ds;
                try
                {
                    (fs, ds) = Timed(() =>
                    {
                        var d = new DirectoryInfo(dir);
                        return (d.EnumerateFiles("*.cs").Where(f => Visible(f) && f.Extension.Equals(".cs", Cmp)).OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase).ToList(),
                                d.EnumerateDirectories().Where(s => Visible(s) && !BrowserPaths.IsSkipped(s.Name) && (s.Attributes & FileAttributes.ReparsePoint) == 0)
                                 .OrderBy(s => s.Name, StringComparer.OrdinalIgnoreCase).ToList());
                    }, "the folder");
                }
                catch (BrowserTimeoutException) { timeout = true; continue; }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
                foreach (var f in fs)
                {
                    if (f.Name.IndexOf(q, Cmp) < 0) continue;
                    if (hits.Count >= MaxResults) { truncated = true; break; }
                    var rel = Rel(rootFull, f.FullName);
                    hits.Add(new Hit(r.Id, r.Name, rel, System.IO.Path.GetDirectoryName(rel) ?? "", f.Name,
                                     File.Exists(System.IO.Path.ChangeExtension(f.FullName, ".png"))));
                }
                if (truncated) break;
                foreach (var s in ds) queue.Enqueue(s.FullName);
            }
        }
        return new SearchResult(hits, truncated, timeout);
    }

    // The .png of a thumbnail: bytes, or null when missing / too large / not a PNG
    static readonly byte[] PngSig = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
    public static byte[]? Png(string full) => Timed(() =>
    {
        var f = new FileInfo(full);
        if (!f.Exists || f.Length > BrowserPaths.MaxPng || f.Length < PngSig.Length) return null;
        var bytes = File.ReadAllBytes(full);
        return bytes.AsSpan(0, PngSig.Length).SequenceEqual(PngSig) ? bytes : null;
    }, "the picture");
}

// Round 15 M3 / M4: the only writes of the Browser (docs/prompts/prompt-15-design.md section 6).
//   CopyIn  (M3): <root>\x\Fence.cs (+ Fence.png) -> <project>\lib\Fence.cs; identical content = reuse, different = ask
//   SaveTo  (M4): a project .cs (+ .png) -> <library root>\<folder>\<name>.cs; existing target = ask (Replace / Cancel)
//   Update  (M4): compare the library source with the item's origin and the lib\ copy; Accept = replace lib\ copy,
//                 the previous version kept in lib\.backup\<name>.<yyyyMMdd-HHmmss>.cs
// Files are copied byte for byte (line endings and BOM as the source has them), written atomically (temp file + move).
// The source of a copy is never changed. No absolute path ever goes into a project file: origin = { root name, relative path, sha }.

using System.Security.Cryptography;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace SA.Projects;

public sealed record BrowserOrigin(string Root, string Path, string Sha)
{
    public JsonObject ToJson() => new() { ["root"] = Root, ["path"] = Path, ["sha"] = Sha };
}

public sealed class CopyResult
{
    public bool Ok { get; init; }
    public string? Message { get; init; }
    public bool Conflict { get; init; }            // asked: the target exists with other content
    public string? Status { get; init; }           // copied | same | kept | replaced | inProject
    public string? File { get; init; }             // relative to the project (lib\Fence.cs) or to the library root (SaveTo)
    public BrowserOrigin? Origin { get; init; }
    public bool Png { get; init; }                 // a .png was copied / is there
    public static CopyResult Fail(string m) => new() { Ok = false, Message = m };
}

public static class BrowserCopy
{
    public const string Lib = "lib", Backup = ".backup";
    static readonly Regex HexSha = new("^[0-9a-f]{64}$");
    const char Bom = (char)0xFEFF;

    public static string Sha(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    public static string ShaOf(string path) => Sha(File.ReadAllBytes(path));

    // valid origin of a project item: { root: name, path: relative .cs, sha: 64 hex }
    public static bool ValidOrigin(JsonNode? n)
    {
        if (n is not JsonObject o) return false;
        var root = ProjectFile.Str(o["root"]); var path = ProjectFile.Str(o["path"]); var sha = ProjectFile.Str(o["sha"]);
        return root != null && root.Length <= BrowserPaths.MaxName && path != null && path.Length <= 1024 && !System.IO.Path.IsPathRooted(path)
            && !path.Contains(':') && !path.StartsWith('\\') && !path.StartsWith('/') && path.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)
            && sha != null && HexSha.IsMatch(sha) && o.Count == 3;
    }
    public static BrowserOrigin? OriginOf(JsonNode? n) => ValidOrigin(n) ? new(ProjectFile.Str(n!["root"])!, ProjectFile.Str(n!["path"])!, ProjectFile.Str(n!["sha"])!) : null;

    // temp file in the target folder, then move over the target
    public static void WriteAtomic(string path, byte[] bytes)
    {
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path)!);
        var tmp = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(path)!, "." + System.IO.Path.GetFileName(path) + "." + Guid.NewGuid().ToString("N")[..6] + ".copying");
        try
        {
            File.WriteAllBytes(tmp, bytes);
            File.Move(tmp, path, overwrite: true);
        }
        finally { if (File.Exists(tmp)) try { File.Delete(tmp); } catch (IOException) { } }
    }

    // keeps the current file (and its .png) in <folder>\.backup\<name>.<stamp>.<ext>; returns the backup path of the .cs
    public static string? KeepBackup(string csPath, DateTime now)
    {
        if (!File.Exists(csPath)) return null;
        var dir = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(csPath)!, Backup);
        Directory.CreateDirectory(dir);
        var stem = System.IO.Path.GetFileNameWithoutExtension(csPath) + "." + now.ToString("yyyyMMdd-HHmmss");
        var bak = System.IO.Path.Combine(dir, stem + ".cs");
        for (int i = 2; File.Exists(bak); i++) bak = System.IO.Path.Combine(dir, stem + "-" + i + ".cs");
        File.Copy(csPath, bak);
        var png = System.IO.Path.ChangeExtension(csPath, ".png");
        if (File.Exists(png)) File.Copy(png, System.IO.Path.ChangeExtension(bak, ".png"), true);
        return bak;
    }

    static (byte[]? cs, byte[]? png, string? err) ReadSource(string rootPath, string rel)
    {
        var src = BrowserPaths.Resolve(rootPath, rel, "cs");
        if (src == null) return (null, null, "this path is not allowed in the Browser");
        return BrowserFs.Timed(() =>
        {
            var fi = new FileInfo(src);
            if (!fi.Exists) return ((byte[]?)null, (byte[]?)null, (string?)$"{System.IO.Path.GetFileName(src)} not found in the library");
            if (fi.Length > BrowserPaths.MaxCs) return (null, null, $"{fi.Name} is larger than 5 MB");
            var cs = File.ReadAllBytes(src);
            var pngPath = BrowserPaths.Resolve(rootPath, System.IO.Path.ChangeExtension(rel, ".png"), "png");
            var png = pngPath != null ? BrowserFs.Png(pngPath) : null;
            return (cs, png, null);
        }, "the library file");
    }

    // ---------- M3: library -> <project>\lib\ ----------
    // mode: "ask" (default: a different existing copy is a conflict) | "use" (keep the existing copy) | "replace"
    public static CopyResult CopyIn(string projectDir, BrowserRoot root, string? rel, string? mode, DateTime now)
    {
        mode ??= "ask";
        if (mode is not ("ask" or "use" or "replace")) return CopyResult.Fail("unknown choice");
        var src = BrowserPaths.Resolve(root.Path, rel, "cs");
        if (src == null) return CopyResult.Fail("this path is not allowed in the Browser");
        // an object of the open project itself is used where it is (no copy, no origin)
        if (root.Kind == "project" || ProjectPaths.IsInside(projectDir, src))
        {
            if (!File.Exists(src)) return CopyResult.Fail($"{System.IO.Path.GetFileName(src)} not found");
            return new CopyResult { Ok = true, Status = "inProject", File = ProjectPaths.ToRelative(projectDir, src) };
        }
        var (cs, png, err) = ReadSource(root.Path, rel!);
        if (err != null) return CopyResult.Fail(err);
        var name = System.IO.Path.GetFileName(src);
        var dst = System.IO.Path.Combine(projectDir, Lib, name);
        var relDst = Lib + "\\" + name;
        var sha = Sha(cs!);
        var origin = new BrowserOrigin(root.Name, rel!.Replace('/', '\\'), sha);
        var dstPng = System.IO.Path.ChangeExtension(dst, ".png");
        if (File.Exists(dst))
        {
            var cur = File.ReadAllBytes(dst);
            if (Sha(cur) == sha)
            {
                if (png != null && !File.Exists(dstPng)) WriteAtomic(dstPng, png);
                return new CopyResult { Ok = true, Status = "same", File = relDst, Origin = origin, Png = File.Exists(dstPng) };
            }
            if (mode == "ask") return new CopyResult { Ok = true, Conflict = true, File = relDst };
            if (mode == "use")
                return new CopyResult { Ok = true, Status = "kept", File = relDst, Origin = origin with { Sha = Sha(cur) }, Png = File.Exists(dstPng) };
            KeepBackup(dst, now);
            WriteAtomic(dst, cs!);
            if (png != null) WriteAtomic(dstPng, png);
            return new CopyResult { Ok = true, Status = "replaced", File = relDst, Origin = origin, Png = File.Exists(dstPng) };
        }
        WriteAtomic(dst, cs!);
        if (png != null) WriteAtomic(dstPng, png);
        return new CopyResult { Ok = true, Status = "copied", File = relDst, Origin = origin, Png = png != null };
    }

    // ---------- M4: project .cs -> library ----------
    // dir: folder relative to the root ("" = the root; created when missing), name: file name (.cs added). mode: ask | replace
    public static CopyResult SaveTo(string projectDir, string csRel, Func<string, bool> referenced, BrowserRoot root, string? dir, string? name, string? mode)
    {
        mode ??= "ask";
        if (mode is not ("ask" or "replace")) return CopyResult.Fail("unknown choice");
        if (root.Kind == "project") return CopyResult.Fail("choose a library or shared folder");
        var src = ProjectPaths.Resolve(projectDir, csRel, referenced, ".cs");
        if (src == null || !File.Exists(src)) return CopyResult.Fail($"{csRel} not found in the project");
        name = (name ?? System.IO.Path.GetFileName(src)).Trim();
        if (!name.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) name += ".cs";
        var rel = string.IsNullOrEmpty(dir) ? name : dir.TrimEnd('\\', '/') + "\\" + name;
        var dst = BrowserPaths.Resolve(root.Path, rel, "cs");
        if (dst == null) return CopyResult.Fail("this name or folder is not allowed");
        var dirFull = System.IO.Path.GetDirectoryName(dst)!;
        if (!BrowserFs.Exists(root.Path)) return CopyResult.Fail($"folder {root.Name} not found or not reachable");
        var cs = File.ReadAllBytes(src);
        if (cs.Length > BrowserPaths.MaxCs) return CopyResult.Fail($"{System.IO.Path.GetFileName(src)} is larger than 5 MB");
        var sha = Sha(cs);
        var origin = new BrowserOrigin(root.Name, rel, sha);
        var srcPng = System.IO.Path.ChangeExtension(src, ".png");
        var png = File.Exists(srcPng) ? BrowserFs.Png(srcPng) : null;
        return BrowserFs.Timed(() =>
        {
            if (File.Exists(dst))
            {
                var same = ShaOf(dst) == sha;
                if (mode == "ask") return new CopyResult { Ok = true, Conflict = true, File = rel, Status = same ? "same" : "different" };
            }
            Directory.CreateDirectory(dirFull);
            WriteAtomic(dst, cs);
            if (png != null) WriteAtomic(System.IO.Path.ChangeExtension(dst, ".png"), png);
            return new CopyResult { Ok = true, Status = "saved", File = rel, Origin = origin, Png = png != null };
        }, "the library folder");
    }

    // ---------- M4: Update from library ----------
    public sealed record UpdateState(string State, string? Message, string? Source, string? Lib, string? SourceSha, bool LibEdited);

    // state: upToDate | changed | missing | noRoot | noLib
    public static UpdateState Check(string projectDir, string fileRel, BrowserOrigin o, BrowserRoot? root)
    {
        var libPath = ProjectPaths.Resolve(projectDir, fileRel, null, ".cs");
        if (libPath == null || !File.Exists(libPath)) return new("noLib", $"{fileRel} not found in the project", null, null, null, false);
        var lib = System.Text.Encoding.UTF8.GetString(File.ReadAllBytes(libPath)).TrimStart(Bom);
        var libEdited = ShaOf(libPath) != o.Sha;
        if (root == null) return new("noRoot", $"the Browser has no folder named {o.Root}", null, lib, null, libEdited);
        var src = BrowserPaths.Resolve(root.Path, o.Path, "cs");
        byte[]? bytes;
        try { bytes = src == null ? null : BrowserFs.Timed(() => File.Exists(src) ? File.ReadAllBytes(src) : null, "the library file"); }
        catch (BrowserTimeoutException e) { return new("missing", e.Message, null, lib, null, libEdited); }
        if (bytes == null) return new("missing", $"{o.Path} not found in {o.Root}", null, lib, null, libEdited);
        var sha = Sha(bytes);
        if (sha == o.Sha) return new("upToDate", null, null, null, sha, libEdited);
        return new("changed", null, System.Text.Encoding.UTF8.GetString(bytes).TrimStart(Bom), lib, sha, libEdited);
    }

    // Accept: the lib\ copy (and .png) replaced by the library source; previous version kept in lib\.backup\.
    //   expectSha = the source sha the user saw in the diff (refused when the library changed meanwhile);
    //   a locally edited lib\ copy needs force (the "Replace my changes" choice).
    public static CopyResult Accept(string projectDir, string fileRel, BrowserOrigin o, BrowserRoot root, string? expectSha, bool force, DateTime now)
    {
        var libPath = ProjectPaths.Resolve(projectDir, fileRel, null, ".cs");
        if (libPath == null || !File.Exists(libPath)) return CopyResult.Fail($"{fileRel} not found in the project");
        if (ShaOf(libPath) != o.Sha && !force) return CopyResult.Fail("the copy in the project was edited: choose Replace my changes to overwrite it");
        var (cs, png, err) = ReadSource(root.Path, o.Path);
        if (err != null) return CopyResult.Fail(err);
        var sha = Sha(cs!);
        if (expectSha != null && sha != expectSha) return CopyResult.Fail("the library file changed again: open Update from library once more");
        KeepBackup(libPath, now);
        WriteAtomic(libPath, cs!);
        if (png != null) WriteAtomic(System.IO.Path.ChangeExtension(libPath, ".png"), png);
        return new CopyResult { Ok = true, Status = "updated", File = fileRel, Origin = o with { Sha = sha }, Png = png != null };
    }
}

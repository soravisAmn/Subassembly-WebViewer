// Round 8 M4: Pack project = one zip that opens anywhere (like AutoCAD eTransmit).
//   <name>/<name>.assembly.json   the project file (content from the page: drafts included; outside paths rewritten)
//   <name>/<file>.cs (+ .png)     every referenced .cs at its relative path; a .png with the same name beside it too
//   <name>/ext/<file>.cs          files referenced from outside the project folder, copied in; paths rewritten in the zip only
//   <name>/lib/…                  the whole lib\ folder (round 12)
//   <name>/<image> | underlay/…   underlay images (round 16, default on): inside the folder at their path, outside copied to underlay/
//   <name>/build/…                only when asked (default off)
// The open project is never changed. Missing files are listed and skipped. There is no "open zip": unzip, then Open project.

using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;

namespace SA.Projects;

// IncludeChat (round 11 M4): the AI chat history file goes in only when ticked (default off: it may be private)
// IncludeUnderlays (round 16): the underlay images of the project (default on); off = the entries stay, the files are left out
public record PackReq(JsonObject? Content, string? Out, bool IncludeBuild = false, bool DryRun = false, bool IncludeChat = false, bool IncludeUnderlays = true);
public record PackOutside(string File, string PackedAs);

public class PackResult
{
    public bool Ok { get; set; }
    public string? Message { get; set; }
    public string? Zip { get; set; }
    public string DefaultName { get; set; } = "";
    public List<string> Entries { get; set; } = new();
    public List<PackOutside> Outside { get; set; } = new();
    public List<string> Missing { get; set; } = new();
    public int Drafts { get; set; }
    public bool ChatLeftOut { get; set; }   // there is a chat history file and it was not included (the dialog shows the tick box)
    public int ChatFiles { get; set; }      // round 11b: attachment files in {chat}.chat-files\ (in the zip only with the tick box)
    public long Bytes { get; set; }
    public int Underlays { get; set; }          // round 16: underlay images found on disk (packed only with IncludeUnderlays)
    public long UnderlayBytes { get; set; }
    public bool UnderlaysLeftOut { get; set; }
}

public static class ProjectPack
{
    static readonly StringComparer Cmp = StringComparer.OrdinalIgnoreCase;

    // ext/ name for the i-th file with the same name: x-2.cs, x-2.style.json (the suffix goes before a double extension)
    public static string ExtName(string baseName, int i)
    {
        var ext = baseName.EndsWith(ProjectFile.StyleExt, StringComparison.OrdinalIgnoreCase) ? ProjectFile.StyleExt : Path.GetExtension(baseName);
        return $"ext/{baseName[..^ext.Length]}-{i}{ext}";
    }

    public static string DefaultZipName(string projectName, DateTime now) => $"{projectName}_{now:yyyy-MM-dd}.zip";

    public static PackResult Pack(ProjectContext ctx, PackReq req, DateTime? now = null)
    {
        var r = new PackResult();
        if (ctx.ProjectFile == null) { r.Message = "Save the project first (Pack uses the project file)"; return r; }
        var dir = ctx.ProjectDir;
        var name = ctx.Name;
        r.DefaultName = DefaultZipName(name, now ?? DateTime.Now);
        JsonObject content;
        if (req.Content != null)
        {
            var err = ProjectFile.Validate(req.Content);
            if (err != null) { r.Message = err; return r; }
            content = (JsonObject)req.Content.DeepClone();
        }
        else content = ProjectFile.Open(FileUtil.ReadShared(ctx.ProjectFile), dir).Content;

        var files = new List<(string Zip, string Src)>();
        var used = new HashSet<string>(Cmp);
        void Add(string zipRel, string src)
        {
            zipRel = zipRel.Replace('\\', '/');
            if (used.Add(zipRel)) files.Add((zipRel, src));
        }
        // a .png with the same name beside a .cs (thumbnail / icon, round 11)
        void AddWithPng(string zipRel, string full)
        {
            Add(zipRel, full);
            var png = Path.ChangeExtension(full, ".png");
            if (File.Exists(png)) Add(Path.ChangeExtension(zipRel, ".png"), png);
        }

        var sep = ProjectPaths.SepOf(ProjectFile.Items(content).Select(i => ProjectFile.Str(i["file"])));
        var rewrite = new Dictionary<string, string>(Cmp);            // file entry -> path inside the zip's project folder
        foreach (var f in ProjectFile.Files(content))
        {
            var full = ProjectPaths.Entry(dir, f);
            if (full == null || !File.Exists(full)) { r.Missing.Add(f); continue; }
            if (ProjectPaths.IsInside(dir, full)) { AddWithPng(ProjectPaths.ToRelative(dir, full)!, full); continue; }
            var baseName = Path.GetFileName(full);
            var rel = "ext/" + baseName;
            for (int i = 2; used.Contains(rel); i++) rel = ExtName(baseName, i);
            AddWithPng(rel, full);
            var packed = sep == '/' ? rel : rel.Replace('/', '\\');
            rewrite[f] = packed;
            r.Outside.Add(new(f, packed));
        }
        foreach (var it in ProjectFile.Items(content))
        {
            if (ProjectFile.Str(it["file"]) is { } f && rewrite.TryGetValue(f, out var p)) it["file"] = p;
            if (it["draft"] is JsonObject) r.Drafts++;
        }
        // the style file (round 10): inside the folder it keeps its path; outside it is copied to ext/ and the path is rewritten in the zip only
        if (ProjectFile.Str(content["styleFile"]) is { } sf)
        {
            var sfull = ProjectPaths.Entry(dir, sf);
            if (sfull == null || !File.Exists(sfull)) r.Missing.Add(sf);
            else if (ProjectPaths.IsInside(dir, sfull)) Add(ProjectPaths.ToRelative(dir, sfull)!, sfull);
            else
            {
                var baseName = Path.GetFileName(sfull);
                var rel = "ext/" + baseName;
                for (int i = 2; used.Contains(rel); i++) rel = ExtName(baseName, i);
                Add(rel, sfull);
                var packed = sep == '/' ? rel : rel.Replace('/', '\\');
                content["styleFile"] = packed;
                r.Outside.Add(new(sf, packed));
            }
        }
        // no key: the default {project}.style.json beside the project file goes in too (same folder, path unchanged)
        else if (File.Exists(Path.Combine(dir, name + ProjectFile.StyleExt))) Add(name + ProjectFile.StyleExt, Path.Combine(dir, name + ProjectFile.StyleExt));
        // round 16: underlay images. Inside the folder: same path; outside: underlay/<name> (path rewritten in the zip only)
        foreach (var e in Underlay.Entries(content))
        {
            if (ProjectFile.Str(e["path"]) is not { } up) continue;
            var ufull = ProjectPaths.Entry(dir, up);
            if (ufull == null || !File.Exists(ufull)) { r.Missing.Add(up); continue; }
            r.Underlays++; r.UnderlayBytes += new FileInfo(ufull).Length;
            if (!req.IncludeUnderlays) { r.UnderlaysLeftOut = true; continue; }
            if (ProjectPaths.IsInside(dir, ufull)) { Add(ProjectPaths.ToRelative(dir, ufull)!, ufull); continue; }
            var ubase = Path.GetFileName(ufull);
            var urel = Underlay.Folder + "/" + ubase;
            for (int i = 2; used.Contains(urel); i++) urel = $"{Underlay.Folder}/{Path.GetFileNameWithoutExtension(ubase)}-{i}{Path.GetExtension(ubase)}";
            Add(urel, ufull);
            var upacked = sep == '/' ? urel : urel.Replace('/', '\\');
            e["path"] = upacked;
            r.Outside.Add(new(up, upacked));
        }
        void AddDir(string sub)
        {
            var d = Path.Combine(dir, sub);
            if (!Directory.Exists(d)) return;
            var backup = Path.Combine(d, BrowserCopy.Backup);   // round 15: lib\.backup\ (old versions kept by Update from library) is never packed
            foreach (var f in Directory.GetFiles(d, "*", SearchOption.AllDirectories))
                if (!ProjectPaths.IsInside(backup, f)) Add(ProjectPaths.ToRelative(dir, f)!, f);
        }
        AddDir("lib");
        if (req.IncludeBuild) AddDir("build");
        var chatPath = ProjectFile.ChatPath(content, dir, name);
        var chatFiles = SA.Ai.ChatFiles.List(SA.Ai.ChatFiles.FolderOf(chatPath));
        r.ChatFiles = chatFiles.Count;
        if (req.IncludeChat && File.Exists(chatPath))
        {
            Add(ProjectPaths.ToRelative(dir, chatPath)!, chatPath);
            foreach (var f in chatFiles.Values.OrderBy(x => x, Cmp)) Add(ProjectPaths.ToRelative(dir, f)!, f);   // round 11b: only with the box
        }
        else if (!req.IncludeChat) r.ChatLeftOut = File.Exists(chatPath) || chatFiles.Count > 0;

        var projName = name + ProjectFile.Ext;
        r.Entries = new[] { projName }.Concat(files.Select(f => f.Zip)).ToList();
        if (req.DryRun) { r.Ok = true; return r; }

        if (string.IsNullOrWhiteSpace(req.Out) || !Path.IsPathFullyQualified(req.Out) || !req.Out.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
        { r.Message = "it must be a full path of a .zip file"; return r; }
        var outPath = Path.GetFullPath(req.Out);
        if (!Directory.Exists(Path.GetDirectoryName(outPath))) { r.Message = $"folder {Path.GetDirectoryName(outPath)} not found"; return r; }
        var tmp = outPath + ".packing";
        try
        {
            using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write))
            using (var zip = new ZipArchive(fs, ZipArchiveMode.Create))
            {
                var e = zip.CreateEntry(name + "/" + projName, CompressionLevel.Optimal);
                using (var w = new StreamWriter(e.Open(), new UTF8Encoding(true))) w.Write(ProjectFile.Serialize(content));
                foreach (var (zipRel, src) in files)
                {
                    var entry = zip.CreateEntry(name + "/" + zipRel, CompressionLevel.Optimal);
                    using var dst = entry.Open();
                    using var s = new FileStream(src, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    s.CopyTo(dst);
                }
            }
            File.Move(tmp, outPath, overwrite: true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            try { File.Delete(tmp); } catch (IOException) { }
            r.Message = $"{Path.GetFileName(outPath)} cannot be written: {e.Message}";
            return r;
        }
        r.Ok = true; r.Zip = outPath; r.Bytes = new FileInfo(outPath).Length;
        return r;
    }
}

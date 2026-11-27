// Round 15 M1: endpoints of the Browser palette (feature "browser"; docs/prompts/prompt-15-design.md section 4).
//   GET  /api/browser/roots                 stored roots + the tab's project root, each with exists / error
//   POST /api/browser/roots                 {op: add | rename | remove, ...} -> machine setting browserRoots (never touches files)
//   GET  /api/browser/list?root=&dir=       sub-folders (with .cs counts) and .cs files of one folder
//   GET  /api/browser/thumb?root=&file=     the .png beside a .cs (image/png) or 404
//   GET  /api/browser/search?q=&root=       file-name search over the roots (cap 500, truncated flag)
//   POST /api/browser/copy-in               {root, file, mode} -> copy into <project>\lib\ (M3, BrowserCopy.CopyIn)
//   POST /api/browser/save-to               {file, root, dir, name, mode} -> project .cs into a library folder (M4)
//   POST /api/browser/update                {op: check | accept, file, origin, root?, expectSha?, force?} (M4)
// A request names a root id and a path relative to it; the server never takes a free path except the folder of "add".

using System.Text.Json.Nodes;
using SA.Build;

namespace SA.Projects;

public static class BrowserHttp
{
    static IResult Fail(string message, bool timeout = false) => Results.Ok(new { ok = false, message, timeout });

    static List<BrowserRoot> Stored(string machineDir) => BrowserPaths.Clean(MachineSettings.Load(machineDir).BrowserRoots);

    // the project root of the calling tab (none for a scratch / old-folder tab)
    static BrowserRoot? ProjectRoot(ProjectContext? ctx) => ctx?.ProjectFile == null ? null
        : new BrowserRoot { Id = BrowserPaths.ProjectId, Name = ctx.Name, Path = ctx.ProjectDir, Kind = "project" };

    static List<BrowserRoot> All(ProjectContext? ctx, string machineDir)
    {
        var list = new List<BrowserRoot>();
        if (ProjectRoot(ctx) is { } p) list.Add(p);
        list.AddRange(Stored(machineDir));
        return list;
    }

    static object View(BrowserRoot r)
    {
        bool exists = BrowserFs.Exists(r.Path);
        return new { id = r.Id, name = r.Name, kind = r.Kind, path = r.Path, exists, error = exists ? null : $"folder {r.Path} not found or not reachable" };
    }

    static List<object> RootList(ProjectContext? ctx, string machineDir) => All(ctx, machineDir).Select(View).ToList();

    // add / rename / remove (the page cannot set id or kind; a removed root's files stay where they are)
    public static object? Change(JsonObject body, string machineDir, out string? error)
    {
        error = null;
        string? Str(string k) => body[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
        var op = Str("op");
        BrowserRoot? changed = null;
        string? err = null;
        if (op == "add")
        {
            var path = Str("path");
            err = BrowserPaths.RootError(path);
            if (err == null && !BrowserFs.Exists(path!)) err = $"folder {path} not found";
            if (err == null)
            {
                var full = BrowserPaths.Normal(path!);
                var name = Str("name") is { } n0 ? BrowserPaths.CleanName(n0) : BrowserPaths.DefaultName(full);
                if (name == null) err = $"the name must be 1-{BrowserPaths.MaxName} characters";
                else
                    MachineSettings.Update(machineDir, s =>
                    {
                        var list = BrowserPaths.Clean(s.BrowserRoots);
                        if (list.Count >= BrowserPaths.MaxRoots) { err = $"the Browser holds at most {BrowserPaths.MaxRoots} folders"; return; }
                        if (list.Any(r => string.Equals(r.Path, full, StringComparison.OrdinalIgnoreCase))) { err = "this folder is already in the Browser"; return; }
                        changed = new BrowserRoot { Id = BrowserPaths.NewId(list), Path = full, Kind = BrowserPaths.KindOf(full), Name = BrowserPaths.Unique(name, list) };
                        list.Add(changed);
                        s.BrowserRoots = list;
                    });
            }
        }
        else if (op is "rename" or "remove")
        {
            var id = Str("id");
            var name = op == "rename" ? BrowserPaths.CleanName(Str("name")) : null;
            if (op == "rename" && name == null) err = $"the name must be 1-{BrowserPaths.MaxName} characters";
            else if (id == BrowserPaths.ProjectId) err = "the project folder is shown by itself and cannot be changed here";
            else
                MachineSettings.Update(machineDir, s =>
                {
                    var list = BrowserPaths.Clean(s.BrowserRoots);
                    var r = list.FirstOrDefault(x => x.Id == id);
                    if (r == null) { err = "this folder is no longer in the Browser"; return; }
                    if (op == "remove") list.Remove(r);
                    else r.Name = BrowserPaths.Unique(name!, list, r.Id);
                    changed = r;
                    s.BrowserRoots = list;
                });
        }
        else err = "unknown operation";
        error = err;
        return changed == null ? null : new { id = changed.Id, name = changed.Name, kind = changed.Kind, path = changed.Path };
    }

    static string? S(JsonObject b, string k) => b[k] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    public static object CopyView(CopyResult c) => new
    {
        ok = c.Ok, message = c.Message, conflict = c.Conflict, status = c.Status, file = c.File, png = c.Png,
        origin = c.Origin == null ? null : new { root = c.Origin.Root, path = c.Origin.Path, sha = c.Origin.Sha },
    };

    // a project file of this tab that may be written (M3 / M4); null = fine, else the answer to give
    static IResult? Writable(ProjectContext? ctx)
    {
        if (ctx == null) return ProjectHttp.Lost();
        if (ctx.ProjectFile == null) return Results.Ok(new { ok = false, needProject = true, message = "save the project first: objects are copied into its lib folder" });
        if (ctx.ReadOnly) return ProjectHttp.ReadOnly();
        return null;
    }

    static IResult Guarded(Func<object> f)
    {
        try { return Results.Ok(f()); }
        catch (BrowserTimeoutException e) { return Fail(e.Message, true); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fail($"the file cannot be copied: {e.Message}"); }
    }

    public static void MapBrowserApi(this WebApplication app, string machineDir)
    {
        ProjectContext? Ctx(HttpContext h, ProjectRegistry reg) => reg.Get(ProjectHttp.HandleOf(h));
        // a root id of this request: stored roots by id, "project" = the tab's project
        BrowserRoot? Root(HttpContext h, ProjectRegistry reg, string? id) =>
            id == BrowserPaths.ProjectId ? ProjectRoot(Ctx(h, reg)) : Stored(machineDir).FirstOrDefault(r => r.Id == id);

        app.MapGet("/api/browser/roots", (HttpContext h, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            return ctx == null ? ProjectHttp.Lost() : Results.Ok(new { ok = true, roots = RootList(ctx, machineDir), max = BrowserPaths.MaxRoots });
        });

        app.MapPost("/api/browser/roots", (HttpContext h, JsonObject body, ProjectRegistry reg) =>
        {
            var root = Change(body, machineDir, out var err);
            if (err != null) return Fail(err);
            return Results.Ok(new { ok = true, roots = RootList(Ctx(h, reg), machineDir), max = BrowserPaths.MaxRoots, root });
        });

        app.MapGet("/api/browser/list", (HttpContext h, string? root, string? dir, ProjectRegistry reg) =>
        {
            var r = Root(h, reg, root);
            if (r == null) return Fail("this folder is no longer in the Browser");
            var full = BrowserPaths.Resolve(r.Path, dir, "dir");
            if (full == null) return Fail("this path is not allowed in the Browser");
            try
            {
                if (!BrowserFs.Exists(full)) return Fail($"folder {Path.Combine(r.Name, dir ?? "")} not found or not reachable");
                var l = BrowserFs.List(r.Path, full);
                return Results.Ok(new
                {
                    ok = true, root = r.Id, dir = Path.GetRelativePath(Path.GetFullPath(r.Path), full) is var d && d == "." ? "" : d,
                    folders = l.Folders.Select(f => new { name = f.Name, dir = f.Dir, count = f.Count }),
                    files = l.Files.Select(f => new { name = f.Name, file = f.File, size = f.Size, mtime = f.Mtime, hasPng = f.HasPng }),
                });
            }
            catch (BrowserTimeoutException e) { return Fail(e.Message, true); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return Fail($"folder cannot be read: {e.Message}"); }
        });

        app.MapGet("/api/browser/thumb", (HttpContext h, string? root, string? file, ProjectRegistry reg) =>
        {
            var r = Root(h, reg, root);
            // the .cs names the tile; its .png beside it is the picture
            var cs = r == null ? null : BrowserPaths.Resolve(r.Path, file, "cs");
            var png = cs == null ? null : BrowserPaths.Resolve(r!.Path, Path.ChangeExtension(file!, ".png"), "png");
            if (png == null) return Results.NotFound();
            byte[]? bytes;
            try { bytes = BrowserFs.Png(png); }
            catch (Exception e) when (e is BrowserTimeoutException or IOException or UnauthorizedAccessException) { bytes = null; }
            if (bytes == null) return Results.NotFound();
            h.Response.Headers["X-Content-Type-Options"] = "nosniff";
            h.Response.Headers.CacheControl = "no-store";
            return Results.File(bytes, "image/png");
        });

        // M3: library object -> <project>\lib\ (mode ask | use | replace)
        app.MapPost("/api/browser/copy-in", (HttpContext h, JsonObject body, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (Writable(ctx) is { } no) return no;
            var r = Root(h, reg, S(body, "root"));
            if (r == null) return Fail("this folder is no longer in the Browser");
            return Guarded(() => CopyView(BrowserCopy.CopyIn(ctx!.ProjectDir, r, S(body, "file"), S(body, "mode"), DateTime.Now)));
        });

        // M4: a project .cs -> a library / shared root (mode ask | replace). Writes the library only; the page sets the origin.
        app.MapPost("/api/browser/save-to", (HttpContext h, JsonObject body, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (ctx == null) return ProjectHttp.Lost();
            var r = Root(h, reg, S(body, "root"));
            if (r == null) return Fail("this folder is no longer in the Browser");
            return Guarded(() => CopyView(BrowserCopy.SaveTo(ctx.ProjectDir, S(body, "file") ?? "", ctx.Referenced.Contains, r,
                                                             S(body, "dir"), S(body, "name"), S(body, "mode"))));
        });

        // M4: Update from library. op "check" -> state + both texts for the diff; op "accept" -> replace the lib\ copy.
        //   The origin's root is found by its display name; "root" (an id) = the folder the user picked with Locate…
        app.MapPost("/api/browser/update", (HttpContext h, JsonObject body, ProjectRegistry reg) =>
        {
            var ctx = Ctx(h, reg);
            if (ctx == null) return ProjectHttp.Lost();
            var file = S(body, "file");
            var o = BrowserCopy.OriginOf(body["origin"]);
            if (file == null || o == null) return Fail("this subassembly was not copied from the Browser");
            var picked = S(body, "root");
            var root = picked != null ? Root(h, reg, picked)
                : Stored(machineDir).FirstOrDefault(x => string.Equals(x.Name, o.Root, StringComparison.OrdinalIgnoreCase));
            if (root != null && picked != null) o = o with { Root = root.Name };
            if (S(body, "op") == "accept")
            {
                if (Writable(ctx) is { } no) return no;
                if (root == null) return Fail($"the Browser has no folder named {o.Root}");
                bool force = body["force"] is JsonValue fv && fv.TryGetValue<bool>(out var f) && f;
                return Guarded(() => CopyView(BrowserCopy.Accept(ctx.ProjectDir, file, o, root, S(body, "expectSha"), force, DateTime.Now)));
            }
            return Guarded(() =>
            {
                var u = BrowserCopy.Check(ctx.ProjectDir, file, o, root);
                return new { ok = true, state = u.State, message = u.Message, source = u.Source, lib = u.Lib, sourceSha = u.SourceSha,
                             libEdited = u.LibEdited, root = root?.Id, rootName = o.Root };
            });
        });

        app.MapGet("/api/browser/search", (HttpContext h, string? q, string? root, ProjectRegistry reg) =>
        {
            q = q?.Trim();
            if (string.IsNullOrEmpty(q) || q.Length < 2 || q.Length > 100) return Fail("type 2 to 100 characters to search");
            var ctx = Ctx(h, reg);
            var roots = All(ctx, machineDir);
            if (!string.IsNullOrEmpty(root)) roots = roots.Where(x => x.Id == root).ToList();
            var s = BrowserFs.Search(roots, q);
            return Results.Ok(new
            {
                ok = true, truncated = s.Truncated, timeout = s.Timeout, max = BrowserFs.MaxResults,
                results = s.Results.Select(x => new { root = x.Root, rootName = x.RootName, file = x.File, dir = x.Dir, name = x.Name, hasPng = x.HasPng }),
            });
        });
    }
}

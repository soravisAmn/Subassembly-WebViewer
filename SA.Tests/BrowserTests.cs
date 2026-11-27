// Round 15 M1: the Browser palette's server side (SA.Engine/Projects/Browser.cs, SA.Server/Projects/BrowserApi.cs).
// Temp folders only (library folders, machine folder, projects); never the user's settings, library or projects.

using System.Diagnostics;
using System.Text.Json;
using SA.Hosting;
using SA.Projects;

static class BrowserTests
{
    static readonly byte[] Png1 = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");

    static string Temp(string tag)
    {
        var d = Path.Combine(Path.GetTempPath(), "sa-browser-test-" + tag + "-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(d);
        return d;
    }
    static void Write(string path, string text = "public class X {}\r\n")
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text);
    }
    static void Del(string d) { try { Directory.Delete(d, true); } catch { } }

    // a junction (no admin rights needed) or null when the OS refuses
    static bool Junction(string link, string target)
    {
        try
        {
            var p = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{target}\"") { CreateNoWindow = true, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true })!;
            p.WaitForExit(10000);
            return Directory.Exists(link);
        }
        catch { return false; }
    }

    // A small library: Fence.cs (+ png), Walls\Wall.cs, Walls\Deep\Deeper.cs, bin\Skip.cs, .git\Hidden.cs, notes.txt, fake.png
    static string Library()
    {
        var lib = Temp("lib");
        Write(Path.Combine(lib, "Fence.cs"));
        File.WriteAllBytes(Path.Combine(lib, "Fence.png"), Png1);
        Write(Path.Combine(lib, "Walls", "Wall.cs"));
        Write(Path.Combine(lib, "Walls", "Deep", "Deeper.cs"));
        Write(Path.Combine(lib, "bin", "Skip.cs"));
        Write(Path.Combine(lib, ".git", "Hidden.cs"));
        Write(Path.Combine(lib, "Walls", ".backup", "Wall.20261127-120000.cs"));
        Write(Path.Combine(lib, "notes.txt"), "x");
        Write(Path.Combine(lib, "Fake.cs"));
        File.WriteAllText(Path.Combine(lib, "Fake.png"), "not a picture");
        return lib;
    }

    public static void Run(Action<string, Action> test)
    {
        RunServer(test);
        RunCopyIn(test);
        RunLibrary(test);
    }

    // ---------- M4: Save to library, Update from library ----------
    static void RunLibrary(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 15 M4: Save to library, Update from library");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }
        var now = new DateTime(2026, 11, 28, 10, 0, 0);
        const string V1 = "// v1\r\npublic class Fence {}\r\n", V2 = "// v2\r\npublic class Fence { int x; }\r\n";
        BrowserRoot Lib(string p) => new() { Id = "r00000001", Name = "SA-Library", Path = p, Kind = "library" };

        test("save to library: .cs + .png into a (new) sub-folder; existing target = ask with same / different; replace overwrites; bad names refused", () =>
        {
            var lib = Temp("svlib"); var proj = Temp("svproj");
            try
            {
                Write(Path.Combine(proj, "Fence.cs"), V1);
                File.WriteAllBytes(Path.Combine(proj, "Fence.png"), Png1);
                var r = BrowserCopy.SaveTo(proj, "Fence.cs", _ => false, Lib(lib), @"Fences\New", null, "ask");
                Is(r.Ok && r.Status == "saved" && r.File == @"Fences\New\Fence.cs" && r.Png, "saved " + r.Status + " " + r.Message);
                Is(File.ReadAllText(Path.Combine(lib, "Fences", "New", "Fence.cs")) == V1 && File.Exists(Path.Combine(lib, "Fences", "New", "Fence.png")), "files");
                Is(r.Origin!.Root == "SA-Library" && r.Origin.Path == @"Fences\New\Fence.cs" && r.Origin.Sha == BrowserCopy.ShaOf(Path.Combine(proj, "Fence.cs")), "origin");
                var same = BrowserCopy.SaveTo(proj, "Fence.cs", _ => false, Lib(lib), @"Fences\New", "Fence", "ask");
                Is(same.Conflict && same.Status == "same", "same content");
                File.WriteAllText(Path.Combine(proj, "Fence.cs"), V2);
                var diff = BrowserCopy.SaveTo(proj, "Fence.cs", _ => false, Lib(lib), @"Fences\New", null, "ask");
                Is(diff.Conflict && diff.Status == "different" && File.ReadAllText(Path.Combine(lib, "Fences", "New", "Fence.cs")) == V1, "different, not written");
                Is(BrowserCopy.SaveTo(proj, "Fence.cs", _ => false, Lib(lib), @"Fences\New", null, "replace").Status == "saved"
                   && File.ReadAllText(Path.Combine(lib, "Fences", "New", "Fence.cs")) == V2, "replaced");
                foreach (var (d, n) in new[] { (@"..\out", "x"), ("", @"..\x"), (@"C:\x", "x"), ("", "a:b"), (".git", "x"), ("", "CON") })
                    Is(!BrowserCopy.SaveTo(proj, "Fence.cs", _ => false, Lib(lib), d, n, "ask").Ok, $"bad {d} {n}");
                Is(!BrowserCopy.SaveTo(proj, "Missing.cs", _ => false, Lib(lib), "", null, "ask").Ok, "missing source");
                Is(!BrowserCopy.SaveTo(proj, "Fence.cs", _ => false, new BrowserRoot { Id = "project", Name = "P", Path = proj, Kind = "project" }, "", null, "ask").Ok, "not into the project root");
                Is(!Directory.Exists(Path.Combine(Path.GetDirectoryName(lib)!, "out")), "nothing outside the root");
            }
            finally { Del(lib); Del(proj); }
        });

        test("update: up to date / changed (diff texts) / lib copy edited / source missing / root unknown / lib copy missing", () =>
        {
            var lib = Temp("uplib"); var proj = Temp("upproj");
            try
            {
                Write(Path.Combine(lib, "Fence.cs"), V1);
                var c = BrowserCopy.CopyIn(proj, Lib(lib), "Fence.cs", "ask", now);
                var o = c.Origin!;
                Is(BrowserCopy.Check(proj, @"lib\Fence.cs", o, Lib(lib)).State == "upToDate", "up to date");
                File.WriteAllText(Path.Combine(lib, "Fence.cs"), V2);
                var ch = BrowserCopy.Check(proj, @"lib\Fence.cs", o, Lib(lib));
                Is(ch.State == "changed" && ch.Source == V2 && ch.Lib == V1 && !ch.LibEdited && ch.SourceSha == BrowserCopy.ShaOf(Path.Combine(lib, "Fence.cs")), "changed");
                File.AppendAllText(Path.Combine(proj, "lib", "Fence.cs"), "// mine\r\n");
                Is(BrowserCopy.Check(proj, @"lib\Fence.cs", o, Lib(lib)).LibEdited, "edited locally");
                Is(BrowserCopy.Check(proj, @"lib\Fence.cs", o, null).State == "noRoot", "no root");
                Is(BrowserCopy.Check(proj, @"lib\Fence.cs", o with { Path = "Gone.cs" }, Lib(lib)).State == "missing", "missing");
                Is(BrowserCopy.Check(proj, @"lib\Other.cs", o, Lib(lib)).State == "noLib", "no lib copy");
                Is(BrowserCopy.Check(proj, @"lib\Fence.cs", o with { Path = @"..\x.cs" }, Lib(lib)).State == "missing", "bad origin path = missing");
            }
            finally { Del(lib); Del(proj); }
        });

        test("update accept: lib copy replaced, previous kept in lib\\.backup\\ (+ png), origin sha updated; local edits need force; a newer library file is refused", () =>
        {
            var lib = Temp("aclib"); var proj = Temp("acproj");
            try
            {
                Write(Path.Combine(lib, "Fence.cs"), V1);
                File.WriteAllBytes(Path.Combine(lib, "Fence.png"), Png1);
                var o = BrowserCopy.CopyIn(proj, Lib(lib), "Fence.cs", "ask", now).Origin!;
                File.WriteAllText(Path.Combine(lib, "Fence.cs"), V2);
                var sha2 = BrowserCopy.ShaOf(Path.Combine(lib, "Fence.cs"));
                Is(!BrowserCopy.Accept(proj, @"lib\Fence.cs", o, Lib(lib), new string('0', 64), false, now).Ok, "library changed again");
                var a = BrowserCopy.Accept(proj, @"lib\Fence.cs", o, Lib(lib), sha2, false, now);
                Is(a.Ok && a.Status == "updated" && a.Origin!.Sha == sha2 && File.ReadAllText(Path.Combine(proj, "lib", "Fence.cs")) == V2, "updated");
                var bak = Path.Combine(proj, "lib", ".backup", "Fence.20261128-100000.cs");
                Is(File.ReadAllText(bak) == V1 && File.Exists(Path.ChangeExtension(bak, ".png")), "backup + png");
                Is(File.ReadAllText(Path.Combine(lib, "Fence.cs")) == V2, "library untouched");
                // edited locally: refused without force
                File.AppendAllText(Path.Combine(proj, "lib", "Fence.cs"), "// mine\r\n");
                File.WriteAllText(Path.Combine(lib, "Fence.cs"), V1);
                Is(!BrowserCopy.Accept(proj, @"lib\Fence.cs", a.Origin, Lib(lib), null, false, now).Ok, "edited needs force");
                var f = BrowserCopy.Accept(proj, @"lib\Fence.cs", a.Origin, Lib(lib), null, true, now.AddSeconds(1));
                Is(f.Ok && File.ReadAllText(Path.Combine(proj, "lib", "Fence.cs")) == V1, "forced");
                Is(Directory.GetFiles(Path.Combine(proj, "lib", ".backup"), "*.cs").Length == 2, "two backups");
            }
            finally { Del(lib); Del(proj); }
        });

        test("lib\\.backup\\ is left out by Pack and by the Browser list; Build gets only referenced files", () =>
        {
            var parent = Temp("pkproj");
            try
            {
                var dir = Path.Combine(parent, "P"); Directory.CreateDirectory(dir);
                Write(Path.Combine(dir, "lib", "Fence.cs"), V1);
                Write(Path.Combine(dir, "lib", ".backup", "Fence.20261128-100000.cs"), V1);
                Write(Path.Combine(dir, "lib", "Extra.cs"), V1);
                var json = """{"version":3,"assemblies":[{"id":"a1","name":"A","items":[{"id":"i1","file":"lib\\Fence.cs","params":{}}]}]}""";
                File.WriteAllText(Path.Combine(dir, "P.assembly.json"), json);
                var c = (System.Text.Json.Nodes.JsonObject)System.Text.Json.Nodes.JsonNode.Parse(json)!;
                var ctx = new ProjectContext { Handle = "h", ProjectFile = Path.Combine(dir, "P.assembly.json"), ProjectDir = dir };
                var dry = ProjectPack.Pack(ctx, new PackReq(c, null, false, true), now);
                Is(dry.Entries.Contains("lib/Fence.cs") && dry.Entries.Contains("lib/Extra.cs"), "lib packed: " + string.Join(",", dry.Entries));
                Is(!dry.Entries.Any(e => e.Contains(".backup")), "no .backup in the zip");
                Is(string.Join(",", ProjectFile.Files(c)) == @"lib\Fence.cs", "Build files = referenced only");
            }
            finally { Del(parent); }
        });

        test("update / save-to api: check finds the root by its name, Locate (root id) renames origin.root; accept needs a writable project", () =>
        {
            using var h = EditionTests.Host.Start(Array.Empty<string>());
            var lib = Temp("aplib"); var proj = Temp("approj");
            JsonElement J(HttpResponseMessage m) => JsonDocument.Parse(m.Content.ReadAsStringAsync().Result).RootElement;
            try
            {
                Write(Path.Combine(lib, "Fence.cs"), V1);
                var root = J(h.Send(HttpMethod.Post, "/api/browser/roots", JsonSerializer.Serialize(new { op = "add", path = lib, name = "SA-Library" }))).GetProperty("root");
                var id = root.GetProperty("id").GetString();
                var n = J(h.Send(HttpMethod.Post, "/api/project/new", JsonSerializer.Serialize(new { parent = proj, name = "P1", tab = "t1" }))).GetProperty("handle").GetString()!;
                JsonElement P(string url, object b) => J(h.Send(HttpMethod.Post, url, JsonSerializer.Serialize(b), tweak: q => q.Headers.Add(ProjectHttp.Header, n)));
                var c = P("/api/browser/copy-in", new { root = id, file = "Fence.cs" });
                var origin = JsonSerializer.Deserialize<Dictionary<string, string>>(c.GetProperty("origin").GetRawText())!;
                File.WriteAllText(Path.Combine(lib, "Fence.cs"), V2);
                var chk = P("/api/browser/update", new { op = "check", file = @"lib\Fence.cs", origin });
                Is(chk.GetProperty("state").GetString() == "changed" && chk.GetProperty("source").GetString() == V2 && chk.GetProperty("root").GetString() == id, "check " + chk);
                var other = new Dictionary<string, string>(origin) { ["root"] = "Old name" };
                Is(P("/api/browser/update", new { op = "check", file = @"lib\Fence.cs", origin = other }).GetProperty("state").GetString() == "noRoot", "root by name");
                var loc = P("/api/browser/update", new { op = "check", file = @"lib\Fence.cs", origin = other, root = id });
                Is(loc.GetProperty("state").GetString() == "changed" && loc.GetProperty("rootName").GetString() == "SA-Library", "locate");
                var acc = P("/api/browser/update", new { op = "accept", file = @"lib\Fence.cs", origin, expectSha = chk.GetProperty("sourceSha").GetString() });
                Is(acc.GetProperty("ok").GetBoolean() && acc.GetProperty("status").GetString() == "updated", "accept " + acc);
                Is(File.ReadAllText(Path.Combine(proj, "P1", "lib", "Fence.cs")) == V2, "file");
                Is(!P("/api/browser/update", new { op = "check", file = @"lib\Fence.cs", origin = new { root = "x", path = @"C:\x.cs", sha = "1" } }).GetProperty("ok").GetBoolean(), "bad origin");
                var sv = P("/api/browser/save-to", new { file = @"lib\Fence.cs", root = id, dir = "Copies", name = "Fence2" });
                Is(sv.GetProperty("status").GetString() == "saved" && File.Exists(Path.Combine(lib, "Copies", "Fence2.cs")), "save-to " + sv);
                var sc = J(h.Send(HttpMethod.Post, "/api/project/scratch", """{"tab":"t2"}""")).GetProperty("handle").GetString()!;
                var noProj = J(h.Send(HttpMethod.Post, "/api/browser/update", JsonSerializer.Serialize(new { op = "accept", file = @"lib\Fence.cs", origin }), tweak: q => q.Headers.Add(ProjectHttp.Header, sc)));
                Is(!noProj.GetProperty("ok").GetBoolean(), "scratch cannot accept");
            }
            finally { Del(lib); Del(proj); }
        });
    }

    // ---------- M3: copy into <project>\lib\ ----------
    static void RunCopyIn(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 15 M3: Browser copy-in, origin");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }
        var now = new DateTime(2026, 11, 28, 9, 30, 0);
        const string Crlf = "// library Fence\r\npublic class Fence {}\r\n";

        (string lib, string proj, BrowserRoot root) Setup()
        {
            var lib = Temp("cplib"); var proj = Temp("cpproj");
            Write(Path.Combine(lib, "Fence", "Fence.cs"), Crlf);
            File.WriteAllBytes(Path.Combine(lib, "Fence", "Fence.png"), Png1);
            Write(Path.Combine(lib, "Plain.cs"), "public class Plain {}\n");
            return (lib, proj, new BrowserRoot { Id = "r00000001", Name = "SA-Library", Path = lib, Kind = "library" });
        }

        test("copy-in: .cs + .png copied byte for byte into lib\\, origin = root name + relative path + sha, the source untouched", () =>
        {
            var (lib, proj, root) = Setup();
            try
            {
                var src = Path.Combine(lib, "Fence", "Fence.cs");
                var t0 = File.GetLastWriteTimeUtc(src);
                var r = BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "ask", now);
                Is(r.Ok && r.Status == "copied" && r.File == @"lib\Fence.cs" && r.Png, "result " + r.Status + " " + r.File);
                Is(File.ReadAllText(Path.Combine(proj, "lib", "Fence.cs")) == Crlf, "CRLF kept");
                Is(File.ReadAllBytes(Path.Combine(proj, "lib", "Fence.png")).SequenceEqual(Png1), "png");
                Is(r.Origin!.Root == "SA-Library" && r.Origin.Path == @"Fence\Fence.cs" && r.Origin.Sha == BrowserCopy.ShaOf(src), "origin");
                Is(!Path.IsPathRooted(r.Origin.Path) && !r.Origin.Path.Contains(':'), "origin relative");
                Is(File.GetLastWriteTimeUtc(src) == t0 && File.ReadAllText(src) == Crlf, "source untouched");
                Is(!Directory.GetFiles(Path.Combine(proj, "lib"), "*.copying", SearchOption.AllDirectories).Any(), "no temp files left");
                var lf = BrowserCopy.CopyIn(proj, root, "Plain.cs", null, now);
                Is(File.ReadAllText(Path.Combine(proj, "lib", "Plain.cs")) == "public class Plain {}\n" && !lf.Png, "LF kept, no png");
            }
            finally { Del(lib); Del(proj); }
        });

        test("copy-in collision: identical = reuse without writing; different = conflict; use keeps it, replace keeps a backup", () =>
        {
            var (lib, proj, root) = Setup();
            try
            {
                BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "ask", now);
                var dst = Path.Combine(proj, "lib", "Fence.cs");
                File.SetLastWriteTimeUtc(dst, new DateTime(2020, 1, 1));
                var same = BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "ask", now);
                Is(same.Status == "same" && File.GetLastWriteTimeUtc(dst) == new DateTime(2020, 1, 1), "no write for identical");
                File.WriteAllText(dst, "// edited in the project\r\n");
                var ask = BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "ask", now);
                Is(ask.Ok && ask.Conflict && ask.Status == null && File.ReadAllText(dst) == "// edited in the project\r\n", "conflict, nothing written");
                var use = BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "use", now);
                Is(use.Status == "kept" && use.Origin!.Sha == BrowserCopy.ShaOf(dst) && File.ReadAllText(dst).StartsWith("// edited"), "use existing");
                var rep = BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "replace", now);
                Is(rep.Status == "replaced" && File.ReadAllText(dst) == Crlf, "replaced");
                var bak = Path.Combine(proj, "lib", ".backup", "Fence.20261128-093000.cs");
                Is(File.Exists(bak) && File.ReadAllText(bak).StartsWith("// edited"), "backup " + string.Join(",", Directory.GetFiles(Path.Combine(proj, "lib"), "*", SearchOption.AllDirectories)));
                Is(!BrowserCopy.CopyIn(proj, root, @"Fence\Fence.cs", "explode", now).Ok, "unknown mode");
                Is(!BrowserFs.List(proj, Path.Combine(proj, "lib")).Folders.Any(), "lib\\.backup not listed by the Browser");
            }
            finally { Del(lib); Del(proj); }
        });

        test("copy-in refuses bad paths and missing / oversized files; an object of the project itself is used in place", () =>
        {
            var (lib, proj, root) = Setup();
            try
            {
                foreach (var bad in new[] { @"..\x.cs", @"C:\Windows\x.cs", "Fence.png", @"\\server\s\x.cs" })
                    Is(!BrowserCopy.CopyIn(proj, root, bad, "ask", now).Ok, "bad " + bad);
                Is(!BrowserCopy.CopyIn(proj, root, "Missing.cs", "ask", now).Ok, "missing");
                File.WriteAllBytes(Path.Combine(lib, "Huge.cs"), new byte[BrowserPaths.MaxCs + 1]);
                Is(!BrowserCopy.CopyIn(proj, root, "Huge.cs", "ask", now).Ok, "too large");
                Write(Path.Combine(proj, "parts", "Own.cs"));
                var pr = BrowserCopy.CopyIn(proj, new BrowserRoot { Id = "project", Name = "P", Path = proj, Kind = "project" }, @"parts\Own.cs", "ask", now);
                Is(pr.Ok && pr.Status == "inProject" && pr.File == @"parts\Own.cs" && pr.Origin == null && !Directory.Exists(Path.Combine(proj, "lib")), "in project");
            }
            finally { Del(lib); Del(proj); }
        });

        test("project file: origin is kept on open and save; a bad origin (absolute path, no sha) is dropped on open and refused on save", () =>
        {
            var sha = new string('a', 64);
            var json = $$$"""
                {"version":3,"assemblies":[{"id":"a1","name":"A","items":[
                {"id":"i1","file":"lib\\Fence.cs","params":{},"origin":{"root":"SA-Library","path":"Fence\\Fence.cs","sha":"{{{sha}}}"}},
                {"id":"i2","file":"lib\\Gate.cs","params":{},"origin":{"root":"SA-Library","path":"D:\\lib\\Gate.cs","sha":"{{{sha}}}"}},
                {"id":"i3","file":"lib\\Post.cs","params":{},"origin":{"root":"SA-Library","path":"Post.cs"}}]}]}
                """;
            var r = ProjectFile.Open(json, Path.GetTempPath());
            var items = ProjectFile.Items(r.Content!).ToList();
            Is(BrowserCopy.OriginOf(items[0]["origin"])?.Path == @"Fence\Fence.cs", "kept");
            Is(!items[1].ContainsKey("origin") && !items[2].ContainsKey("origin"), "bad ones dropped");
            Is(ProjectFile.Validate(r.Content!) == null, "valid after open");
            items[0]["origin"]!["path"] = @"C:\x\Fence.cs";
            Is(ProjectFile.Validate(r.Content!) != null, "absolute origin refused on save");
        });

        test("copy-in api: needs a saved project (scratch refused with needProject), adds files to lib\\, unknown root refused", () =>
        {
            using var h = EditionTests.Host.Start(Array.Empty<string>());
            var (lib, proj, _) = Setup();
            JsonElement J(HttpResponseMessage m) => JsonDocument.Parse(m.Content.ReadAsStringAsync().Result).RootElement;
            try
            {
                var id = J(h.Send(HttpMethod.Post, "/api/browser/roots", JsonSerializer.Serialize(new { op = "add", path = lib }))).GetProperty("root").GetProperty("id").GetString();
                var sc = J(h.Send(HttpMethod.Post, "/api/project/scratch", """{"tab":"t1"}""")).GetProperty("handle").GetString()!;
                var body = JsonSerializer.Serialize(new { root = id, file = @"Fence\Fence.cs", mode = "ask" });
                var s = J(h.Send(HttpMethod.Post, "/api/browser/copy-in", body, tweak: q => q.Headers.Add(ProjectHttp.Header, sc)));
                Is(!s.GetProperty("ok").GetBoolean() && s.GetProperty("needProject").GetBoolean(), "scratch " + s);
                Is(!Directory.GetDirectories(Path.Combine(h.Machine, "scratch")).Any(d => Directory.Exists(Path.Combine(d, "lib"))) && !Directory.Exists(Path.Combine(h.Machine, "scratch", "lib")), "no lib next to scratch");
                var n = J(h.Send(HttpMethod.Post, "/api/project/new", JsonSerializer.Serialize(new { parent = proj, name = "P1", tab = "t2" }))).GetProperty("handle").GetString()!;
                var c = J(h.Send(HttpMethod.Post, "/api/browser/copy-in", body, tweak: q => q.Headers.Add(ProjectHttp.Header, n)));
                Is(c.GetProperty("ok").GetBoolean() && c.GetProperty("status").GetString() == "copied" && c.GetProperty("file").GetString() == @"lib\Fence.cs", "copied " + c);
                Is(c.GetProperty("origin").GetProperty("root").GetString() == Path.GetFileName(lib), "origin root name");
                Is(File.Exists(Path.Combine(proj, "P1", "lib", "Fence.cs")) && File.Exists(Path.Combine(proj, "P1", "lib", "Fence.png")), "files");
                var u = J(h.Send(HttpMethod.Post, "/api/browser/copy-in", JsonSerializer.Serialize(new { root = "r99999999", file = "x.cs" }), tweak: q => q.Headers.Add(ProjectHttp.Header, n)));
                Is(!u.GetProperty("ok").GetBoolean(), "unknown root");
            }
            finally { Del(lib); Del(proj); }
        });
    }

    static void RunServer(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 15: Browser (roots, list, thumb, search)");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }

        // ---------- path rules ----------
        test("browser: relative paths inside the root resolve; '..', absolute, UNC, ':' streams, hidden, devices and other extensions are refused", () =>
        {
            var lib = Library();
            try
            {
                Is(BrowserPaths.Resolve(lib, "", "dir") == Path.GetFullPath(lib), "root itself");
                Is(BrowserPaths.Resolve(lib, "Walls", "dir") != null, "sub-folder");
                Is(BrowserPaths.Resolve(lib, "Walls/Deep", "dir") != null, "forward slash");
                Is(BrowserPaths.Resolve(lib, @"Walls\Wall.cs", "cs") != null, "a .cs");
                Is(BrowserPaths.Resolve(lib, "Fence.png", "png") != null, "a .png");
                foreach (var bad in new[] { "..", @"..\x.cs", @"Walls\..\..\x.cs", @"C:\x.cs", "C:x.cs", @"\x.cs", "/x.cs", @"\\server\share\x.cs", "//server/share/x.cs",
                                            "Fence.cs:secret", "Fence.cs::$DATA", @".git\Hidden.cs", ".hidden.cs", @"Walls\.\Wall.cs", "CON.cs", "nul.cs", "Fence.cs.", "Fence.cs ",
                                            @"Walls\\Wall.cs", "Fence.exe", "Fence.dll", "Fence.json", ".cs", "a*.cs", "a?.cs" })
                    Is(BrowserPaths.Resolve(lib, bad, "cs") == null, "should refuse " + bad);
                Is(BrowserPaths.Resolve(lib, "Fence.cs", "png") == null && BrowserPaths.Resolve(lib, "Fence.png", "cs") == null, "extension must match the kind");
                Is(BrowserPaths.Resolve(lib, "Fence.cs", "exe") == null, "unknown kind");
                Is(BrowserPaths.Resolve(lib, "..", "dir") == null && BrowserPaths.Resolve(lib, @"C:\", "dir") == null, "dir escapes");
            }
            finally { Del(lib); }
        });

        test("browser: a junction that points outside the root is refused and not listed (skipped when the OS cannot make one)", () =>
        {
            var lib = Library(); var outside = Temp("outside");
            try
            {
                Write(Path.Combine(outside, "Secret.cs"));
                Write(Path.Combine(lib, "Inner", "In.cs"));
                if (!Junction(Path.Combine(lib, "Out"), outside)) { Console.WriteLine("        (junction not created: skipped)"); return; }
                Is(BrowserPaths.Resolve(lib, @"Out\Secret.cs", "cs") == null, "file through the junction");
                Is(BrowserPaths.Resolve(lib, "Out", "dir") == null, "the junction itself");
                var l = BrowserFs.List(lib, lib);
                Is(!l.Folders.Any(f => f.Name == "Out"), "listed: " + string.Join(",", l.Folders.Select(f => f.Name)));
                Is(!BrowserFs.Search(new[] { new BrowserRoot { Id = "r00000001", Name = "L", Path = lib } }, "Secret").Results.Any(), "search follows the junction");
                // a junction that stays inside the root is fine
                if (Junction(Path.Combine(lib, "InnerLink"), Path.Combine(lib, "Inner")))
                    Is(BrowserPaths.Resolve(lib, @"InnerLink\In.cs", "cs") != null, "inner junction");
            }
            finally { Del(lib); Del(outside); }
        });

        // ---------- list / search / thumbnails ----------
        test("browser: list = visible sub-folders with .cs counts below them and .cs files with hasPng; bin, .git, .backup, other files left out", () =>
        {
            var lib = Library();
            try
            {
                var l = BrowserFs.List(lib, lib);
                Is(string.Join(",", l.Folders.Select(f => $"{f.Name}:{f.Count}")) == "Walls:2", "folders " + string.Join(",", l.Folders.Select(f => $"{f.Name}:{f.Count}")));
                Is(string.Join(",", l.Files.Select(f => $"{f.Name}:{f.HasPng}")) == "Fake.cs:True,Fence.cs:True", "files " + string.Join(",", l.Files.Select(f => $"{f.Name}:{f.HasPng}")));
                var w = BrowserFs.List(lib, Path.Combine(lib, "Walls"));
                Is(w.Folders.Single().Dir == @"Walls\Deep" && w.Files.Single().File == @"Walls\Wall.cs", "relative paths");
            }
            finally { Del(lib); }
        });

        test("browser: search is a case-insensitive name substring, recursive, skips bin / obj / .git / node_modules / .backup, caps at 500 with truncated", () =>
        {
            var lib = Library(); var big = Temp("big");
            try
            {
                var root = new BrowserRoot { Id = "r00000001", Name = "Lib", Path = lib };
                var s = BrowserFs.Search(new[] { root }, "WALL");
                Is(string.Join(",", s.Results.Select(h => h.File)) == @"Walls\Wall.cs", "hits " + string.Join(",", s.Results.Select(h => h.File)));
                Is(!s.Truncated && s.Results[0].RootName == "Lib" && s.Results[0].Dir == "Walls", "fields");
                Is(!BrowserFs.Search(new[] { root }, "Skip").Results.Any() && !BrowserFs.Search(new[] { root }, "Hidden").Results.Any(), "skipped folders");
                for (int i = 0; i < 520; i++) File.WriteAllText(Path.Combine(big, $"Part{i:000}.cs"), "");
                var b = BrowserFs.Search(new[] { new BrowserRoot { Id = "r00000002", Name = "Big", Path = big } }, "part");
                Is(b.Results.Count == 500 && b.Truncated, $"cap {b.Results.Count} {b.Truncated}");
            }
            finally { Del(lib); Del(big); }
        });

        test("browser: thumbnails only for a real PNG within the size limit", () =>
        {
            var lib = Library();
            try
            {
                Is(BrowserFs.Png(Path.Combine(lib, "Fence.png")) is { Length: > 8 }, "real png");
                Is(BrowserFs.Png(Path.Combine(lib, "Fake.png")) == null, "text with .png");
                Is(BrowserFs.Png(Path.Combine(lib, "Missing.png")) == null, "missing");
                File.WriteAllBytes(Path.Combine(lib, "Huge.png"), Png1.Concat(new byte[BrowserPaths.MaxPng]).ToArray());
                Is(BrowserFs.Png(Path.Combine(lib, "Huge.png")) == null, "too large");
            }
            finally { Del(lib); }
        });

        test("browser: a slow folder call gives a timeout error within the limit (offline share)", () =>
        {
            var old = BrowserFs.Timeout;
            BrowserFs.Timeout = TimeSpan.FromMilliseconds(200);
            try
            {
                var sw = Stopwatch.StartNew();
                bool timedOut = false;
                try { BrowserFs.Timed(() => { Thread.Sleep(3000); return 1; }, "the folder"); } catch (BrowserTimeoutException) { timedOut = true; }
                Is(timedOut && sw.ElapsedMilliseconds < 2000, $"timeout {timedOut} {sw.ElapsedMilliseconds} ms");
                Is(BrowserFs.Timed(() => 7, "x") == 7, "fast call");
            }
            finally { BrowserFs.Timeout = old; }
        });

        // ---------- stored roots ----------
        test("browser: stored roots read through Clean: bad, relative, drive-root, duplicate and extra entries dropped; names made unique", () =>
        {
            var a = Temp("a"); var b = Temp("b");
            try
            {
                var list = BrowserPaths.Clean(new BrowserRoot?[]
                {
                    new() { Id = "r00000001", Name = "Lib", Path = a },
                    new() { Id = "r00000002", Name = "Lib", Path = b },
                    new() { Id = "r00000003", Name = "Again", Path = a + "\\" },
                    new() { Id = "r00000004", Name = "Rel", Path = "relative\\x" },
                    new() { Id = "r00000005", Name = "Drive", Path = "C:\\" },
                    new() { Id = "bad", Name = "BadId", Path = b },
                    null,
                    new() { Id = "r00000006", Name = "", Path = @"\\server\share\SA" },
                });
                Is(string.Join("|", list.Select(r => r.Name)) == "Lib|Lib (2)|SA", "names " + string.Join("|", list.Select(r => r.Name)));
                Is(list[2].Kind == "shared" && list[0].Kind == "library", "kinds");
                var many = Enumerable.Range(0, 30).Select(i => (BrowserRoot?)new BrowserRoot { Id = $"r{i:x8}", Name = "N", Path = $@"D:\lib{i}" });
                Is(BrowserPaths.Clean(many).Count == BrowserPaths.MaxRoots, "max 20");
                Is(BrowserPaths.RootError("C:\\") != null && BrowserPaths.RootError("D:") != null && BrowserPaths.RootError("x\\y") != null && BrowserPaths.RootError(a) == null, "root errors");
            }
            finally { Del(a); Del(b); }
        });

        // ---------- HTTP (desktop host, temp machine folder) ----------
        using (var h = EditionTests.Host.Start(Array.Empty<string>()))
        {
            var lib = Library(); var shared = Temp("shared");
            JsonElement J(HttpResponseMessage r) => JsonDocument.Parse(r.Content.ReadAsStringAsync().Result).RootElement;
            JsonElement Get(string p) => J(h.Send(HttpMethod.Get, p));
            JsonElement Post(string p, object body) => J(h.Send(HttpMethod.Post, p, JsonSerializer.Serialize(body)));
            string Q(string s) => Uri.EscapeDataString(s);
            try
            {
                string libId = "";
                test("browser api: add a root (name = folder name, kind library / shared), saved in settings.json; duplicates, drive roots, missing folders refused", () =>
                {
                    Is(Get("/api/browser/roots").GetProperty("roots").GetArrayLength() == 0, "empty at first");
                    var r = Post("/api/browser/roots", new { op = "add", path = lib });
                    Is(r.GetProperty("ok").GetBoolean(), "add " + r);
                    libId = r.GetProperty("root").GetProperty("id").GetString()!;
                    Is(System.Text.RegularExpressions.Regex.IsMatch(libId, "^r[0-9a-f]{8}$"), "id " + libId);
                    Is(r.GetProperty("root").GetProperty("name").GetString() == Path.GetFileName(lib) && r.GetProperty("root").GetProperty("kind").GetString() == "library", "name / kind");
                    Is(File.ReadAllText(Path.Combine(h.Machine, "settings.json")).Contains("browserRoots"), "settings.json");
                    Is(!Post("/api/browser/roots", new { op = "add", path = lib + "\\" }).GetProperty("ok").GetBoolean(), "duplicate");
                    Is(!Post("/api/browser/roots", new { op = "add", path = "C:\\" }).GetProperty("ok").GetBoolean(), "drive root");
                    Is(!Post("/api/browser/roots", new { op = "add", path = Path.Combine(lib, "nope") }).GetProperty("ok").GetBoolean(), "missing");
                    Is(!Post("/api/browser/roots", new { op = "add", path = "relative" }).GetProperty("ok").GetBoolean(), "relative");
                    Is(!Post("/api/browser/roots", new { op = "explode" }).GetProperty("ok").GetBoolean(), "unknown op");
                    var r2 = Post("/api/browser/roots", new { op = "add", path = shared, name = Path.GetFileName(lib) });
                    Is(r2.GetProperty("root").GetProperty("name").GetString() == Path.GetFileName(lib) + " (2)", "unique name " + r2);
                });
                test("browser api: rename and remove a root (remove never deletes files); the project root cannot be changed", () =>
                {
                    Is(Post("/api/browser/roots", new { op = "rename", id = libId, name = "SA-Library" }).GetProperty("ok").GetBoolean(), "rename");
                    Is(!Post("/api/browser/roots", new { op = "rename", id = libId, name = "" }).GetProperty("ok").GetBoolean(), "empty name");
                    Is(!Post("/api/browser/roots", new { op = "rename", id = libId, name = new string('x', 61) }).GetProperty("ok").GetBoolean(), "long name");
                    Is(!Post("/api/browser/roots", new { op = "remove", id = "project" }).GetProperty("ok").GetBoolean(), "project root");
                    var roots = Get("/api/browser/roots").GetProperty("roots");
                    Is(roots.EnumerateArray().Any(x => x.GetProperty("name").GetString() == "SA-Library" && x.GetProperty("exists").GetBoolean()), "renamed " + roots);
                    var sharedId = roots.EnumerateArray().First(x => x.GetProperty("id").GetString() != libId).GetProperty("id").GetString();
                    Is(Post("/api/browser/roots", new { op = "remove", id = sharedId }).GetProperty("ok").GetBoolean(), "remove");
                    Is(Directory.Exists(shared) && Get("/api/browser/roots").GetProperty("roots").GetArrayLength() == 1, "folder kept, root gone");
                    Is(!Post("/api/browser/roots", new { op = "remove", id = sharedId }).GetProperty("ok").GetBoolean(), "remove again");
                });
                test("browser api: list / search / thumb by root id and relative path; bad paths and unknown roots refused", () =>
                {
                    var l = Get($"/api/browser/list?root={libId}&dir=");
                    Is(l.GetProperty("ok").GetBoolean() && l.GetProperty("folders")[0].GetProperty("count").GetInt32() == 2, "list " + l);
                    Is(l.GetProperty("files").EnumerateArray().Any(f => f.GetProperty("name").GetString() == "Fence.cs" && f.GetProperty("hasPng").GetBoolean()), "files");
                    Is(Get($"/api/browser/list?root={libId}&dir=Walls").GetProperty("files")[0].GetProperty("file").GetString() == @"Walls\Wall.cs", "sub-folder");
                    foreach (var bad in new[] { "..", Q(@"C:\"), Q(@"\\server\share"), ".git", Q("Walls:x") })
                        Is(!Get($"/api/browser/list?root={libId}&dir={bad}").GetProperty("ok").GetBoolean(), "dir " + bad);
                    Is(!Get("/api/browser/list?root=r12345678&dir=").GetProperty("ok").GetBoolean(), "unknown root");
                    Is(!Get("/api/browser/list?root=project&dir=").GetProperty("ok").GetBoolean(), "no project in this tab");
                    var t = h.Send(HttpMethod.Get, $"/api/browser/thumb?root={libId}&file=Fence.cs");
                    Is((int)t.StatusCode == 200 && t.Content.Headers.ContentType?.MediaType == "image/png", "thumb " + t.StatusCode);
                    Is(t.Headers.TryGetValues("X-Content-Type-Options", out var v) && v.Contains("nosniff"), "nosniff");
                    foreach (var bad in new[] { "Fake.cs", "Missing.cs", "Fence.png", Q(@"..\Fence.cs"), Q(@"C:\Windows\x.cs"), "notes.txt" })
                        Is((int)h.Send(HttpMethod.Get, $"/api/browser/thumb?root={libId}&file={bad}").StatusCode == 404, "thumb " + bad);
                    var s = Get("/api/browser/search?q=fen");
                    Is(s.GetProperty("results").GetArrayLength() == 1 && s.GetProperty("results")[0].GetProperty("rootName").GetString() == "SA-Library", "search " + s);
                    Is(!Get("/api/browser/search?q=f").GetProperty("ok").GetBoolean(), "too short");
                    Is(Get($"/api/browser/search?q=wall&root={libId}").GetProperty("results").GetArrayLength() == 1, "one root");
                    Is((int)h.Send(HttpMethod.Get, "/api/browser/roots", token: false).StatusCode == 403, "token needed");
                });
                test("browser api: a tab with a project gets the project root first (its folders incl. lib\\); a scratch tab has none", () =>
                {
                    var parent = Temp("proj");
                    try
                    {
                        var n = Post("/api/project/new", new { parent, name = "P1", tab = "t1" });
                        var handle = n.GetProperty("handle").GetString()!;
                        Write(Path.Combine(parent, "P1", "lib", "Fence.cs"));
                        var r = J(h.Send(HttpMethod.Get, "/api/browser/roots", tweak: q => q.Headers.Add(ProjectHttp.Header, handle)));
                        var first = r.GetProperty("roots")[0];
                        Is(first.GetProperty("id").GetString() == "project" && first.GetProperty("kind").GetString() == "project" && first.GetProperty("name").GetString() == "P1", "project root " + r);
                        var l = J(h.Send(HttpMethod.Get, "/api/browser/list?root=project&dir=", tweak: q => q.Headers.Add(ProjectHttp.Header, handle)));
                        Is(l.GetProperty("folders").EnumerateArray().Any(f => f.GetProperty("name").GetString() == "lib" && f.GetProperty("count").GetInt32() == 1), "lib " + l);
                        var sc = Post("/api/project/scratch", new { tab = "t2" }).GetProperty("handle").GetString()!;
                        var r2 = J(h.Send(HttpMethod.Get, "/api/browser/roots", tweak: q => q.Headers.Add(ProjectHttp.Header, sc)));
                        Is(!r2.GetProperty("roots").EnumerateArray().Any(x => x.GetProperty("id").GetString() == "project"), "scratch");
                        Is((int)h.Send(HttpMethod.Get, "/api/browser/roots", tweak: q => q.Headers.Add(ProjectHttp.Header, "lost")).StatusCode == 409, "lost handle");
                    }
                    finally { Del(parent); }
                });
                test("browser api: a root that disappears shows exists = false and its list is an error row, the others still work", () =>
                {
                    var gone = Temp("gone");
                    var id = Post("/api/browser/roots", new { op = "add", path = gone }).GetProperty("root").GetProperty("id").GetString();
                    Directory.Delete(gone);
                    var r = Get("/api/browser/roots").GetProperty("roots").EnumerateArray().First(x => x.GetProperty("id").GetString() == id);
                    Is(!r.GetProperty("exists").GetBoolean() && r.GetProperty("error").GetString()!.Length > 0, "exists " + r);
                    Is(!Get($"/api/browser/list?root={id}&dir=").GetProperty("ok").GetBoolean(), "list");
                    Is(Get($"/api/browser/list?root={libId}&dir=").GetProperty("ok").GetBoolean(), "other root");
                });
                test("browser api: /api/info and the edition meta say browser = true (desktop)", () =>
                {
                    Is(h.Info().GetProperty("features").GetProperty("browser").GetBoolean(), "info");
                    Is(h.Index().Contains("&quot;browser&quot;:true"), "meta");
                });
            }
            finally { Del(lib); Del(shared); }
        }

        test("browser api: web edition has the Browser too (on in both editions)", () =>
        {
            using var w = EditionTests.Host.Start(new[] { "--Edition=web" });
            Is(w.Get("/api/browser/roots") == 200 && w.Info().GetProperty("features").GetProperty("browser").GetBoolean(), "web");
        });
        test("browser api: feature off → every /api/browser route is 404, the rest answers", () =>
        {
            using var o = EditionTests.Host.Start(Array.Empty<string>(), x => x.Features = new SaFeatures(true, true, true, false));
            foreach (var p in new[] { "/api/browser/roots", "/api/browser/list?root=x&dir=", "/api/browser/thumb?root=x&file=a.cs", "/api/browser/search?q=ab" })
                Is(o.Get(p) == 404, "GET " + p);
            Is(o.Post("/api/browser/roots", """{"op":"add","path":"C:\\x"}""") == 404, "POST roots");
            Is(!o.Info().GetProperty("features").GetProperty("browser").GetBoolean(), "info");
            Is(o.Get("/api/settings") == 200 && o.Get("/api/build/settings") == 200, "others");
        });
    }
}

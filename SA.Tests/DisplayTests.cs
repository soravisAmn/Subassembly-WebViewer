// Round 10 M1: web display data on the server. The sa-spec "display" key rides along unchanged (generate, FindBlock, save,
// rename), never changes the generated C# body or the Build manifest; style file endpoints and the project file key
// "styleFile" (missing file, Pack). Runs in a temp folder with copies of SA.Tests/fixtures (never the user's projects).
using System.Text.Json;
using System.Text.Json.Nodes;
using SA.Build;
using SA.Drawing;
using SA.Projects;

static class DisplayTests
{
    static readonly string TempRoot = Path.Combine(Path.GetTempPath(), "sa-display-tests");

    public static void Run(Action<string, Action> test)
    {
        Console.WriteLine("\nWeb display (round 10)");
        string root = FindRoot();
        string fixtures = Path.Combine(root, "SA.Tests", "fixtures");
        try { Directory.Delete(TempRoot, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        Directory.CreateDirectory(TempRoot);

        JsonObject BoxSpec() => JsonNode.Parse(File.ReadAllText(Path.Combine(fixtures, "round8", "box.spec.json")))!.AsObject();
        const string DisplayJson = """{"overrides":{"L1":{"link":{"linetype":"hidden","weight":0.5}},"P2":{"point":{"marker":"triangle"}}},"notes":[{"id":"N1","text":"ระวัง {W}","at":{"point":"P2","dx":0.5,"dy":0.8},"leader":"P2"},{"id":"N2","text":"{W*2} m","at":{"point":"P1","dx":-1,"dy":0},"leader":null}],"dims":[{"id":"D1","kind":"h","a":"P1","b":"P2","offset":-1.2,"label":"auto","decimals":2},{"id":"D2","kind":"aligned","a":"P1","b":"P2","offset":0.5,"label":null,"decimals":3}],"slopes":[{"id":"G1","link":"L1","format":"auto"}]}""";   // M2: dims + slopes; M3: notes with leader / {expression}
        (string Plain, string WithDisplay) Raws(Action<JsonObject>? tweak = null)
        {
            var a = BoxSpec(); tweak?.Invoke(a);
            var b = (JsonObject)a.DeepClone(); b["display"] = JsonNode.Parse(DisplayJson);
            return (a.ToJsonString(), b.ToJsonString());
        }
        string Gen(string raw, string name = "Box8.cs") => CodeGenerator.GenerateFile(DrawingSpec.Parse(raw), raw, name);
        // the file without its sa-spec line(s): what Civil 3D compiles
        string Body(string src) => string.Join("\n", src.Replace("\r\n", "\n").Split('\n').Where(l => !l.TrimStart().StartsWith("// sa-spec")));
        JsonObject J(object o) => JsonNode.Parse(JsonSerializer.Serialize(o))!.AsObject();

        test("sa-spec with display: DrawingSpec.Display carries it; generate → FindBlock → spec keeps it; the block still matches its spec", () =>
        {
            var (_, raw) = Raws();
            var spec = DrawingSpec.Parse(raw);
            True(spec.Display is { ValueKind: JsonValueKind.Object }, "DrawingSpec.Display");
            var block = CodeGenerator.FindBlock(Gen(raw))!;
            var back = JsonNode.Parse(block.SpecJson!)!;
            True(JsonNode.DeepEquals(JsonNode.Parse(DisplayJson), back["display"]), "display unchanged: " + back["display"]?.ToJsonString());
            True(CodeGenerator.BlockMatchesSpec(block), "not seen as hand-edited");
        });

        test("save over an existing file and the rename path keep display (only the SA-DRAWING block changes)", () =>
        {
            var (plain, raw) = Raws();
            var src = Gen(plain);
            // normal save: replace the block with the new spec
            var b1 = CodeGenerator.FindBlock(src)!;
            var saved = CodeGenerator.ReplaceBlock(src, b1, CodeGenerator.GenerateBlock(DrawingSpec.Parse(raw), raw, b1.Indent));
            True(JsonNode.DeepEquals(JsonNode.Parse(DisplayJson), JsonNode.Parse(CodeGenerator.FindBlock(saved)!.SpecJson!)!["display"]), "save");
            // rename (Build dialog): class renamed, display kept
            var renamedSpec = JsonNode.Parse(raw)!.AsObject(); renamedSpec["className"] = "Box9";
            var raw2 = renamedSpec.ToJsonString();
            var old = DrawingSpec.Parse(CodeGenerator.FindBlock(saved)!.SpecJson!);
            var renamed = CodeGenerator.RenameClass(saved, "TestSubassembly", old.ClassName, "TestSubassembly", "Box9");
            var b2 = CodeGenerator.FindBlock(renamed)!;
            var text = CodeGenerator.ReplaceBlock(renamed, b2, CodeGenerator.GenerateBlock(DrawingSpec.Parse(raw2), raw2, b2.Indent));
            var b3 = CodeGenerator.FindBlock(text)!;
            True(JsonNode.DeepEquals(JsonNode.Parse(DisplayJson), JsonNode.Parse(b3.SpecJson!)!["display"]), "rename");
            Eq(0, CodeGenerator.MissingCalls(text, DrawingSpec.Parse(raw2)).Count, "rename complete");
        });

        test("generated C# body is byte-identical with and without display (overrides, notes, dims, slopes)", () =>
        {
            var (plain, raw) = Raws();
            var a = Gen(plain); var b = Gen(raw);
            True(a != b, "the sa-spec line differs");
            Eq(Body(a), Body(b), "body");
        });

        // round 18: floating text, free leader tip, prefix / suffix / arrow / size / textAt, new slope formats, an unknown future key
        const string Display18 = """{"dims":[{"id":"D1","kind":"aligned","a":"P1","b":"P2","offset":0.4,"label":null,"prefix":"W = ","suffix":" m","arrow":"tick","size":14,"textAt":0.25}],"slopes":[{"id":"G1","link":"L1","format":"degrees","decimals":2,"size":12,"at":0.3},{"id":"G2","link":"L1","format":"ratioHV"}],"notes":[{"id":"N1","text":"free\nline 2","at":{"x":1.5,"y":-2},"leader":{"x":0.2,"y":0.1},"size":16,"arrow":"dot"},{"id":"N2","text":"tip on P2","at":{"x":3,"y":1},"leader":"P2"}],"seq":{"D":1,"G":2,"N":2},"futureKey":{"any":[1,2]}}""";
        test("round 18 display (floating text, free leader, prefix / suffix, new slope formats, unknown key): body byte-identical, sa-spec keeps every field", () =>
        {
            var (plain, _) = Raws();
            var b = JsonNode.Parse(plain)!.AsObject(); b["display"] = JsonNode.Parse(Display18);
            string raw = b.ToJsonString();
            var g1 = Gen(plain); var g2 = Gen(raw);
            True(g1 != g2, "the sa-spec line differs");
            Eq(Body(g1), Body(g2), "body");
            var back = JsonNode.Parse(CodeGenerator.FindBlock(g2)!.SpecJson!)!;
            True(JsonNode.DeepEquals(JsonNode.Parse(Display18), back["display"]), "display unchanged: " + back["display"]?.ToJsonString());
        });

        // round 18b: angles, radius labels, levels (box.spec.json has no arc link: the C# side never checks the link type, only the web does)
        const string Display18b = """{"angles":[{"id":"A1","a":"P1","v":"P2","b":"P3","r":40,"decimals":2,"size":12}],"radii":[{"id":"R1","link":"L1","prefix":"","decimals":3,"at":0.25}],"levels":[{"id":"E1","point":"P2","dx":0.5,"dy":0.4,"prefix":"EL ","decimals":3,"size":14},{"id":"E2","point":"P1","dx":0,"dy":0}],"seq":{"A":1,"R":1,"E":2}}""";
        test("round 18b display (angles, radius labels, levels): body byte-identical, sa-spec keeps every field", () =>
        {
            var (plain, _) = Raws();
            var b = JsonNode.Parse(plain)!.AsObject(); b["display"] = JsonNode.Parse(Display18b);
            string raw = b.ToJsonString();
            var g1 = Gen(plain); var g2 = Gen(raw);
            True(g1 != g2, "the sa-spec line differs");
            Eq(Body(g1), Body(g2), "body");
            var back = JsonNode.Parse(CodeGenerator.FindBlock(g2)!.SpecJson!)!;
            True(JsonNode.DeepEquals(JsonNode.Parse(Display18b), back["display"]), "display unchanged: " + back["display"]?.ToJsonString());
        });

        test("Build manifest: a display-only change is no parameter change; a default change is", () =>
        {
            BuildManifest Manifest(string raw)
            {
                var src = Gen(raw);
                var compiled = new SubassemblyCompiler().Compile(src, "Box8.cs");
                True(compiled.Success, string.Join(" | ", compiled.Diagnostics.Select(d => d.Message)));
                var o = new SubassemblyRunner().Run(compiled.Classes[0], null, new WorldInput());
                return new BuildManifest { Classes = { new ManifestClass { FullName = compiled.Classes[0].FullName!, File = "Box8.cs",
                    Params = o.Params.Select(p => new ManifestParam { Name = p.Name, Kind = p.Kind, Default = BuildManifest.FormatDefault(p.Default) }).ToList() } } };
            }
            var (plain, raw) = Raws();
            Eq(0, ManifestDiff.Diff(Manifest(plain), Manifest(raw)).Count, "display only");
            var (_, changed) = Raws(s => s["params"]!.AsArray()[1]!["default"] = 3);
            True(ManifestDiff.Diff(Manifest(plain), Manifest(changed)).Count > 0, "a real change is still seen");
        });

        // ---------- style file + project file ----------
        string Proj(string name, string? styleFile)
        {
            var dir = Path.Combine(TempRoot, name, "proj");
            Directory.CreateDirectory(dir);
            var c = new JsonObject { ["version"] = 3, ["assemblies"] = new JsonArray(new JsonObject { ["id"] = "a1", ["items"] = new JsonArray() }), ["scenarios"] = new JsonArray() };
            if (styleFile != null) c["styleFile"] = styleFile;
            File.WriteAllText(Path.Combine(dir, "P.assembly.json"), ProjectFile.Serialize(c));
            return dir;
        }
        var demoStyle = File.ReadAllText(Path.Combine(fixtures, "round10", "demo.style.json"));

        test("style endpoints: read / save only *.style.json in the project (outside only when referenced); bad JSON, read-only tab, no project refused", () =>
        {
            var dir = Proj("ep", null);
            var machine = Path.Combine(TempRoot, "ep", "machine");
            var reg = new ProjectRegistry(dir, Path.Combine(machine, "scratch"));
            var o = J(ProjectHttp.Open(reg, machine, new OpenReq(Path.Combine(dir, "P.assembly.json"), "t1")));
            var ctx = reg.Get((string)o["handle"]!)!;
            var miss = J(ProjectHttp.StyleRead(ctx, "P.style.json"));
            True(!(bool)miss["ok"]! && (bool)miss["notFound"]!, "not there yet: notFound");
            var s = J(ProjectHttp.StyleSave(ctx, new StyleSaveReq("P.style.json", demoStyle.Replace("\r\n", "\n"))));
            True((bool)s["ok"]!, s.ToJsonString());
            True(File.ReadAllText(Path.Combine(dir, "P.style.json")).Contains("\r\n"), "written with CRLF");
            var rd = J(ProjectHttp.StyleRead(ctx, "P.style.json"));
            True((bool)rd["ok"]! && ((string)rd["text"]!).Contains("GRAVEL"), "read back");
            True((bool)J(ProjectHttp.StyleSave(ctx, new StyleSaveReq(@"lib\sub.style.json", "{}")))["ok"]!, "subfolder");
            foreach (var bad in new[] { "P.json", "P.cs", @"C:\x.style.json", @"..\outside.style.json", ".style.json", "" })
            {
                True(!(bool)J(ProjectHttp.StyleSave(ctx, new StyleSaveReq(bad, "{}")))["ok"]!, "save must refuse " + bad);
                True(!(bool)J(ProjectHttp.StyleRead(ctx, bad))["ok"]!, "read must refuse " + bad);
            }
            True(!(bool)J(ProjectHttp.StyleSave(ctx, new StyleSaveReq("P.style.json", "{bad")))["ok"]!, "not JSON");
            True(!(bool)J(ProjectHttp.StyleSave(ctx, new StyleSaveReq("P.style.json", "[1]")))["ok"]!, "not an object");
            // outside the folder: only after the project references it (Open style file… = relink)
            var shared = Path.Combine(TempRoot, "ep", "shared"); Directory.CreateDirectory(shared);
            File.WriteAllText(Path.Combine(shared, "std.style.json"), demoStyle);
            True(!(bool)J(ProjectHttp.StyleRead(ctx, @"..\shared\std.style.json"))["ok"]!, "not referenced yet");
            var rl = J(ProjectHttp.Relink(ctx, new RelinkReq(Path.Combine(shared, "std.style.json"), null)));
            Eq(@"..\shared\std.style.json", (string?)rl["file"], "relink gives a relative path");
            True((bool)J(ProjectHttp.StyleRead(ctx, @"..\shared\std.style.json"))["ok"]!, "referenced: readable");
            True((bool)J(ProjectHttp.StyleSave(ctx, new StyleSaveReq(@"..\shared\std.style.json", demoStyle)))["ok"]!, "referenced: writable");
            // second tab on the same project = read-only
            var o2 = J(ProjectHttp.Open(reg, machine, new OpenReq(Path.Combine(dir, "P.assembly.json"), "t2")));
            var ro = reg.Get((string)o2["handle"]!)!;
            True(ro.ReadOnly, "second tab read-only");
            True((bool)J(ProjectHttp.StyleRead(ro, "P.style.json"))["ok"]!, "read-only tab can read");
            True(!(bool)J(ProjectHttp.StyleSave(ro, new StyleSaveReq("P.style.json", "{}")))["ok"]!, "read-only tab cannot save");
            // no project file (scratch)
            var scratch = reg.Open(null, "t3");
            True(!(bool)J(ProjectHttp.StyleSave(scratch, new StyleSaveReq("x.style.json", "{}")))["ok"]!, "scratch: Save project first");
        });

        test("project file: styleFile relative only; a missing style file is listed (kind style) and never blocks opening; Save as rebases it", () =>
        {
            var dir = Proj("pf", "gone.style.json");
            var r = ProjectFile.Open(File.ReadAllText(Path.Combine(dir, "P.assembly.json")), dir);
            var m = r.Missing.Single();
            Eq("style", m.Kind, "kind"); Eq("", m.ItemId, "no item"); Eq("gone.style.json", m.File, "file");
            Eq("gone.style.json", ProjectFile.Str(r.Content["styleFile"]), "key kept");
            var ok = JsonNode.Parse("""{"version":3,"assemblies":[],"styleFile":"lib\\a.style.json"}""")!.AsObject();
            Eq(null, ProjectFile.Validate(ok), "relative ok");
            foreach (var bad in new[] { @"C:\\a.style.json", "a.json", "" })
                True(ProjectFile.Validate(JsonNode.Parse($$"""{"version":3,"assemblies":[],"styleFile":"{{bad}}"}""")!.AsObject()) != null, "must refuse " + bad);
            var c = JsonNode.Parse("""{"version":3,"assemblies":[],"styleFile":"P.style.json"}""")!.AsObject();
            Eq(0, ProjectFile.Rebase(c, dir, Path.Combine(TempRoot, "pf", "copy")).Count, "rebase");
            Eq(@"..\proj\P.style.json", ProjectFile.Str(c["styleFile"]), "Save as: path from the new folder");
            True(ProjectFile.Referenced(c, Path.Combine(TempRoot, "pf", "copy")).Contains(Path.Combine(dir, "P.style.json")), "referenced");
        });

        test("Pack: an outside style file is copied to ext\\ and the path rewritten in the zip only; the default {project}.style.json goes in too", () =>
        {
            var dir = Proj("pack", @"..\shared\std.style.json");
            var shared = Path.Combine(TempRoot, "pack", "shared"); Directory.CreateDirectory(shared);
            File.WriteAllText(Path.Combine(shared, "std.style.json"), demoStyle);
            var pf = Path.Combine(dir, "P.assembly.json");
            var text = File.ReadAllText(pf);
            var c = JsonNode.Parse(text)!.AsObject();
            var reg = new ProjectRegistry(dir, Path.Combine(TempRoot, "pack", "scratch"));
            var ctx = reg.Open(pf, "t1", ProjectFile.Referenced(c, dir));
            var now = new DateTime(2026, 11, 17);
            var dry = ProjectPack.Pack(ctx, new PackReq(c, null, false, true), now);
            True(dry.Ok, dry.Message ?? "");
            Eq("P.assembly.json,ext/std.style.json", string.Join(",", dry.Entries), "entries");
            Eq(@"..\shared\std.style.json>ext\std.style.json", string.Join(",", dry.Outside.Select(o => o.File + ">" + o.PackedAs)), "outside");
            var outZip = Path.Combine(TempRoot, "pack", "P.zip");
            True(ProjectPack.Pack(ctx, new PackReq(c, outZip), now).Ok, "pack");
            using (var z = System.IO.Compression.ZipFile.OpenRead(outZip))
            {
                using var sr = new StreamReader(z.GetEntry("P/P.assembly.json")!.Open());
                Eq(@"ext\std.style.json", ProjectFile.Str(JsonNode.Parse(sr.ReadToEnd())!["styleFile"]), "path in the zip");
                True(z.GetEntry("P/ext/std.style.json") != null, "file in the zip");
            }
            Eq(text, File.ReadAllText(pf), "project file not touched");
            Eq(@"..\shared\std.style.json", ProjectFile.Str(c["styleFile"]), "content not touched");
            // missing style file: reported, not blocking
            var c2 = JsonNode.Parse("""{"version":3,"assemblies":[],"styleFile":"gone.style.json"}""")!.AsObject();
            var d2 = ProjectPack.Pack(ctx, new PackReq(c2, null, false, true), now);
            True(d2.Ok && d2.Missing.Contains("gone.style.json"), "missing listed");
            // no key: the default name beside the project file
            File.WriteAllText(Path.Combine(dir, "P.style.json"), demoStyle);
            var c3 = JsonNode.Parse("""{"version":3,"assemblies":[]}""")!.AsObject();
            True(ProjectPack.Pack(ctx, new PackReq(c3, null, false, true), now).Entries.Contains("P.style.json"), "default style file");
            // two outside files with the same name: the suffix goes before ".style.json" so the copy is still a style file
            Eq("ext/std-2.style.json", ProjectPack.ExtName("std.style.json", 2), "style suffix");
            Eq("ext/o-3.cs", ProjectPack.ExtName("o.cs", 3), ".cs suffix");
        });

        // ---------- round 10 M3: cross-item annotations in the project file ----------
        test("project file \"display\" (cross-item dimensions) survives open -> save -> Save as -> Pack unchanged; version stays 3", () =>
        {
            const string ProjDisplay = """{"dims":[{"id":"D1","kind":"h","a":{"item":"i1","point":"P1"},"b":{"item":"i2","point":"P3"},"offset":1.5,"label":"auto","decimals":2}],"seq":{"D":1}}""";
            var dir = Proj("pd", null);
            var pf = Path.Combine(dir, "P.assembly.json");
            var c0 = JsonNode.Parse(File.ReadAllText(pf))!.AsObject();
            c0["display"] = JsonNode.Parse(ProjDisplay);
            File.WriteAllText(pf, ProjectFile.Serialize(c0));
            string Disp(JsonNode? root) => root!["display"]!.ToJsonString();
            var want = JsonNode.Parse(ProjDisplay)!.ToJsonString();

            var machine = Path.Combine(TempRoot, "pd", "machine");
            var reg = new ProjectRegistry(dir, Path.Combine(machine, "scratch"));
            var o = J(ProjectHttp.Open(reg, machine, new OpenReq(pf, "t1")));
            True((bool)o["ok"]!, o.ToJsonString());
            var content = o["content"]!.AsObject();
            Eq(want, Disp(content), "open");
            Eq(3, (int)content["version"]!, "version");
            var ctx = reg.Get((string)o["handle"]!)!;

            True((bool)J(ProjectHttp.Save(reg, machine, ctx, new SaveProjectReq((JsonObject)content.DeepClone(), null)))["ok"]!, "save");
            Eq(want, Disp(JsonNode.Parse(File.ReadAllText(pf))), "saved file");

            var asDir = Path.Combine(TempRoot, "pd", "copy");
            Directory.CreateDirectory(asDir);
            var asPath = Path.Combine(asDir, "Q.assembly.json");
            var sa = J(ProjectHttp.Save(reg, machine, ctx, new SaveProjectReq((JsonObject)content.DeepClone(), asPath)));
            True((bool)sa["ok"]!, sa.ToJsonString());
            Eq(want, Disp(JsonNode.Parse(File.ReadAllText(asPath))), "Save as");
            Eq(3, (int)JsonNode.Parse(File.ReadAllText(asPath))!["version"]!, "Save as version");

            var outZip = Path.Combine(TempRoot, "pd", "Q.zip");
            var pack = ProjectPack.Pack(ctx, new PackReq((JsonObject)content.DeepClone(), outZip), new DateTime(2026, 11, 17));
            True(pack.Ok, pack.Message ?? "");
            using var z = System.IO.Compression.ZipFile.OpenRead(outZip);
            var entry = z.Entries.First(e => e.FullName.EndsWith(".assembly.json"));
            using var sr = new StreamReader(entry.Open());
            Eq(want, Disp(JsonNode.Parse(sr.ReadToEnd())), "Pack");
        });
    }

    static void True(bool c, string msg) { if (!c) throw new Exception(msg); }
    static void Eq<T>(T e, T a, string what) { if (!Equals(e, a)) throw new Exception($"{what}: expected {e}, got {a}"); }
    static string FindRoot()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "CLAUDE.md"))) d = d.Parent;
        return d?.FullName ?? throw new Exception("repo folder not found");
    }
}

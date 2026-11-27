// Round 16 M1: image underlays, server side (SA.Engine/Projects/Underlay.cs, SA.Server/Projects/UnderlayApi.cs, ProjectFile, ProjectPack).
// Temp folders only; never the user's projects or settings.

using System.IO.Compression;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Nodes;
using SA.Hosting;
using SA.Projects;

static class UnderlayTests
{
    static readonly byte[] Png1 = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");
    static readonly byte[] Jpg = { 0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10, (byte)'J', (byte)'F', (byte)'I', (byte)'F', 0, 1, 0xFF, 0xD9 };

    static string Temp(string tag)
    {
        var d = Path.Combine(Path.GetTempPath(), "sa-underlay-test-" + tag + "-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(d);
        return d;
    }
    static void Del(string d) { try { Directory.Delete(d, true); } catch { } }

    static JsonObject Content(params object[] underlays)
    {
        var c = new JsonObject
        {
            ["version"] = 3,
            ["assemblies"] = new JsonArray(new JsonObject { ["id"] = "a1", ["name"] = "A", ["baseline"] = new JsonObject { ["x"] = 0, ["y"] = 0 }, ["items"] = new JsonArray() }),
            ["scenarios"] = new JsonArray(),
        };
        if (underlays.Length > 0) c["underlays"] = JsonSerializer.SerializeToNode(underlays);
        return c;
    }
    static object U(string id, string path) => new { id, name = Path.GetFileName(path), path, m = new[] { 0.01, 0, 0, -0.01, 0, 0 }, opacity = 55, future = new { keep = 1 } };

    public static void Run(Action<string, Action> test)
    {
        void Is(bool c, string m) { if (!c) throw new Exception(m); }

        // ---------- project file ----------
        test("underlay: project file with underlays round-trips and passes the validator; unknown fields kept", () =>
        {
            var c = Content(U("U1", @"underlay\a.png"), U("U2", @"..\photos\b.jpg"));
            Is(ProjectFile.Validate(c) == null, "valid " + ProjectFile.Validate(c));
            var r = ProjectFile.Open(ProjectFile.Serialize(c), @"D:\p");
            var a = (JsonArray)r.Content["underlays"]!;
            Is(a.Count == 2 && (string)a[1]!["path"]! == @"..\photos\b.jpg" && (int)a[0]!["future"]!["keep"]! == 1, "kept");
            Is(!r.Changed, "nothing to migrate");
            Is(!r.Missing.Any(), "a missing image is not a missing file");
            var none = ProjectFile.Open(ProjectFile.Serialize(Content()), @"D:\p");
            Is(!none.Content.ContainsKey("underlays"), "old project: no key added");
        });
        test("underlay: absolute path / wrong extension / duplicate id refused; '..' accepted; ids made unique on open", () =>
        {
            Is(ProjectFile.Validate(Content(U("U1", @"C:\x\a.png"))) is { } e1 && e1.Contains("relative"), "absolute");
            Is(ProjectFile.Validate(Content(U("U1", @"a.gif"))) != null, "gif");
            Is(ProjectFile.Validate(Content(U("U1", "a.png"), U("U1", "b.png"))) != null, "duplicate id");
            Is(ProjectFile.Validate(Content(U("U1", @"..\..\shared\a.webp"))) == null, "..");
            var r = ProjectFile.Open(ProjectFile.Serialize(Content(U("U1", "a.png"), U("U1", "b.png"), new { path = "c.bmp" })), @"D:\p");
            var ids = ((JsonArray)r.Content["underlays"]!).Select(x => (string)x!["id"]!).ToList();
            Is(ids.Distinct().Count() == 3 && r.Changed, "ids " + string.Join(",", ids));
        });
        test("underlay: Save as rebases image paths; Referenced includes them", () =>
        {
            var c = Content(U("U1", @"underlay\a.png"));
            var bad = ProjectFile.Rebase(c, @"D:\work\p1", @"D:\work\p2");
            Is(bad.Count == 0 && (string)c["underlays"]![0]!["path"]! == @"..\p1\underlay\a.png", "rebased " + c["underlays"]![0]!["path"]);
            var other = Content(U("U1", @"a.png"));
            Is(ProjectFile.Rebase(other, @"D:\work\p1", @"E:\p2").Count == 1 && (string)other["underlays"]![0]!["path"]! == "a.png", "other drive refused, unchanged");
            Is(ProjectFile.Referenced(c, @"D:\work\p2").Contains(@"D:\work\p1\underlay\a.png"), "referenced");
        });

        // ---------- files ----------
        test("underlay: attach inside / outside the folder (relative path), other drive copied into underlay\\, checks", () =>
        {
            var root = Temp("att");
            try
            {
                var proj = Path.Combine(root, "proj"); var photos = Path.Combine(root, "photos");
                Directory.CreateDirectory(proj); Directory.CreateDirectory(photos);
                File.WriteAllBytes(Path.Combine(proj, "in.png"), Png1);
                File.WriteAllBytes(Path.Combine(photos, "out.jpg"), Jpg);
                File.WriteAllText(Path.Combine(photos, "fake.png"), "not a picture");
                File.WriteAllBytes(Path.Combine(photos, "x.gif"), Png1);
                var a = Underlay.Attach(proj, Path.Combine(proj, "in.png"), DateTime.Now);
                Is(a.Ok && a.Rel == "in.png" && !a.Copied, "inside " + a.Message);
                var b = Underlay.Attach(proj, Path.Combine(photos, "out.jpg"), DateTime.Now);
                Is(b.Ok && b.Rel == @"..\photos\out.jpg" && !b.Copied, "outside " + b.Rel);
                Is(!Underlay.Attach(proj, Path.Combine(photos, "fake.png"), DateTime.Now).Ok, "fake png refused");
                Is(!Underlay.Attach(proj, Path.Combine(photos, "x.gif"), DateTime.Now).Ok, "gif refused");
                Is(!Underlay.Attach(proj, "photos\\out.jpg", DateTime.Now).Ok, "relative path refused");
                Is(!Underlay.Attach(proj, Path.Combine(photos, "none.png"), DateTime.Now).Ok, "missing refused");
                using (var fs = new FileStream(Path.Combine(photos, "big.png"), FileMode.Create)) { fs.Write(Png1); fs.SetLength(Underlay.MaxBytes + 1); }
                Is(Underlay.Attach(proj, Path.Combine(photos, "big.png"), DateTime.Now) is { Ok: false } big && big.Message!.Contains("50 MB"), "> 50 MB refused");
                // another drive: Path.GetRelativePath gives a rooted path; the test uses the drive of the temp folder vs a fake one
                var otherDriveProj = Path.GetPathRoot(proj)!.StartsWith("C", StringComparison.OrdinalIgnoreCase) ? null : proj;
                var srcOther = Path.Combine(Path.GetTempPath(), "sa-underlay-other-" + Guid.NewGuid().ToString("N")[..6] + ".png");
                File.WriteAllBytes(srcOther, Png1);
                try
                {
                    // the project on the D: drive (this repo's drive) vs the image in %TEMP% (C:) when they differ
                    var dproj = Path.Combine(Path.GetDirectoryName(typeof(UnderlayTests).Assembly.Location)!, "underlay-test-" + Guid.NewGuid().ToString("N")[..6]);
                    Directory.CreateDirectory(dproj);
                    try
                    {
                        if (!string.Equals(Path.GetPathRoot(dproj), Path.GetPathRoot(srcOther), StringComparison.OrdinalIgnoreCase))
                        {
                            var c1 = Underlay.Attach(dproj, srcOther, DateTime.Now);
                            var c2 = Underlay.Attach(dproj, srcOther, DateTime.Now);
                            Is(c1.Ok && c1.Copied && c1.Rel == @"underlay\" + Path.GetFileName(srcOther), "copied " + c1.Rel);
                            Is(c2.Ok && c2.Rel != c1.Rel && File.Exists(Path.Combine(dproj, c2.Rel!)), "second copy never overwrites " + c2.Rel);
                        }
                        else Console.WriteLine("      (skipped the other-drive copy: temp folder and test folder on the same drive)");
                    }
                    finally { Del(dproj); }
                }
                finally { File.Delete(srcOther); }
                _ = otherDriveProj;
            }
            finally { Del(root); }
        });
        test("underlay: paste writes a unique PNG, never overwrites, refuses a non-image body", () =>
        {
            var proj = Temp("paste");
            try
            {
                var now = new DateTime(2026, 11, 28, 10, 20, 30);
                var a = Underlay.Paste(proj, Png1, "image/png", now);
                var b = Underlay.Paste(proj, Png1, "image/png", now);
                Is(a.Ok && a.Rel == @"underlay\pasted-20261128-102030.png", "first " + a.Rel);
                Is(b.Ok && b.Rel == @"underlay\pasted-20261128-102030-2.png", "second " + b.Rel);
                Is(Underlay.Paste(proj, Jpg, "image/jpeg", now) is { Ok: true } j && j.Rel!.EndsWith(".jpg"), "jpeg");
                Is(!Underlay.Paste(proj, System.Text.Encoding.UTF8.GetBytes("hello"), "image/png", now).Ok, "text refused");
                Is(!Underlay.Paste(proj, Png1, "text/plain", now).Ok, "content type refused");
                Is(!Underlay.Paste(proj, Jpg, "image/png", now).Ok, "jpeg bytes as png refused");
            }
            finally { Del(proj); }
        });

        // ---------- HTTP ----------
        using (var h = EditionTests.Host.Start(Array.Empty<string>()))
        {
            var root = Temp("http");
            JsonElement J(HttpResponseMessage r) => JsonDocument.Parse(r.Content.ReadAsStringAsync().Result).RootElement;
            HttpResponseMessage As(string handle, HttpMethod m, string p, string? body = null) => h.Send(m, p, body, tweak: q => q.Headers.Add(ProjectHttp.Header, handle));
            try
            {
                var photos = Path.Combine(root, "photos"); Directory.CreateDirectory(photos);
                File.WriteAllBytes(Path.Combine(photos, "sketch.png"), Png1);
                File.WriteAllBytes(Path.Combine(photos, "secret.png"), Png1);
                File.WriteAllText(Path.Combine(photos, "notes.txt"), "x");
                var n = J(h.Send(HttpMethod.Post, "/api/project/new", JsonSerializer.Serialize(new { parent = root, name = "P1", tab = "t1" })));
                var handle = n.GetProperty("handle").GetString()!;
                var projDir = Path.Combine(root, "P1");

                test("underlay api: attach registers an image; image serves only registered ids (no-store, content type)", () =>
                {
                    var a = J(As(handle, HttpMethod.Post, "/api/underlay/attach", JsonSerializer.Serialize(new { path = Path.Combine(photos, "sketch.png"), taken = new[] { "U1" } })));
                    Is(a.GetProperty("ok").GetBoolean(), "attach " + a);
                    Is(a.GetProperty("id").GetString() == "U2" && a.GetProperty("path").GetString() == @"..\photos\sketch.png", "id / path " + a);
                    var img = As(handle, HttpMethod.Get, "/api/underlay/image?id=U2");
                    Is((int)img.StatusCode == 200 && img.Content.Headers.ContentType!.MediaType == "image/png", "served " + img.StatusCode);
                    Is(img.Headers.CacheControl!.NoStore && img.Headers.GetValues("X-Content-Type-Options").First() == "nosniff", "headers");
                    Is(img.Content.ReadAsByteArrayAsync().Result.SequenceEqual(Png1), "bytes");
                    Is((int)As(handle, HttpMethod.Get, "/api/underlay/image?id=U9").StatusCode == 404, "unknown id");
                    Is((int)As(handle, HttpMethod.Get, "/api/underlay/image?id=..%5Cphotos%5Csecret.png").StatusCode == 404, "a path as id");
                    Is((int)As(handle, HttpMethod.Get, "/api/underlay/image?path=..%5Cphotos%5Csecret.png").StatusCode == 404, "no path parameter");
                    var txt = J(As(handle, HttpMethod.Post, "/api/underlay/attach", JsonSerializer.Serialize(new { path = Path.Combine(photos, "notes.txt") })));
                    Is(!txt.GetProperty("ok").GetBoolean(), "txt refused");
                });
                test("underlay api: register takes a path inside the folder (or named by the project), never '..' to another file", () =>
                {
                    Directory.CreateDirectory(Path.Combine(projDir, "underlay"));
                    File.WriteAllBytes(Path.Combine(projDir, "underlay", "x.png"), Png1);
                    Is(J(As(handle, HttpMethod.Post, "/api/underlay/register", """{"id":"U7","path":"underlay\\x.png"}""")).GetProperty("ok").GetBoolean(), "inside");
                    Is((int)As(handle, HttpMethod.Get, "/api/underlay/image?id=U7").StatusCode == 200, "served");
                    Is(!J(As(handle, HttpMethod.Post, "/api/underlay/register", """{"id":"U8","path":"..\\photos\\secret.png"}""")).GetProperty("ok").GetBoolean(), "outside, not referenced");
                    Is((int)As(handle, HttpMethod.Get, "/api/underlay/image?id=U8").StatusCode == 404, "not served");
                    Is(!J(As(handle, HttpMethod.Post, "/api/underlay/register", $$"""{"id":"U9","path":{{JsonSerializer.Serialize(Path.Combine(photos, "secret.png"))}}}""")).GetProperty("ok").GetBoolean(), "absolute");
                });
                test("underlay api: paste writes into underlay\\ and registers; a non-image body is refused", () =>
                {
                    var req = new ByteArrayContent(Png1); req.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                    var r = J(h.Send(HttpMethod.Post, "/api/underlay/paste?taken=U2,U7", tweak: q => { q.Headers.Add(ProjectHttp.Header, handle); q.Content = req; }));
                    Is(r.GetProperty("ok").GetBoolean() && r.GetProperty("path").GetString()!.StartsWith(@"underlay\pasted-"), "pasted " + r);
                    Is(File.Exists(Path.Combine(projDir, r.GetProperty("path").GetString()!)), "file");
                    Is((int)As(handle, HttpMethod.Get, "/api/underlay/image?id=" + r.GetProperty("id").GetString()).StatusCode == 200, "served");
                    var bad = new StringContent("hello"); bad.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                    Is(!J(h.Send(HttpMethod.Post, "/api/underlay/paste", tweak: q => { q.Headers.Add(ProjectHttp.Header, handle); q.Content = bad; })).GetProperty("ok").GetBoolean(), "text refused");
                });
                test("underlay api: scratch project refused (save first); open / save fill the registry from the project file", () =>
                {
                    var sc = J(h.Send(HttpMethod.Post, "/api/project/scratch", """{"tab":"t9"}""")).GetProperty("handle").GetString()!;
                    var r = J(As(sc, HttpMethod.Post, "/api/underlay/attach", JsonSerializer.Serialize(new { path = Path.Combine(photos, "sketch.png") })));
                    Is(!r.GetProperty("ok").GetBoolean() && r.GetProperty("needProject").GetBoolean(), "scratch " + r);
                    var c = Content(U("U2", @"..\photos\sketch.png"));
                    var s = J(As(handle, HttpMethod.Post, "/api/project/save", JsonSerializer.Serialize(new { content = c })));
                    Is(s.GetProperty("ok").GetBoolean(), "saved " + s);
                    var o = J(h.Send(HttpMethod.Post, "/api/project/open", JsonSerializer.Serialize(new { path = Path.Combine(projDir, "P1.assembly.json"), tab = "t1" })));
                    var h2 = o.GetProperty("handle").GetString()!;
                    Is((int)As(h2, HttpMethod.Get, "/api/underlay/image?id=U2").StatusCode == 200, "registered from the file");
                    Is((int)As(h2, HttpMethod.Get, "/api/underlay/image?id=U7").StatusCode == 404, "session entries of the old handle gone");
                    Is(J(As(h2, HttpMethod.Post, "/api/underlay/register", """{"id":"U5","path":"..\\photos\\sketch.png"}""")).GetProperty("ok").GetBoolean(), "a referenced outside file can be registered");
                    handle = h2;
                });
                test("underlay api: /api/fs/list?images=1 lists folders + images only", () =>
                {
                    File.WriteAllText(Path.Combine(photos, "a.cs"), "x");
                    File.WriteAllBytes(Path.Combine(photos, "c.webp"), Png1);
                    var l = J(h.Send(HttpMethod.Get, "/api/fs/list?images=1&path=" + Uri.EscapeDataString(photos)));
                    var names = l.GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("name").GetString()).ToList();
                    Is(names.Contains("sketch.png") && names.Contains("c.webp") && !names.Contains("a.cs") && !names.Contains("notes.txt"), string.Join(",", names));
                    var d = J(h.Send(HttpMethod.Get, "/api/fs/list?path=" + Uri.EscapeDataString(photos)));
                    var dn = d.GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("name").GetString()).ToList();
                    Is(dn.Contains("a.cs") && !dn.Contains("c.webp"), "default list unchanged " + string.Join(",", dn));
                });
                test("underlay: Pack with / without images (an image outside the folder goes to underlay/)", () =>
                {
                    File.WriteAllBytes(Path.Combine(projDir, "underlay", "x.png"), Png1);
                    var c = Content(U("U1", @"underlay\x.png"), U("U2", @"..\photos\sketch.png"));
                    var ctx = new ProjectContext { Handle = "h", ProjectFile = Path.Combine(projDir, "P1.assembly.json"), ProjectDir = projDir };
                    var zip = Path.Combine(root, "p.zip");
                    var r = ProjectPack.Pack(ctx, new PackReq(c, zip));
                    Is(r.Ok && r.Underlays == 2 && r.UnderlayBytes == 2 * Png1.Length && !r.UnderlaysLeftOut, "packed " + r.Message);
                    using (var z = ZipFile.OpenRead(zip))
                    {
                        var names = z.Entries.Select(e => e.FullName).ToList();
                        Is(names.Contains("P1/underlay/x.png") && names.Contains("P1/underlay/sketch.png"), string.Join(",", names));
                        var pj = JsonNode.Parse(new StreamReader(z.GetEntry("P1/P1.assembly.json")!.Open()).ReadToEnd())!;
                        Is((string)pj["underlays"]![1]!["path"]! == @"underlay\sketch.png", "path rewritten in the zip");
                    }
                    Is((string)c["underlays"]![1]!["path"]! == @"..\photos\sketch.png", "open project unchanged");
                    var r2 = ProjectPack.Pack(ctx, new PackReq(c, zip, IncludeUnderlays: false));
                    using (var z = ZipFile.OpenRead(zip))
                        Is(r2.Ok && r2.UnderlaysLeftOut && !z.Entries.Any(e => e.FullName.EndsWith(".png")), "left out");
                    var dry = ProjectPack.Pack(ctx, new PackReq(c, null, DryRun: true));
                    Is(dry.Ok && dry.Underlays == 2 && dry.Entries.Contains("underlay/sketch.png"), "dry run lists them");
                });
                test("underlay: generated .cs is identical with and without underlays (images never reach the code)", () =>
                {
                    var spec = """{"spec":{"version":1,"className":"TraceCheck"}}""";
                    var before = J(As(handle, HttpMethod.Post, "/api/drawing/code", spec)).GetProperty("source").GetString();
                    var c = Content(U("U2", @"..\photos\sketch.png"));
                    Is(J(As(handle, HttpMethod.Post, "/api/project/save", JsonSerializer.Serialize(new { content = c }))).GetProperty("ok").GetBoolean(), "saved");
                    var after = J(As(handle, HttpMethod.Post, "/api/drawing/code", spec)).GetProperty("source").GetString();
                    Is(before != null && before == after && !before.Contains("sketch") && !before.Contains("underlay", StringComparison.OrdinalIgnoreCase), "same code");
                });
            }
            finally { Del(root); }
        }

        test("underlay api: web edition has it too; feature off → every /api/underlay route is 404", () =>
        {
            using (var w = EditionTests.Host.Start(new[] { "--Edition=web" }))
                Is(w.Info().GetProperty("features").GetProperty("underlay").GetBoolean() && w.Index().Contains("&quot;underlay&quot;:true"), "web on");
            using var o = EditionTests.Host.Start(Array.Empty<string>(), x => x.Features = new SaFeatures(true, true, true, true, false));
            Is(o.Get("/api/underlay/image?id=U1") == 404, "GET image");
            foreach (var p in new[] { "/api/underlay/attach", "/api/underlay/paste", "/api/underlay/register" }) Is(o.Post(p) == 404, "POST " + p);
            Is(!o.Info().GetProperty("features").GetProperty("underlay").GetBoolean(), "info");
            Is(o.Get("/api/settings") == 200 && o.Get("/api/browser/roots") == 200, "others");
        });
    }
}

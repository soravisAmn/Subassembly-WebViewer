// Round 11b M3: chat attachment files {chat}.chat-files\ (SA.Engine/Ai/ChatFiles.cs), their endpoints, history pruning,
// Save as and Pack. Temp folders and the synthetic fixtures in SA.Tests/fixtures/chat only; never the user's projects.

using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SA.Ai;
using SA.Projects;

static class ChatFilesTests
{
    public static void Run(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 11b M3: chat attachment files");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }
        var d0 = new DirectoryInfo(AppContext.BaseDirectory);
        while (d0 != null && !File.Exists(Path.Combine(d0.FullName, "SubassemblyViewer.sln"))) d0 = d0.Parent;
        var fx = Path.Combine(d0!.FullName, "SA.Tests", "fixtures", "chat");
        byte[] F(string n) => File.ReadAllBytes(Path.Combine(fx, n));

        var root = Path.Combine(Path.GetTempPath(), "sa-chat-files-" + Guid.NewGuid().ToString("N"));
        var dir = Path.Combine(root, "proj");
        Directory.CreateDirectory(dir);
        var projFile = Path.Combine(dir, "demo" + ProjectFile.Ext);
        File.WriteAllText(projFile, """{ "version": 3, "assemblies": [] }""");
        var chat = Path.Combine(dir, "demo.chat.json");
        var folder = Path.Combine(dir, "demo.chat-files");
        JsonObject Att(string id, string kind = "image") => new() { ["id"] = id, ["name"] = id + ".png", ["kind"] = kind, ["mime"] = "image/png", ["size"] = 10 };
        JsonObject Hist(params (string Id, string Role, string[] Atts)[] ms) => new()
        {
            ["version"] = 1, ["sessionId"] = null,
            ["messages"] = new JsonArray(ms.Select(m =>
            {
                var o = new JsonObject { ["id"] = m.Id, ["role"] = m.Role, ["text"] = "x" };
                if (m.Atts.Length > 0) o["attachments"] = new JsonArray(m.Atts.Select(a => (JsonNode)Att(a)).ToArray());
                return (JsonNode)o;
            }).ToArray()),
        };

        try
        {
            test("type by content: PNG / JPEG / WebP; renamed binary, SVG, GIF are not images", () =>
            {
                Is(ChatFiles.Sniff(F("tiny.png")) == "png" && ChatFiles.Sniff(F("tiny.jpg")) == "jpg" && ChatFiles.Sniff(F("tiny.webp")) == "webp", "images");
                Is(ChatFiles.Sniff(F("binary-renamed.png")) == null && ChatFiles.Sniff(F("drawing.svg")) == null && ChatFiles.Sniff(F("anim.gif")) == null, "refused");
            });
            test("names: folder follows the chat file; safe base without path / extension / reserved names", () =>
            {
                Is(ChatFiles.FolderOf(chat) == folder, "folder");
                Is(ChatFiles.FolderOf(Path.Combine(dir, "ai", "talk.chat.json")) == Path.Combine(dir, "ai", "talk.chat-files"), "chatFile key");
                Is(ChatFiles.SafeBase("..\\..\\evil.png") == "evil", ChatFiles.SafeBase("..\\..\\evil.png"));
                Is(ChatFiles.SafeBase("C:\\Windows\\x y.exe") == "x_y", "drive / spaces");
                Is(ChatFiles.SafeBase("CON.png") == "_CON" && ChatFiles.SafeBase("nul") == "_nul", "reserved");
                Is(ChatFiles.SafeBase("ภาพตัด.png") == "file" || ChatFiles.SafeBase("ภาพตัด.png").All(c => c == '_' || char.IsAsciiLetterOrDigit(c)), "Thai");
                Is(ChatFiles.SafeBase(new string('a', 200) + ".png").Length == 40 && ChatFiles.SafeBase(".hidden") == "file", "long / dot");
            });
            test("save: extension from the detected type, never from the name; bad id / kind / content refused; stays inside the folder", () =>
            {
                Is(ChatFiles.Save(folder, "A1", "shot.exe", "image", F("tiny.png"), out var f1) == null && f1 == "A1-shot.png", "png " + f1);
                Is(ChatFiles.Save(folder, "A2", "body.cs", "text", F("notes.txt"), out var f2) == null && f2 == "A2-body.txt", "text " + f2);
                Is(ChatFiles.Save(folder, "A3", "x.png", "image", F("binary-renamed.png"), out _) != null, "renamed binary");
                Is(ChatFiles.Save(folder, "A3", "x.svg", "image", F("drawing.svg"), out _) != null, "svg");
                Is(ChatFiles.Save(folder, "A3", "n.txt", "text", F("with-nul.txt"), out _) != null, "NUL");
                Is(ChatFiles.Save(folder, "A3", "n.txt", "text", new byte[] { 0x41, 0xC3, 0x28 }, out _) != null, "bad UTF-8");
                Is(ChatFiles.Save(folder, "..\\A3", "x", "image", F("tiny.png"), out _) != null && ChatFiles.Save(folder, "A3", "x", "exe", F("tiny.png"), out _) != null, "id / kind");
                Is(ChatFiles.Save(folder, "A3", "..\\..\\..\\evil.png", "image", F("tiny.png"), out var f3) == null && f3 == "A3-evil.png" && File.Exists(Path.Combine(folder, "A3-evil.png")), "confined " + f3);
                Is(ChatFiles.Save(folder, "A3", "again.jpg", "image", F("tiny.jpg"), out _) == null && ChatFiles.List(folder)["A3"].EndsWith("A3-again.jpg") && !File.Exists(Path.Combine(folder, "A3-evil.png")), "same id replaced");
                Is(!Directory.GetFiles(dir).Any(p => p.EndsWith(".png")) && Directory.GetFiles(root).Length == 0, "nothing outside the folder");
                File.WriteAllText(Path.Combine(folder, "notes-of-user.txt"), "mine");
                Is(!ChatFiles.List(folder).Values.Any(p => p.EndsWith("notes-of-user.txt")), "only our names are listed");
            });
            test("disk guard: refused when the folder would pass 50 MB", () =>
            {
                var g = Path.Combine(root, "guard.chat-files");
                Directory.CreateDirectory(g);
                using (var fs = File.Create(Path.Combine(g, "A1-big.txt"))) fs.SetLength(ChatFiles.MaxFolderBytes - 10);
                var err = ChatFiles.Save(g, "A2", "x.png", "image", F("tiny.png"), out _);
                Is(err != null && err.Contains("50 MB") && err.Contains("Clear old chat history"), err ?? "saved");
                Is(ChatFiles.Save(g, "A1", "small.txt", "text", Encoding.UTF8.GetBytes("ok"), out _) == null, "replacing the same id frees its room");
            });
            test("prune: only files of ids the old history had and the new one has not; other files stay; empty folder removed", () =>
            {
                var p = Path.Combine(root, "prune.chat-files");
                foreach (var id in new[] { "A1", "A2", "A3" }) ChatFiles.Save(p, id, "x.png", "image", F("tiny.png"), out _);
                ChatFiles.Prune(p, new HashSet<string> { "A1", "A2" }, new HashSet<string> { "A2" });
                Is(string.Join(",", ChatFiles.List(p).Keys.OrderBy(k => k)) == "A2,A3", "A1 gone, A3 (never in a history) kept");
                File.WriteAllText(Path.Combine(p, "mine.txt"), "x");
                ChatFiles.Prune(p, new HashSet<string> { "A2", "A3" }, new HashSet<string>());
                Is(Directory.Exists(p) && File.Exists(Path.Combine(p, "mine.txt")) && ChatFiles.List(p).Count == 0, "user's own file kept, folder stays");
                File.Delete(Path.Combine(p, "mine.txt"));
                ChatFiles.Prune(p, new HashSet<string>(), new HashSet<string>());
                Is(!Directory.Exists(p), "empty folder removed");
            });
            test("history clean keeps attachment metadata of user messages only (known fields; bad ids, kinds, duplicates dropped); old files load", () =>
            {
                var h = Hist(("m1", "user", new[] { "A1", "A2" }), ("m2", "assistant", new[] { "A3" }));
                var a = (JsonArray)h["messages"]![0]!["attachments"]!;
                a.Add(new JsonObject { ["id"] = "../x", ["kind"] = "image" }); a.Add(new JsonObject { ["id"] = "A1", ["kind"] = "image" });
                ((JsonObject)a[0]!)["data"] = "AAAA"; ((JsonObject)a[0]!)["w"] = 4; ((JsonObject)a[0]!)["reduced"] = 1024;
                var c = ChatHistory.Clean(h, out _)!;
                var ms = (JsonArray)c["messages"]!;
                var atts = (JsonArray)ms[0]!["attachments"]!;
                Is(atts.Count == 2 && !((JsonObject)atts[0]!).ContainsKey("data") && atts[0]!["w"]!.GetValue<long>() == 4 && atts[0]!["reduced"]!.GetValue<long>() == 1024, atts.ToJsonString());
                Is(!((JsonObject)ms[1]!).ContainsKey("attachments"), "assistant has none");
                Is(ChatHistory.Clean(Hist(("m1", "user", Array.Empty<string>())), out _) != null, "old history");
                Is(string.Join(",", ChatFiles.Referenced(c)) == "A1,A2", "referenced");
            });

            // ---- HTTP: own tab, read-only tab, scratch tab ----
            if (Directory.Exists(folder)) Directory.Delete(folder, true);
            var tabs = new Dictionary<string, ProjectContext>
            {
                ["own"] = new() { Handle = "own", ProjectFile = projFile, ProjectDir = dir },
                ["ro"] = new() { Handle = "ro", ProjectFile = projFile, ProjectDir = dir, ReadOnly = true },
                ["scratch"] = new() { Handle = "scratch", ProjectDir = Path.Combine(root, "scratch") },
            };
            var b = WebApplication.CreateBuilder();
            b.WebHost.UseUrls("http://127.0.0.1:0");
            b.Logging.ClearProviders();
            var app = b.Build();
            app.MapChatHistory(new Features(), h => tabs.GetValueOrDefault(h.Request.Headers["X-SA-Project"].ToString()));
            app.StartAsync().Wait();
            var url = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
            using var http = new HttpClient();
            JsonObject Call(string tab, HttpMethod m, string path, JsonObject? body = null)
            {
                var q = new HttpRequestMessage(m, url + path);
                q.Headers.Add("X-SA-Project", tab);
                if (body != null) q.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
                return JsonNode.Parse(http.SendAsync(q).Result.Content.ReadAsStringAsync().Result)!.AsObject();
            }
            JsonObject Up(string tab, string id, string kind, byte[] data, string name = "s.png") => Call(tab, HttpMethod.Post, "/api/ai/attachment",
                kind == "image" ? new JsonObject { ["id"] = id, ["name"] = name, ["kind"] = kind, ["data"] = Convert.ToBase64String(data) }
                                : new JsonObject { ["id"] = id, ["name"] = name, ["kind"] = kind, ["text"] = Encoding.UTF8.GetString(data) });
            bool Ok(JsonObject o) => o["ok"]!.GetValue<bool>();
            try
            {
                test("HTTP: POST stores beside the chat; GET returns image (base64 + type) and text; unknown id = missing", () =>
                {
                    Is(Ok(Up("own", "A1", "image", F("tiny.png"))) && File.Exists(Path.Combine(folder, "A1-s.png")), "image stored");
                    Is(Ok(Up("own", "A2", "text", Encoding.UTF8.GetBytes("ดินถม 1:2"), "notes.md")) && File.Exists(Path.Combine(folder, "A2-notes.txt")), "text stored");
                    var g = Call("own", HttpMethod.Get, "/api/ai/attachment?id=A1");
                    Is(Ok(g) && g["kind"]!.GetValue<string>() == "image" && g["mime"]!.GetValue<string>() == "image/png" && Convert.FromBase64String(g["data"]!.GetValue<string>()).SequenceEqual(F("tiny.png")), g.ToJsonString()[..80]);
                    var t = Call("own", HttpMethod.Get, "/api/ai/attachment?id=A2");
                    Is(Ok(t) && t["text"]!.GetValue<string>() == "ดินถม 1:2", t.ToJsonString());
                    Is(Call("own", HttpMethod.Get, "/api/ai/attachment?id=A9")["missing"]!.GetValue<bool>(), "missing");
                    Is(Call("own", HttpMethod.Get, "/api/ai/attachment?id=..%5Cdemo")["missing"]!.GetValue<bool>(), "bad id");
                    Is(!Ok(Up("own", "A3", "image", F("binary-renamed.png"))) && !Ok(Up("own", "A3", "image", F("drawing.svg"))), "type checked on the server too");
                    Is(Call("own", HttpMethod.Get, "/api/ai/history")["filesBytes"]!.GetValue<long>() > 0, "filesBytes");
                });
                test("HTTP: a file changed on disk into a non-image is never served as an image", () =>
                {
                    File.WriteAllBytes(Path.Combine(folder, "A1-s.png"), F("binary-renamed.png"));
                    Is(Call("own", HttpMethod.Get, "/api/ai/attachment?id=A1")["missing"]!.GetValue<bool>(), "served");
                    Up("own", "A1", "image", F("tiny.png"));
                });
                test("HTTP: read-only tab reads attachments but never writes; scratch tab has none", () =>
                {
                    Is(Ok(Call("ro", HttpMethod.Get, "/api/ai/attachment?id=A2")), "ro read");
                    var w = Up("ro", "A5", "image", F("tiny.png"));
                    Is(!Ok(w) && w["readOnly"]!.GetValue<bool>() && !File.Exists(Path.Combine(folder, "A5-s.png")), "ro write");
                    Is(Up("scratch", "A1", "image", F("tiny.png"))["noProject"]!.GetValue<bool>() && !Directory.Exists(Path.Combine(root, "scratch")), "scratch");
                    Is(Call("scratch", HttpMethod.Get, "/api/ai/attachment?id=A1")["missing"]!.GetValue<bool>(), "scratch read");
                });
                test("HTTP: history writes delete only the files the history stopped referring to (delete message, Clear); New chat keeps all", () =>
                {
                    Up("own", "A3", "image", F("tiny.png"));
                    Is(Ok(Call("own", HttpMethod.Post, "/api/ai/history", new JsonObject { ["history"] = Hist(("m1", "user", new[] { "A1", "A2" }), ("m2", "user", new[] { "A3" })) })), "write");
                    var withDivider = Hist(("m1", "user", new[] { "A1", "A2" }), ("m2", "user", new[] { "A3" }), ("m3", "note", Array.Empty<string>()));
                    Call("own", HttpMethod.Post, "/api/ai/history", new JsonObject { ["history"] = withDivider });
                    Is(ChatFiles.List(folder).Count == 3, "new chat keeps files");
                    Call("own", HttpMethod.Post, "/api/ai/history", new JsonObject { ["history"] = Hist(("m1", "user", new[] { "A1", "A2" })) });
                    Is(string.Join(",", ChatFiles.List(folder).Keys.OrderBy(k => k)) == "A1,A2", "message deleted → A3 gone");
                    var saved = ChatHistory.Read(chat);
                    Is(((JsonArray)saved["messages"]![0]!["attachments"]!).Count == 2, "metadata saved in the history");
                    Is(!Ok(Call("ro", HttpMethod.Post, "/api/ai/history", new JsonObject { ["history"] = Hist() })) && ChatFiles.List(folder).Count == 2, "read-only clear deletes nothing");
                    Call("own", HttpMethod.Post, "/api/ai/history", new JsonObject { ["history"] = Hist() });
                    Is(!Directory.Exists(folder), "Clear removes the files and the empty folder");
                });
            }
            finally { app.StopAsync().Wait(); }

            test("Pack: the attachment folder goes in only with \"Include AI chat history\"", () =>
            {
                ChatHistory.Write(chat, ChatHistory.Clean(Hist(("m1", "user", new[] { "A1" })), out _)!);
                ChatFiles.Save(folder, "A1", "s.png", "image", F("tiny.png"), out _);
                var ctx = new ProjectContext { Handle = "p", ProjectFile = projFile, ProjectDir = dir };
                var dry = ProjectPack.Pack(ctx, new PackReq(null, null, DryRun: true));
                Is(dry.ChatLeftOut && dry.ChatFiles == 1 && !dry.Entries.Any(e => e.Contains("chat")), string.Join(",", dry.Entries));
                var with = ProjectPack.Pack(ctx, new PackReq(null, null, DryRun: true, IncludeChat: true));
                Is(with.Entries.Contains("demo.chat.json") && with.Entries.Any(e => e.Replace('\\', '/') == "demo.chat-files/A1-s.png"), string.Join(",", with.Entries));
            });
            test("Save as: the attachment folder is copied with the history (the old one stays)", () =>
            {
                var reg = new ProjectRegistry(root, Path.Combine(root, "scratch2"));
                var ctx = reg.Open(projFile, "tab1");
                var newDir = Path.Combine(root, "copy");
                Directory.CreateDirectory(newDir);
                var r = ProjectHttp.Save(reg, Path.Combine(root, "machine"), ctx, new SaveProjectReq(new JsonObject { ["version"] = 3, ["assemblies"] = new JsonArray() }, Path.Combine(newDir, "other" + ProjectFile.Ext)));
                Is(System.Text.Json.JsonSerializer.Serialize(r).Contains("\"ok\":true"), System.Text.Json.JsonSerializer.Serialize(r));
                Is(File.Exists(Path.Combine(newDir, "other.chat-files", "A1-s.png")) && File.Exists(Path.Combine(folder, "A1-s.png")), "copied");
            });
        }
        finally { try { Directory.Delete(root, true); } catch { } }
    }
}

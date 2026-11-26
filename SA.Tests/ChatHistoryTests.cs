// Round 11 M4: AI chat history file {project}.chat.json (SA.Server/Ai/ChatHistory.cs), Pack option, Save as copy.
// Temp folders only; never the user's projects.

using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SA.Ai;
using SA.Projects;

static class ChatHistoryTests
{
    public static void Run(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 11 M4: chat history file");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }
        var root = Path.Combine(Path.GetTempPath(), "sa-chat-hist-" + Guid.NewGuid().ToString("N"));
        var dir = Path.Combine(root, "proj");
        Directory.CreateDirectory(dir);
        var projFile = Path.Combine(dir, "demo" + ProjectFile.Ext);
        File.WriteAllText(projFile, """{ "version": 3, "assemblies": [] }""");
        JsonObject Hist(params (string Id, string Role, string Text)[] ms) => new()
        {
            ["version"] = 1, ["sessionId"] = "s-1",
            ["messages"] = new JsonArray(ms.Select(m => (JsonNode)new JsonObject { ["id"] = m.Id, ["role"] = m.Role, ["text"] = m.Text, ["t"] = "2026-11-26T09:00:00Z" }).ToArray()),
        };

        try
        {
            test("path: {project}.chat.json beside the project; chatFile key only when relative, *.chat.json, inside the folder", () =>
            {
                Is(ProjectFile.ChatPath(null, dir, "demo") == Path.Combine(dir, "demo.chat.json"), "default");
                Is(ProjectFile.ChatPath(new JsonObject { ["chatFile"] = "ai\\talk.chat.json" }, dir, "demo") == Path.Combine(dir, "ai", "talk.chat.json"), "key");
                foreach (var bad in new[] { "..\\x.chat.json", "C:\\x.chat.json", "x.json" })
                    Is(ProjectFile.ChatPath(new JsonObject { ["chatFile"] = bad }, dir, "demo") == Path.Combine(dir, "demo.chat.json"), "bad key " + bad);
                Is(ProjectFile.Validate(new JsonObject { ["version"] = 3, ["assemblies"] = new JsonArray(), ["chatFile"] = "C:\\x.chat.json" }) != null, "validate");
                Is(ProjectFile.Validate(new JsonObject { ["version"] = 3, ["assemblies"] = new JsonArray(), ["chatFile"] = "x.chat.json" }) == null, "validate ok");
            });
            test("clean: only known fields of valid messages; version 1; proposal ids kept; bad session id dropped", () =>
            {
                var h = Hist(("m1", "user", "สวัสดี"), ("m2", "assistant", "hi"), ("m3", "system", "x"), ("", "user", "no id"), ("m4", "note", "New chat"));
                ((JsonObject)h["messages"]![1]!)["proposals"] = new JsonArray("AI3", 5, "");
                ((JsonObject)h["messages"]![0]!)["secret"] = "x";
                var c = ChatHistory.Clean(h, out var err)!;
                var ms = (JsonArray)c["messages"]!;
                Is(err == null && ms.Count == 3, "count " + ms.Count);
                Is(!((JsonObject)ms[0]!).ContainsKey("secret") && ms[0]!["text"]!.GetValue<string>() == "สวัสดี", "fields");
                Is(((JsonArray)ms[1]!["proposals"]!).Count == 1, "proposal ids");
                Is(ChatHistory.Clean(new JsonObject { ["version"] = 2, ["messages"] = new JsonArray() }, out err) == null && err!.Contains("version"), "version");
                h["sessionId"] = new string('x', 200);
                Is(ChatHistory.Clean(h, out _)!["sessionId"] == null, "long session id");
            });
            test("write / read: atomic CRLF JSON, Thai kept; missing or broken file = empty history", () =>
            {
                var p = Path.Combine(dir, "t1.chat.json");
                Is(ChatHistory.Write(p, ChatHistory.Clean(Hist(("m1", "user", "ลาดตลิ่ง 1:2")), out _)!) == null, "write");
                var text = File.ReadAllText(p);
                Is(text.Contains("ลาดตลิ่ง 1:2") && text.Contains("\r\n") && !text.Replace("\r\n", "").Contains('\n'), "CRLF / Thai");
                Is(ChatHistory.Read(p)["messages"]!.AsArray().Count == 1 && ChatHistory.Read(p)["sessionId"]!.GetValue<string>() == "s-1", "read back");
                Is(ChatHistory.Read(Path.Combine(dir, "none.chat.json"))["messages"]!.AsArray().Count == 0, "missing");
                File.WriteAllText(p, "{ broken");
                Is(ChatHistory.Read(p)["messages"]!.AsArray().Count == 0, "broken");
            });

            // ---- HTTP with three tabs: the project, a read-only second tab, a scratch tab ----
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
            JsonObject Call(string tab, HttpMethod m, JsonObject? body = null)
            {
                var q = new HttpRequestMessage(m, url + "/api/ai/history");
                q.Headers.Add("X-SA-Project", tab);
                if (body != null) q.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
                return JsonNode.Parse(http.SendAsync(q).Result.Content.ReadAsStringAsync().Result)!.AsObject();
            }
            var chat = Path.Combine(dir, "demo.chat.json");
            try
            {
                test("HTTP: no file yet = empty; POST writes demo.chat.json; GET reads it back", () =>
                {
                    if (File.Exists(chat)) File.Delete(chat);
                    var g = Call("own", HttpMethod.Get);
                    Is(g["ok"]!.GetValue<bool>() && g["history"]!["messages"]!.AsArray().Count == 0 && g["file"]!.GetValue<string>() == "demo.chat.json", g.ToJsonString());
                    var w = Call("own", HttpMethod.Post, new JsonObject { ["history"] = Hist(("m1", "user", "หวัดดี"), ("m2", "assistant", "ครับ")) });
                    Is(w["ok"]!.GetValue<bool>() && File.Exists(chat), w.ToJsonString());
                    Is(Call("own", HttpMethod.Get)["history"]!["messages"]!.AsArray().Count == 2, "read back");
                });
                test("HTTP: clear = empty messages written (the file stays); delete one = the rest written", () =>
                {
                    Call("own", HttpMethod.Post, new JsonObject { ["history"] = Hist(("m2", "assistant", "ครับ")) });
                    Is(ChatHistory.Read(chat)["messages"]!.AsArray().Count == 1, "one left");
                    Call("own", HttpMethod.Post, new JsonObject { ["history"] = new JsonObject { ["version"] = 1, ["sessionId"] = null, ["messages"] = new JsonArray() } });
                    Is(File.Exists(chat) && ChatHistory.Read(chat)["messages"]!.AsArray().Count == 0, "cleared");
                });
                test("HTTP: read-only tab reads but never writes; scratch tab (no project) never writes", () =>
                {
                    Call("own", HttpMethod.Post, new JsonObject { ["history"] = Hist(("m1", "user", "a")) });
                    var before = File.ReadAllText(chat);
                    var g = Call("ro", HttpMethod.Get);
                    Is(g["readOnly"]!.GetValue<bool>() && g["history"]!["messages"]!.AsArray().Count == 1, "ro read");
                    var w = Call("ro", HttpMethod.Post, new JsonObject { ["history"] = Hist(("m9", "user", "x")) });
                    Is(!w["ok"]!.GetValue<bool>() && w["readOnly"]!.GetValue<bool>() && File.ReadAllText(chat) == before, "ro write");
                    Is(Call("scratch", HttpMethod.Get)["file"] == null, "scratch file");
                    Is(Call("scratch", HttpMethod.Post, new JsonObject { ["history"] = Hist(("m1", "user", "x")) })["noProject"]!.GetValue<bool>(), "scratch write");
                    Is(!Directory.Exists(Path.Combine(root, "scratch")), "nothing written for scratch");
                });
                test("HTTP: a bad history is refused and the file is unchanged", () =>
                {
                    var before = File.ReadAllText(chat);
                    var w = Call("own", HttpMethod.Post, new JsonObject { ["history"] = new JsonObject { ["version"] = 7, ["messages"] = new JsonArray() } });
                    Is(!w["ok"]!.GetValue<bool>() && File.ReadAllText(chat) == before, w.ToJsonString());
                });
            }
            finally { app.StopAsync().Wait(); }

            test("Pack: chat history left out by default (chatLeftOut), in the zip when ticked", () =>
            {
                File.WriteAllText(chat, ChatHistory.Empty().ToJsonString());
                var ctx = tabs["own"];
                var dry = ProjectPack.Pack(ctx, new PackReq(null, null, DryRun: true));
                Is(dry.Ok && !dry.Entries.Contains("demo.chat.json") && dry.ChatLeftOut, string.Join(",", dry.Entries));
                var with = ProjectPack.Pack(ctx, new PackReq(null, null, DryRun: true, IncludeChat: true));
                Is(with.Entries.Contains("demo.chat.json") && !with.ChatLeftOut, string.Join(",", with.Entries));
                File.Delete(chat);
                Is(!ProjectPack.Pack(ctx, new PackReq(null, null, DryRun: true)).ChatLeftOut, "no file, no tick box");
            });
            test("Save as: the chat history is copied to {new name}.chat.json (the old one stays)", () =>
            {
                Call0();
                void Call0()
                {
                    File.WriteAllText(chat, ChatHistory.Empty().ToJsonString());
                    var reg = new ProjectRegistry(root, Path.Combine(root, "scratch2"));
                    var ctx = reg.Open(projFile, "tab1");
                    var newDir = Path.Combine(root, "copy");
                    Directory.CreateDirectory(newDir);
                    var r = ProjectHttp.Save(reg, Path.Combine(root, "machine"), ctx, new SaveProjectReq(new JsonObject { ["version"] = 3, ["assemblies"] = new JsonArray() }, Path.Combine(newDir, "other" + ProjectFile.Ext)));
                    Is(System.Text.Json.JsonSerializer.Serialize(r).Contains("\"ok\":true"), System.Text.Json.JsonSerializer.Serialize(r));
                    Is(File.Exists(Path.Combine(newDir, "other.chat.json")) && File.Exists(chat), "copied");
                }
            });
        }
        finally { try { Directory.Delete(root, true); } catch { } }
    }
}

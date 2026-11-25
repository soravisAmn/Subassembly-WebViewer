// Round 11 M2: AI chat server side against a FAKE claude (SA.Tests/fake-claude, node). No test starts the real Claude Code.
//   stream-json parsing, locating claude, status, the command line, stdin UTF-8 (Thai), resume id, errors, timeout, Stop,
//   limits, /api/ai/* over HTTP (SSE) with a FakeProvider, Features.Ai off = no endpoints.

using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SA.Ai;

static class AiTests
{
    sealed class FakeProvider : IAiProvider
    {
        public string Id => "fake";
        public TaskCompletionSource Gate = new(); public bool Wait; public AiRequest? Last;
        public Task<AiStatus> StatusAsync(bool fresh = false) => Task.FromResult(new AiStatus("ready", "1.0", "Ready"));
        public async IAsyncEnumerable<AiEvent> SendAsync(AiRequest r, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
        {
            Last = r;
            yield return AiEvent.Delta("สวัสดี " + r.Message);
            if (Wait) { try { await Gate.Task.WaitAsync(ct); } catch (OperationCanceledException) { } }
            yield return AiEvent.Done("sid-" + r.Handle);
        }
    }

    public static void Run(Action<string, Action> test)
    {
        Console.WriteLine("\nRound 11: AI chat (fake claude)");
        void Is(bool c, string m) { if (!c) throw new Exception(m); }
        var root = AppContext.BaseDirectory;
        while (root != null && !File.Exists(Path.Combine(root, "SubassemblyViewer.sln"))) root = Path.GetDirectoryName(root);
        var fake = Path.Combine(root!, "SA.Tests", "fake-claude", "claude.cmd");
        var machine = Path.Combine(Path.GetTempPath(), "sa-ai-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(machine);
        var log = Path.Combine(machine, "fake-log.json");

        ClaudeCodeProvider Provider(string? path = null) => new(machine, () => path ?? fake) { Env = k => k == "PATH" ? "" : null };
        List<AiEvent> Send(ClaudeCodeProvider p, string mode, string msg, string? sid = null, CancellationToken ct = default, string? project = null)
        {
            Environment.SetEnvironmentVariable("FAKE_CLAUDE_MODE", mode);
            Environment.SetEnvironmentVariable("FAKE_CLAUDE_LOG", log);
            if (File.Exists(log)) File.Delete(log);
            var list = new List<AiEvent>();
            var t = Task.Run(async () => { await foreach (var e in p.SendAsync(new AiRequest(msg, sid, project, project == null ? null : "demo", "h1", 5099), ct)) lock (list) list.Add(e); });
            if (!t.Wait(TimeSpan.FromSeconds(30))) throw new Exception("no end after 30 s");
            return list;
        }
        string Text(List<AiEvent> es) => string.Concat(es.Where(e => e.Type == "text").Select(e => e.Text));
        JsonElement Log() => JsonDocument.Parse(File.ReadAllText(log)).RootElement.Clone();

        try
        {
            test("stream parser: text deltas only (thinking skipped), tool line, done with session id, unknown lines ignored", () =>
            {
                var s = new ClaudeStream();
                var lines = new[]
                {
                    """{"type":"system","subtype":"init","session_id":"abc"}""",
                    """{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"x"}}}""",
                    """{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}}""",
                    """{"type":"assistant","message":{"content":[{"type":"text","text":"Hi"},{"type":"tool_use","name":"mcp__sa-studio__sa_apply","input":{"item":"body","ops":[1,2,3,4]}}]}}""",
                    """{"type":"brand_new","x":1}""", "not json", "",
                    """{"type":"result","subtype":"success","is_error":false,"result":"Hi","session_id":"abc","total_cost_usd":0.02}""",
                };
                var es = lines.SelectMany(s.Parse).ToList();
                Is(string.Join(",", es.Select(e => e.Type)) == "text,tool,done", string.Join(",", es.Select(e => e.Type)));
                Is(es[0].Text == "Hi" && es[1].Name == "sa_apply" && es[1].Summary == "item body, 4 changes", es[1].Summary ?? "");
                Is(es[2].SessionId == "abc" && es[2].Cost == 0.02, "done");
            });
            test("stream parser: result text used when no delta came; error kinds keep Claude Code's words", () =>
            {
                var s = new ClaudeStream();
                var es = s.Parse("""{"type":"result","subtype":"success","is_error":false,"result":"Only result","session_id":"q"}""").ToList();
                Is(es[0].Type == "text" && es[0].Text == "Only result", "fallback text");
                var e2 = new ClaudeStream().Parse("""{"type":"result","is_error":true,"result":"Invalid API key · Please run /login","session_id":"q"}""").First();
                Is(e2.Code == "not-signed-in" && e2.Text!.Contains("/login"), e2.Code!);
                var lim = new ClaudeStream();
                lim.Parse("""{"type":"rate_limit_event","rate_limit_info":{"status":"rejected","resetsAt":1795636200}}""").ToList();
                var e3 = lim.Parse("""{"type":"result","is_error":true,"result":"You've hit your limit","session_id":"q"}""").First();
                Is(e3.Code == "limit" && e3.Text == "You've hit your limit", e3.Code!);
            });
            test("locate: override → PATH (exe, cmd) → ~/.local/bin → npm; bad override = not found", () =>
            {
                var d = Path.Combine(machine, "find");
                foreach (var sub in new[] { "pathdir", "home/.local/bin", "appdata/npm" }) Directory.CreateDirectory(Path.Combine(d, sub));
                File.WriteAllText(Path.Combine(d, "pathdir", "claude.cmd"), "");
                File.WriteAllText(Path.Combine(d, "home/.local/bin", "claude.exe"), "");
                File.WriteAllText(Path.Combine(d, "appdata/npm", "claude.cmd"), "");
                string? env(string k, bool path, bool home) => k switch { "PATH" => path ? "x:\\nowhere;" + Path.Combine(d, "pathdir") : "", "USERPROFILE" => home ? Path.Combine(d, "home") : null, "APPDATA" => Path.Combine(d, "appdata"), _ => null };
                var p = new ClaudeCodeProvider(machine, () => null) { Env = k => env(k, true, true) };
                Is(p.Locate()!.EndsWith(Path.Combine("pathdir", "claude.cmd")), "PATH " + p.Locate());
                p.Env = k => env(k, false, true); Is(p.Locate()!.EndsWith(Path.Combine(".local", "bin", "claude.exe")), "native");
                p.Env = k => env(k, false, false); Is(p.Locate()!.EndsWith(Path.Combine("npm", "claude.cmd")), "npm");
                Is(new ClaudeCodeProvider(machine, () => Path.Combine(d, "nope.exe")) { Env = k => env(k, true, true) }.Locate() == null, "bad override");
                Is(new ClaudeCodeProvider(machine, () => null) { Env = _ => null }.Locate() == null, "nothing");
            });
            test("status: ready + version + plan; email / org never kept; missing; not signed in; API key notice", () =>
            {
                Environment.SetEnvironmentVariable("FAKE_CLAUDE_MODE", "ok");
                var s = Provider().StatusAsync(true).Result;
                Is(s.State == "ready" && s.Version == "9.9.9 (Claude Code)" && s.Plan == "pro" && s.Notice == null, s.State + " " + s.Version);
                Is(!JsonSerializer.Serialize(s).Contains("someone@example.com") && !JsonSerializer.Serialize(s).Contains("Org"), "identity leaked");
                Is(Provider(Path.Combine(machine, "none.cmd")).StatusAsync(true).Result.State == "missing", "missing");
                Environment.SetEnvironmentVariable("FAKE_CLAUDE_MODE", "notsigned");
                Is(Provider().StatusAsync(true).Result.State == "not-signed-in", "not signed in");
                Environment.SetEnvironmentVariable("FAKE_CLAUDE_MODE", "ok");
                var k = new ClaudeCodeProvider(machine, () => fake) { Env = n => n == "ANTHROPIC_API_KEY" ? "x" : null }.StatusAsync(true).Result;
                Is(k.Notice != null && k.Notice.Contains("ANTHROPIC_API_KEY"), "notice");
            });
            test("send: Thai message on stdin (UTF-8), streamed back; session id in done; command line as designed", () =>
            {
                var es = Send(Provider(), "ok", "เส้นนี้ทำอะไร? ✓", project: "D:\\p\\demo.assembly.json");
                Is(Text(es) == "Echo: เส้นนี้ทำอะไร? ✓", Text(es));
                Is(es.Last().Type == "done" && es.Last().SessionId == "11111111-2222-3333-4444-555555555555", "done");
                var l = Log(); var a = l.GetProperty("args").EnumerateArray().Select(x => x.GetString()!).ToList();
                Is(l.GetProperty("input").GetString() == "เส้นนี้ทำอะไร? ✓", "stdin");
                Is(a.Contains("-p") && a.Contains("stream-json") && a.Contains("--strict-mcp-config") && a.Contains("--disable-slash-commands"), string.Join(" ", a));
                Is(a[a.IndexOf("--tools") + 1] == "ListMcpResourcesTool,ReadMcpResourceTool", "tools");
                Is(a[a.IndexOf("--permission-mode") + 1] == "dontAsk", "permission mode");
                Is(a[a.IndexOf("--setting-sources") + 1] == "", "setting sources empty");
                Is(a[a.IndexOf("--allowedTools") + 1] == "mcp__sa-studio__*", "allowed");
                Is(!a.Contains("--resume") && !a.Contains("--bare") && !a.Contains("--safe-mode") && !a.Contains("--dangerously-skip-permissions"), "forbidden flags");
                var mcp = File.ReadAllText(a[a.IndexOf("--mcp-config") + 1]);
                Is(mcp.Contains("\"sa-studio\"") && mcp.Contains("http://localhost:5099/mcp"), mcp);
                Is(Path.GetFullPath(l.GetProperty("cwd").GetString()!).TrimEnd('\\') == Path.Combine(machine, "chat-work"), "cwd " + l.GetProperty("cwd"));
                var prompt = l.GetProperty("prompt").GetString()!;
                Is(prompt.Contains("project=\"D:\\p\\demo.assembly.json\"") && prompt.Contains("proposal"), "system prompt");
                Is(!Directory.EnumerateFiles(Path.Combine(machine, "chat-work"), "prompt-*").Any(), "prompt file left behind");
            });
            test("send: resume id passed back; tool activity; usage limit and not-signed-in mapped", () =>
            {
                Send(Provider(), "ok", "again", sid: "aaaa");
                var a = Log().GetProperty("args").EnumerateArray().Select(x => x.GetString()).ToList();
                Is(a[a.IndexOf("--resume") + 1] == "aaaa", "resume");
                var t = Send(Provider(), "tools", "hi");
                Is(t.Any(e => e.Type == "tool" && e.Name == "sa_describe" && e.Summary == "item body"), "tool");
                Is(Send(Provider(), "limit", "hi").Any(e => e.Code == "limit"), "limit");
                Is(Send(Provider(), "error", "hi").Any(e => e.Code == "not-signed-in"), "signin");
            });
            test("send: stale session → resume-failed; non-zero exit → last stderr lines; missing claude; too long", () =>
            {
                Is(Send(Provider(), "resume-bad", "x", sid: "dead").Any(e => e.Code == "resume-failed"), "resume-failed");
                var ex = Send(Provider(), "exit", "x").First(e => e.Type == "error");
                Is(ex.Code == "exit" && ex.Text!.Contains("something broke") && ex.Text.Contains("exit code 2"), ex.Text!);
                Is(Send(Provider(Path.Combine(machine, "none.cmd")), "ok", "x").Single().Code == "missing", "missing");
                Is(Send(Provider(), "ok", new string('ก', 8000)).Single().Code == "too-long", "too long");
            });
            test("timeout and Stop kill the whole process tree (no node left)", () =>
            {
                int Nodes() => Process.GetProcessesByName("node").Count(p => { try { return p.StartTime > DateTime.Now.AddMinutes(-2); } catch { return false; } });
                var before = Nodes();
                var p = Provider(); p.Timeout = TimeSpan.FromSeconds(2);
                var sw = Stopwatch.StartNew();
                var es = Send(p, "hang", "x");
                Is(es.Any(e => e.Code == "timeout") && sw.Elapsed < TimeSpan.FromSeconds(15), "timeout " + sw.Elapsed);
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                var st = Send(Provider(), "hang", "x", ct: cts.Token);
                Is(st.Any(e => e.Code == "stopped") && st.Last().Type == "done" && st.Last().SessionId != null, "stopped");
                Thread.Sleep(500);
                Is(Nodes() <= before, $"node processes left: {Nodes() - before}");
            });
            // ---- round 11 M3 ----
            test("parser: proposal id from sa_apply / sa_new results (string or text blocks), updated when the op count changes; not from other tools or errors", () =>
            {
                var s = new ClaudeStream();
                string Use(string id, string name) => "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"tool_use\",\"id\":\"" + id + "\",\"name\":\"mcp__sa-studio__" + name + "\",\"input\":{}}]}}";
                string Res(string id, string content, bool err = false) => "{\"type\":\"user\",\"message\":{\"content\":[{\"type\":\"tool_result\",\"tool_use_id\":\"" + id + "\",\"is_error\":" + (err ? "true" : "false") + ",\"content\":" + content + "}]}}";
                var es = new[]
                {
                    Use("a", "sa_apply"), Res("a", "[{\"type\":\"text\",\"text\":\"Proposal AI3 on body: 4 ops so far. Nothing is applied.\"}]"),
                    Use("b", "sa_apply"), Res("b", "\"Proposal AI3 on body: 6 ops so far.\""),
                    Use("c", "sa_new"), Res("c", "\"Proposal AI4: new subassembly x, item id n1.\""),
                    Use("d", "sa_describe"), Res("d", "\"(proposal AI9, not accepted yet) Proposal AI9\""),
                    Use("e", "sa_apply"), Res("e", "\"Proposal AI5 on body: 1 ops so far.\"", err: true),
                }.SelectMany(s.Parse).Where(e => e.Type == "proposal").ToList();
                var got = string.Join(",", es.Select(e => e.Id + ":" + e.Summary));
                Is(got == "AI3:4 ops,AI3:6 ops,AI4:", got);   // a later sa_apply updates the op count
            });
            test("send: a proposal made by the fake CLI arrives as a proposal event", () =>
            {
                var es = Send(Provider(), "proposal", "every link needs a code");
                var p = es.Single(e => e.Type == "proposal");
                Is(p.Id == "AI3" && p.Summary == "4 ops" && p.Name == "sa_apply", p.ToJson());
                Is(es.Any(e => e.Type == "tool" && e.Name == "sa_apply" && e.Summary == "item body, 4 changes"), "tool line");
            });
            test("failed resume: the new session gets the last 6 messages as context on stdin, long ones clipped", () =>
            {
                var ctx = Enumerable.Range(1, 8).Select(i => new AiTurn(i % 2 == 1 ? "user" : "assistant", "m" + i)).ToList();
                ctx.Add(new AiTurn("assistant", new string('x', 2000)));
                var p = new AiRequest("ใหม่", null, null, null, "h", 1, ctx).Prompt();
                Is(!p.Contains("m3") && p.Contains("User: m5") && p.Contains("Assistant: m8") && p.EndsWith("New message:\nใหม่"), p);
                Is(p.Contains(new string('x', 1500) + " …") && !p.Contains(new string('x', 1501)), "clip");
                Is(new AiRequest("only", null, null, null, "h", 1).Prompt() == "only", "no context");
                Environment.SetEnvironmentVariable("FAKE_CLAUDE_MODE", "ok");
                Environment.SetEnvironmentVariable("FAKE_CLAUDE_LOG", log);
                var req = new AiRequest("q", null, null, null, "h", 1, new List<AiTurn> { new("user", "ก่อนหน้า") });
                Task.Run(async () => { await foreach (var _ in Provider().SendAsync(req, default)) { } }).Wait(30000);
                var input = Log().GetProperty("input").GetString()!;
                Is(input.Contains("User: ก่อนหน้า\n\nNew message:\nq"), input);
            });
            test("job object: closing it kills the process tree (the server ending does the same)", () =>
            {
                var job = KillOnCloseJob.TryCreate();
                Is(job != null, "job");
                var p = Process.Start(new ProcessStartInfo("node", "-e \"setInterval(()=>{},1000)\"") { UseShellExecute = false, CreateNoWindow = true })!;
                try
                {
                    Is(job!.Add(p), "added");
                    job.Dispose();
                    Is(p.WaitForExit(5000), "still running after the job closed");
                }
                finally { try { if (!p.HasExited) p.Kill(true); } catch { } }
            });
            test("closing the project of a tab raises Closed, which stops its running chat", () =>
            {
                var reg = new SA.Projects.ProjectRegistry(machine, Path.Combine(machine, "scratch"));
                var chats = new AiChats();
                reg.Closed += h => chats.Stop(h);
                Is(chats.TryStart("tabX", default, out var cts) == null, "start");
                reg.Close("tabX");
                Is(cts.IsCancellationRequested, "not stopped");
                reg.Close(null); reg.Close("");
            });

            test("limits: 1 per tab, 3 in total; Stop cancels; End frees the slot", () =>
            {
                var c = new AiChats();
                Is(c.TryStart("a", default, out var a1) == null, "a");
                Is(c.TryStart("a", default, out _)!.Contains("this tab"), "same tab");
                Is(c.TryStart("b", default, out _) == null && c.TryStart("c", default, out _) == null, "b c");
                Is(c.TryStart("d", default, out _)!.Contains("3 chats"), "total");
                Is(c.Stop("a") && a1.IsCancellationRequested && !c.Stop("zz"), "stop");
                c.End("a", a1);
                Is(c.TryStart("d", default, out _) == null, "freed");
            });

            // ---- HTTP: /api/ai/* with a fake provider (SSE), Features.Ai off ----
            (WebApplication App, string Url, AiChats Chats) Host(bool ai, IAiProvider prov)
            {
                var b = WebApplication.CreateBuilder();
                b.WebHost.UseUrls("http://127.0.0.1:0");
                b.Logging.ClearProviders();
                var app = b.Build();
                var chats = new AiChats();
                app.MapAiApi(new Features { Ai = ai }, prov, chats, h => (h.Request.Headers["X-SA-Project"].ToString(), null, null));
                app.StartAsync().Wait();
                return (app, app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First(), chats);
            }
            using var http = new HttpClient();
            HttpResponseMessage Post(string url, string path, string body, string tab = "t1")
            {
                var q = new HttpRequestMessage(HttpMethod.Post, url + path) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
                q.Headers.Add("X-SA-Project", tab);
                return http.SendAsync(q, HttpCompletionOption.ResponseHeadersRead).Result;
            }
            test("HTTP: status; chat streams SSE events (Thai) then done; empty message refused", () =>
            {
                var (app, url, _) = Host(true, new FakeProvider());
                try
                {
                    Is(http.GetStringAsync(url + "/api/ai/status").Result.Contains("\"state\":\"ready\""), "status");
                    var r = Post(url, "/api/ai/chat", """{"message":"หวัดดี"}""");
                    var body = r.Content.ReadAsStringAsync().Result;
                    Is(r.Content.Headers.ContentType!.MediaType == "text/event-stream", "content type");
                    Is(body.Contains("event: text\ndata: {\"type\":\"text\",\"text\":\"สวัสดี หวัดดี\"}") && body.Contains("event: done") && body.Contains("sid-t1"), body);
                    Is(Post(url, "/api/ai/chat", """{"message":"  "}""").Content.ReadAsStringAsync().Result.Contains("\"code\":\"empty\""), "empty");
                }
                finally { app.StopAsync().Wait(); }
            });
            test("HTTP: second chat in the same tab = busy; /api/ai/stop ends the running one", () =>
            {
                var prov = new FakeProvider { Wait = true };
                var (app, url, chats) = Host(true, prov);
                try
                {
                    var first = Task.Run(() => Post(url, "/api/ai/chat", """{"message":"a"}""").Content.ReadAsStringAsync().Result);
                    for (int i = 0; i < 100 && chats.Count == 0; i++) Thread.Sleep(50);
                    Is(chats.Count == 1, "first not running");
                    Is(Post(url, "/api/ai/chat", """{"message":"b"}""").Content.ReadAsStringAsync().Result.Contains("\"code\":\"busy\""), "busy");
                    Is(Post(url, "/api/ai/stop", "{}").Content.ReadAsStringAsync().Result.Contains("\"stopped\":true"), "stop");
                    Is(first.Wait(TimeSpan.FromSeconds(10)) && first.Result.Contains("event: done"), "first finished");
                    prov.Wait = false;
                    Is(!Post(url, "/api/ai/chat", """{"message":"c"}""").Content.ReadAsStringAsync().Result.Contains("busy"), "free again");
                }
                finally { app.StopAsync().Wait(); }
            });
            test("HTTP: the context of a retried message reaches the provider", () =>
            {
                var prov = new FakeProvider();
                var (app, url, _) = Host(true, prov);
                try
                {
                    Post(url, "/api/ai/chat", """{"message":"x","context":[{"role":"user","text":"ก่อน"},{"role":"assistant","text":"ตอบ"}]}""").Content.ReadAsStringAsync().Wait();
                    Is(prov.Last!.Context!.Count == 2 && prov.Last.Context[0].Text == "ก่อน" && prov.Last.SessionId == null, "context");
                }
                finally { app.StopAsync().Wait(); }
            });
            test("Features.Ai off → no /api/ai endpoints (404)", () =>
            {
                var (app, url, _) = Host(false, new FakeProvider());
                try { Is((int)http.GetAsync(url + "/api/ai/status").Result.StatusCode == 404, "status"); }
                finally { app.StopAsync().Wait(); }
            });
        }
        finally
        {
            Environment.SetEnvironmentVariable("FAKE_CLAUDE_MODE", null);
            Environment.SetEnvironmentVariable("FAKE_CLAUDE_LOG", null);
            try { Directory.Delete(machine, true); } catch { }
        }
    }
}

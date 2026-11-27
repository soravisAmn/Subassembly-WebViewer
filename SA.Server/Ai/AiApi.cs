// Round 11: /api/ai/* (all behind Features.Ai; the round 1 guard already demands the page token on /api).
//   GET  /api/ai/status[?fresh=1]  → AiStatus
//   POST /api/ai/chat { message, sessionId? } → text/event-stream: "event: <type>\ndata: <AiEvent json>\n\n" until "done"
//   POST /api/ai/stop               → stops the tab's running answer (kills Claude Code's process tree)
// Limits (user decision 4): 1 running answer per tab, 3 in total. The tab = its X-SA-Project handle.
// Closing the tab breaks the stream → RequestAborted → the process tree is killed; the server stopping kills all.

using System.Collections.Concurrent;
using System.Text;

namespace SA.Ai;

public sealed class AiChats
{
    public int MaxTotal { get; set; } = 3;
    readonly ConcurrentDictionary<string, CancellationTokenSource> _running = new();
    readonly object _gate = new();

    public int Count => _running.Count;

    // null = started; else the English reason it cannot start
    public string? TryStart(string tab, CancellationToken aborted, out CancellationTokenSource cts)
    {
        cts = CancellationTokenSource.CreateLinkedTokenSource(aborted);
        lock (_gate)
        {
            if (_running.ContainsKey(tab)) { cts.Dispose(); return "An answer is still running in this tab. Wait or press Stop."; }
            if (_running.Count >= MaxTotal) { cts.Dispose(); return $"{MaxTotal} chats are already running in other tabs. Wait for one to finish."; }
            _running[tab] = cts;
            return null;
        }
    }

    public void End(string tab, CancellationTokenSource cts)
    {
        lock (_gate) if (_running.TryGetValue(tab, out var c) && c == cts) _running.TryRemove(tab, out _);
        cts.Dispose();
    }

    public bool Stop(string tab)
    {
        if (!_running.TryGetValue(tab, out var c)) return false;
        try { c.Cancel(); } catch (ObjectDisposedException) { }
        return true;
    }

    public void StopAll() { foreach (var k in _running.Keys) Stop(k); }
}

// context = the last messages, sent only after a failed resume (the page then starts a new session)
// attachments (round 11b) = metadata only; the page keeps the files and answers sa_attachment
public sealed record ChatReq(string? Message, string? SessionId, List<AiTurn>? Context = null, List<AiAttachment>? Attachments = null);

public static class AiApi
{
    // project(h) → (handle, project file or null, project name or null)
    public static void MapAiApi(this WebApplication app, Features f, IAiProvider provider, AiChats chats,
                                Func<HttpContext, (string Handle, string? File, string? Name)> tab)
    {
        if (!f.Ai) return;   // round 12 web edition: no /api/ai at all (404)
        app.Lifetime.ApplicationStopping.Register(chats.StopAll);

        app.MapGet("/api/ai/status", async (HttpContext h) =>
        {
            var s = await provider.StatusAsync(h.Request.Query["fresh"] == "1");
            return Results.Ok(new { ok = true, provider = provider.Id, s.State, s.Version, s.Message, s.Plan, s.Notice });
        });

        app.MapPost("/api/ai/chat", async (HttpContext h, ChatReq req) =>
        {
            var msg = (req.Message ?? "").Trim();
            if (msg.Length == 0) { await h.Response.WriteAsJsonAsync(new { ok = false, code = "empty", message = "Type a message first." }); return; }
            if (Encoding.UTF8.GetByteCount(msg + AiAttachment.Block(req.Attachments)) > ClaudeCodeProvider.MaxMessageBytes)
            { await h.Response.WriteAsJsonAsync(new { ok = false, code = "too-long", message = $"The message is too long (limit {ClaudeCodeProvider.MaxMessageBytes / 1024} KB)." }); return; }
            var (handle, file, name) = tab(h);
            var busy = chats.TryStart(handle, h.RequestAborted, out var cts);
            if (busy != null) { await h.Response.WriteAsJsonAsync(new { ok = false, code = "busy", message = busy }); return; }
            try
            {
                h.Response.ContentType = "text/event-stream; charset=utf-8";
                h.Response.Headers.CacheControl = "no-store";
                h.Response.Headers["X-Accel-Buffering"] = "no";
                var port = h.Request.Host.Port ?? 80;
                // round 13: Claude Code calls /mcp on the loopback name the page used; "localhost" first tries ::1 (2 s lost when the server is IPv4 only)
                var mcpHost = h.Request.Host.Host == "127.0.0.1" ? "127.0.0.1" : "localhost";
                await foreach (var e in provider.SendAsync(new AiRequest(msg, req.SessionId, file, name, handle, port, req.Context, req.Attachments, mcpHost), cts.Token))
                {
                    if (h.RequestAborted.IsCancellationRequested) continue;   // keep draining so the provider finishes and cleans up
                    try
                    {
                        await h.Response.WriteAsync($"event: {e.Type}\ndata: {e.ToJson()}\n\n", Encoding.UTF8);
                        await h.Response.Body.FlushAsync();
                    }
                    catch (Exception x) when (x is IOException or OperationCanceledException or ObjectDisposedException) { }
                }
            }
            finally { chats.End(handle, cts); }
        });

        app.MapPost("/api/ai/stop", (HttpContext h) => Results.Ok(new { ok = true, stopped = chats.Stop(tab(h).Handle) }));
    }
}

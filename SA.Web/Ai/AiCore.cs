// Round 11: in-app AI chat (docs/ai-chat.md, design docs/prompts/prompt-11-design.md).
// The provider interface lets a later BYOK provider be added without touching the chat page or the endpoints.
// Only ClaudeCodeProvider exists now: the user's own, unmodified Claude Code, started headless, one process per message.

using System.Text.Json;
using System.Text.Json.Serialization;

namespace SA.Ai;

public sealed record AiRequest(string Message, string? SessionId, string? ProjectFile, string? ProjectName, string Handle, int Port,
                               IReadOnlyList<AiTurn>? Context = null, IReadOnlyList<AiAttachment>? Attachments = null)
{
    public const int ContextTurns = 6, ContextChars = 1500;   // user decision 3: last 6 messages after a failed resume

    // The user's part that counts toward the 20 KB limit: the message plus its attachment block (round 11b)
    public string UserText() => Message + AiAttachment.Block(Attachments);

    // What goes on stdin: the message, or (new session after a failed resume) the recent messages first, as plain text
    public string Prompt()
    {
        var ctx = (Context ?? Array.Empty<AiTurn>()).Where(c => !string.IsNullOrWhiteSpace(c.Text)).TakeLast(ContextTurns).ToList();
        if (ctx.Count == 0) return UserText();
        var sb = new System.Text.StringBuilder("Earlier messages of this chat (the previous session could not be continued; for context only):\n\n");
        foreach (var c in ctx)
        {
            var text = c.Text.Trim();
            if (text.Length > ContextChars) text = text[..ContextChars] + " …";
            sb.Append(c.Role == "user" ? "User: " : "Assistant: ").Append(text).Append("\n\n");
        }
        return sb.Append("New message:\n").Append(UserText()).ToString();
    }
}

// Round 11b: metadata of a file the user attached to a message (no bytes: Claude reads it with the MCP tool sa_attachment,
// which the page answers from its memory). Sent by the page; checked here because it goes into Claude's input.
public sealed record AiAttachment(string? Id, string? Name, string? Kind, string? Mime, long Size, int? W = null, int? H = null)
{
    public const int MaxPerMessage = 4, MaxName = 80;
    static readonly System.Text.RegularExpressions.Regex IdRx = new(@"^A\d{1,6}$");

    // The block appended to the message; "" without valid attachments. Bad entries are dropped, names cleaned.
    public static string Block(IReadOnlyList<AiAttachment>? list)
    {
        var ok = (list ?? Array.Empty<AiAttachment>()).Where(a => a.Id != null && IdRx.IsMatch(a.Id) && a.Kind is "image" or "text")
                 .DistinctBy(a => a.Id).Take(MaxPerMessage).ToList();
        if (ok.Count == 0) return "";
        var sb = new System.Text.StringBuilder("\n\n[Attachments in this message — read them with the sa_attachment tool, by id]");
        foreach (var a in ok)
        {
            sb.Append('\n').Append(a.Id).Append("  ").Append(a.Kind!.PadRight(5)).Append("  \"").Append(CleanName(a.Name)).Append('"');
            if (a.Kind == "image" && a.W > 0 && a.H > 0) sb.Append("  ").Append(a.W).Append('x').Append(a.H);
            sb.Append("  ").Append(SizeText(a.Size));
        }
        return sb.ToString();
    }

    // No control characters, no quotes (the name sits in quotes), at most 80 characters
    public static string CleanName(string? name)
    {
        var s = new string((name ?? "").Where(c => !char.IsControl(c) && c != '"').ToArray()).Trim();
        if (s.Length > MaxName) s = s[..(MaxName - 1)] + "…";
        return s.Length == 0 ? "attachment" : s;
    }

    public static string SizeText(long n) => n < 1024 ? $"{Math.Max(0, n)} B"
        : n < 1024 * 1024 ? $"{Math.Max(1, (long)Math.Round(n / 1024.0))} KB"
        : (n / (1024.0 * 1024)).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " MB";
}

public sealed record AiTurn(string Role, string Text);

// State: missing | not-signed-in | ready | error. Message: English, for the status line.
public sealed record AiStatus(string State, string? Version, string Message, string? Plan = null, string? Notice = null);

// Type: text (Text = delta) | tool (Name, Summary) | proposal (Id) | error (Code, Text) | done (SessionId, Cost)
public sealed record AiEvent(string Type, string? Text = null, string? Name = null, string? Summary = null,
                             string? Id = null, string? Code = null, string? SessionId = null, double? Cost = null)
{
    public static AiEvent Delta(string t) => new("text", Text: t);
    public static AiEvent Error(string code, string msg) => new("error", Text: msg, Code: code);
    public static AiEvent Done(string? sid, double? cost = null) => new("done", SessionId: sid, Cost: cost);

    static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,   // Thai stays readable; SSE data is not HTML
    };
    public string ToJson() => JsonSerializer.Serialize(this, Json);
}

public interface IAiProvider
{
    string Id { get; }
    Task<AiStatus> StatusAsync(bool fresh = false);
    IAsyncEnumerable<AiEvent> SendAsync(AiRequest req, CancellationToken ct);
}

// Feature flags (round 12 turns Ai off in the web edition). appsettings: "Features": { "Ai": true }
public sealed class Features
{
    public bool Ai { get; init; } = true;
    public static Features From(IConfiguration c) => new() { Ai = c.GetValue("Features:Ai", true) };
}

// Turns Claude Code's stream-json lines into AiEvents (pure; SA.Tests/AiTests.cs feeds it canned lines).
// Lines used (verified on Claude Code 2.1.327, design doc §3): system/init, stream_event text_delta, assistant tool_use,
// rate_limit_event, result. Anything else is ignored, so new line types in later versions do not break the chat.
public sealed class ClaudeStream
{
    public const string ToolPrefix = "mcp__sa-studio__";
    public string? SessionId { get; private set; }
    public bool SawText { get; private set; }
    public bool SawResult { get; private set; }
    public bool Failed { get; private set; }
    string? _limit;
    readonly Dictionary<string, string> _toolNames = new();      // tool_use id → short tool name (to read its result)
    readonly Dictionary<string, string?> _proposals = new();   // proposal id → last op count seen
    static readonly System.Text.RegularExpressions.Regex ProposalRx = new(@"\bProposal (AI\d+)\b(?:[^.\n]*?: (\d+) ops)?");

    public IEnumerable<AiEvent> Parse(string line)
    {
        line = line.Trim();
        if (line.Length == 0 || line[0] != '{') yield break;
        JsonElement j;
        try { j = JsonDocument.Parse(line).RootElement.Clone(); } catch (JsonException) { yield break; }
        string type = Str(j, "type") ?? "";
        switch (type)
        {
            case "system" when Str(j, "subtype") == "init":
                SessionId = Str(j, "session_id") ?? SessionId;
                break;
            case "stream_event":
                if (j.TryGetProperty("event", out var ev) && Str(ev, "type") == "content_block_delta"
                    && ev.TryGetProperty("delta", out var d) && Str(d, "type") == "text_delta" && Str(d, "text") is { Length: > 0 } t)
                {
                    SawText = true;
                    yield return AiEvent.Delta(t);
                }
                break;
            case "assistant":
                if (j.TryGetProperty("message", out var m) && m.TryGetProperty("content", out var cs) && cs.ValueKind == JsonValueKind.Array)
                    foreach (var c in cs.EnumerateArray())
                        if (Str(c, "type") == "tool_use" && Str(c, "name") is { } n)
                        {
                            var shortName = n.StartsWith(ToolPrefix) ? n[ToolPrefix.Length..] : n;
                            if (Str(c, "id") is { } tid) _toolNames[tid] = shortName;
                            yield return new AiEvent("tool", Name: shortName, Summary: c.TryGetProperty("input", out var inp) ? Summary(inp) : null);
                        }
                break;
            case "user":
                // results of our tools: "Proposal AI3 ..." (js/mcp.js) → a proposal event (once per id) for the chat's chip
                if (j.TryGetProperty("message", out var um) && um.TryGetProperty("content", out var ucs) && ucs.ValueKind == JsonValueKind.Array)
                    foreach (var c in ucs.EnumerateArray())
                    {
                        if (Str(c, "type") != "tool_result" || Str(c, "tool_use_id") is not { } id || !_toolNames.TryGetValue(id, out var tn)) continue;
                        if (tn is not ("sa_apply" or "sa_new" or "sa_scenarios")) continue;
                        if (c.TryGetProperty("is_error", out var te) && te.ValueKind == JsonValueKind.True) continue;
                        var mt = ProposalRx.Match(ResultText(c));
                        if (!mt.Success) continue;
                        var pid = mt.Groups[1].Value;
                        string? ops = mt.Groups[2].Success ? mt.Groups[2].Value + " ops" : null;
                        // new id, or a later sa_apply on it changes the op count (sa_new says none): the chip is updated
                        bool known = _proposals.TryGetValue(pid, out var old);
                        if (!known || (ops != null && ops != old))
                        {
                            _proposals[pid] = ops ?? old;
                            yield return new AiEvent("proposal", Id: pid, Name: tn, Summary: ops ?? old);
                        }
                    }
                break;
            case "rate_limit_event":
                if (j.TryGetProperty("rate_limit_info", out var rl) && Str(rl, "status") is { } st && st == "rejected")
                    _limit = "Usage limit of your Claude plan reached" + (rl.TryGetProperty("resetsAt", out var ra) && ra.TryGetInt64(out var sec)
                        ? $" (resets {DateTimeOffset.FromUnixTimeSeconds(sec).ToLocalTime():yyyy-MM-dd HH:mm})." : ".");
                break;
            case "result":
                SawResult = true;
                SessionId = Str(j, "session_id") ?? SessionId;
                bool err = j.TryGetProperty("is_error", out var ie) && ie.ValueKind == JsonValueKind.True;
                string text = Str(j, "result") ?? "";
                if (err || Str(j, "subtype") is { } sub && sub != "success")
                {
                    Failed = true;
                    if (text.Length == 0 && j.TryGetProperty("errors", out var es) && es.ValueKind == JsonValueKind.Array)
                        text = string.Join("; ", es.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.String ? e.GetString() : e.ToString()));
                    yield return ErrorOf(text);
                }
                else if (!SawText && text.Length > 0) { SawText = true; yield return AiEvent.Delta(text); }
                yield return AiEvent.Done(SessionId, j.TryGetProperty("total_cost_usd", out var cost) && cost.TryGetDouble(out var cv) ? cv : null);
                break;
        }
    }

    // Claude Code's own words are kept (usage limit, login hints); only the code is ours.
    AiEvent ErrorOf(string text)
    {
        if (_limit != null) return AiEvent.Error("limit", text.Length > 0 ? text : _limit);
        var low = text.ToLowerInvariant();
        if (low.Contains("/login") || low.Contains("not logged in") || low.Contains("invalid api key") || low.Contains("oauth"))
            return AiEvent.Error("not-signed-in", "Claude Code is not signed in: " + text);
        if (low.Contains("usage limit") || low.Contains("rate limit")) return AiEvent.Error("limit", text);
        if (low.Contains("no conversation found")) return AiEvent.Error("resume-failed", text);
        return AiEvent.Error("failed", text.Length > 0 ? text : "Claude Code stopped with an error.");
    }

    // tool_result content: a string, or [{ type: "text", text }]
    static string ResultText(JsonElement c)
    {
        if (!c.TryGetProperty("content", out var v)) return "";
        if (v.ValueKind == JsonValueKind.String) return v.GetString() ?? "";
        if (v.ValueKind != JsonValueKind.Array) return "";
        return string.Join("\n", v.EnumerateArray().Where(x => Str(x, "type") == "text").Select(x => Str(x, "text")));
    }

    // One short line from a tool's input: the item / fn names it touches, nothing long
    static string? Summary(JsonElement inp)
    {
        if (inp.ValueKind != JsonValueKind.Object) return null;
        var parts = new List<string>();
        foreach (var k in new[] { "item", "uri", "file", "name", "id" })
            if (Str(inp, k) is { Length: > 0 and < 80 } v) parts.Add($"{k} {v}");
        if (inp.TryGetProperty("ops", out var ops) && ops.ValueKind == JsonValueKind.Array) parts.Add($"{ops.GetArrayLength()} changes");
        return parts.Count == 0 ? null : string.Join(", ", parts);
    }

    static string? Str(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}

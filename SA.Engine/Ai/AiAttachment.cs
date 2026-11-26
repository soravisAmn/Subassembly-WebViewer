// Round 11b: chat attachment metadata. Moved here from SA.Server/Ai/AiCore.cs in round 12 because ChatFiles (engine)
// cleans attachment names with it. Unchanged.

namespace SA.Ai;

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

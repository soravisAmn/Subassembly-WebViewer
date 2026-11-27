// Round 13: "is this PC ready?" — the setup check of the desktop app (ไฟล์ › Setup check…, first run of Subassembly Drawer).
// Pure: takes what C3DVersions found and the installed .NET SDK versions, returns one row per Civil 3D version with what is
// missing and where to get it. Never installs or downloads anything (the page shows a link).
// Drawing and creating .cs need none of this; only Build does (dotnet build against the user's own Civil 3D).

namespace SA.Build;

public sealed record SetupRow(int Year, bool Installed, string? Folder, string Tfm, int SdkMajor, bool SdkOk, string? Problem, string? Download);

public sealed record SetupReport(IReadOnlyList<SetupRow> Civil3D, IReadOnlyList<string> Sdks, bool AnyCivil3D, bool BuildReady, string? Summary);

public static class SetupCheck
{
    // official download page of an SDK major version (a link only)
    public static string SdkDownload(int major) => $"https://dotnet.microsoft.com/download/dotnet/{major}.0";

    public static int Major(string sdkVersion) =>
        int.TryParse(sdkVersion.Split('.')[0], out var m) ? m : 0;

    public static SetupReport Build(IEnumerable<C3DInstall> installs, IReadOnlyList<string> sdkVersions)
    {
        var majors = sdkVersions.Select(Major).Where(m => m > 0).ToHashSet();
        var rows = new List<SetupRow>();
        foreach (var i in installs.OrderBy(i => i.Year))
        {
            int major = C3DVersions.TfmMajor(i.Tfm);
            if (!i.Installed) { rows.Add(new(i.Year, false, null, i.Tfm, major, false, null, null)); continue; }
            if (major == 0)   // net48: Civil 3D 2024 and older
            {
                rows.Add(new(i.Year, true, i.Path, i.Tfm, 0, false, $"Civil 3D {i.Year} runs on .NET Framework: not supported (2025 or newer).", null));
                continue;
            }
            bool ok = majors.Any(m => m >= major);
            rows.Add(new(i.Year, true, i.Path, i.Tfm, major, ok,
                ok ? null : $"Build for Civil 3D {i.Year} needs the .NET {major} SDK (or newer). Install it, then restart the app.",
                ok ? null : SdkDownload(major)));
        }
        var installed = rows.Where(r => r.Installed && r.SdkMajor > 0).ToList();
        bool any = installed.Count > 0, ready = installed.Any(r => r.SdkOk);
        string? summary = !any ? "Civil 3D 2025, 2026 or 2027 was not found. If it is installed elsewhere, choose its install folder (the AutoCAD 20xx folder)."
            : !ready ? "Civil 3D was found, but the .NET SDK that Build needs is missing."
            : null;
        return new SetupReport(rows, sdkVersions, any, ready, summary);
    }
}

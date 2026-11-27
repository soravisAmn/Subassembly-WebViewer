// Round 7 M4: Source package = a zip for someone with Civil 3D (the user may have none): the .cs files, a .csproj (same
// settings as Build), build.bat (finds the Civil 3D install, picks the TFM from its year, runs dotnet build, prints a short
// summary), the .atc + icons, report.md and README.txt (Thai). Never any Autodesk DLL.
// Civil 3D needs the full DLL path in the .atc, and only build.bat knows where the zip was unpacked: the tools catalog is
// shipped as <DLL>_tools.atc.template / <DLL>_palette.atc.template with DllPathToken, and build.bat writes both after a
// successful build.
//   <project folder>\build\<DLL>\<DLL>-source.zip   (staging folder build\<DLL>\source\ is rebuilt every time)

using System.IO.Compression;
using System.Security;
using System.Text;

namespace SA.Build;

public record SourceResult(bool Ok, string? Zip, List<BuildIssue> Issues, List<BuildIssue> Warnings, string? Report);

public partial class BuildEngine
{
    public const string DllPathToken = "__SA_DLL_PATH__";

    public SourceResult SourcePackage(BuildRequest req)
    {
        var plan = Plan(req);
        if (!plan.Ok) return new SourceResult(false, null, plan.Issues, new(), null);
        var proj = ProjectPath(req.Project)!;
        var files = plan.Files.Select(Full).ToList();
        var years = (req.Years ?? Array.Empty<int>()).ToList();
        var tfm = C3DVersions.FallbackTfm(years.Count > 0 ? years.Max() : C3DVersions.Supported[^1]);

        lock (Gate)
        {
            var check = Check(new CheckRequest(req.Project, plan.DllName, req.Years, req.Files, req.Scenarios));
            var cat = MakeCatalog(plan.DllName, plan.Classes, files, DllPathToken);
            var root = Path.Combine(Path.GetDirectoryName(BuildPaths.OutputDir(proj, plan.DllName, 0))!);
            var stage = Path.Combine(root, "source");
            if (Directory.Exists(stage)) Directory.Delete(stage, true);
            Directory.CreateDirectory(stage);

            foreach (var f in files) File.Copy(f, Path.Combine(stage, Path.GetFileName(f)));
            File.WriteAllText(Path.Combine(stage, plan.DllName + ".csproj"), CsprojWriter.GeneratePortable(plan.DllName, tfm, plan.Files));
            File.WriteAllText(Path.Combine(stage, "build.bat"), BuildBat(plan.DllName), new UTF8Encoding(false));
            WriteCatalog(stage, plan.DllName, cat);
            foreach (var atc in new[] { AtcWriter.CategoryFile(plan.DllName), AtcWriter.PaletteFile(plan.DllName) })
            {
                var t = Path.Combine(stage, atc);
                File.Move(t, t + ".template");
            }
            var report = ReportWriter.Build(new ReportData(plan.DllName, plan.Project, null, null, cat, check, plan.Classes, DateTime.Now,
                $"Source package: {plan.DllName}.dll (not built)"));
            File.WriteAllText(Path.Combine(stage, "report.md"), report);
            File.WriteAllText(Path.Combine(stage, "README.txt"), Readme(plan.DllName, plan.Classes), new UTF8Encoding(true));

            var zip = Path.Combine(root, plan.DllName + "-source.zip");
            if (File.Exists(zip)) File.Delete(zip);
            ZipFile.CreateFromDirectory(stage, zip, CompressionLevel.Optimal, false);
            return new SourceResult(true, zip, check.Issues.Select(i => new BuildIssue(i.Severity, i.File, i.Message)).ToList(), cat.Warnings, report);
        }
    }

    // Windows batch, UTF-8 (chcp 65001). C3DInstall may be set before running; otherwise the newest
    // "%ProgramFiles%\Autodesk\AutoCAD 20xx" that has C3D\AeccDbMgd.dll. 2027 and later -> net10.0-windows, else net8.0-windows.
    static string BuildBat(string dll)
    {
        var s = $$"""
@echo off
rem Builds {{dll}}.dll for Civil 3D from the .cs files in this folder (SA Drawing Studio source package).
rem Needs the .NET SDK (8 for Civil 3D 2025 / 2026, 10 for 2027). Civil 3D is found by itself;
rem to choose one: set C3DInstall=C:\Program Files\Autodesk\AutoCAD 2026\   then run build.bat
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"
if not defined C3DInstall (
  for /d %%D in ("%ProgramFiles%\Autodesk\AutoCAD 20*") do if exist "%%~D\C3D\AeccDbMgd.dll" set "C3DInstall=%%~D\"
)
if not defined C3DInstall (
  echo Civil 3D not found ^(AutoCAD 20xx\C3D\AeccDbMgd.dll^) - set C3DInstall yourself and run again
  exit /b 1
)
if not "%C3DInstall:~-1%"=="\" set "C3DInstall=%C3DInstall%\"
rem year = last 4 characters of the install folder name ("AutoCAD 2027"): 2027 and later run on .NET 10
for %%I in ("%C3DInstall:~0,-1%") do set "C3DName=%%~nxI"
set "C3DYear=%C3DName:~-4%"
set "TFM=net8.0-windows"
if %C3DYear% GEQ 2027 set "TFM=net10.0-windows"
echo Civil 3D: %C3DInstall%  (%TFM%)
rem C3DInstall reaches the .csproj as an environment variable (a path ending in \ breaks a -p: argument)
dotnet build "{{dll}}.csproj" -nologo -v q -consoleloggerparameters:NoSummary -nodeReuse:false -p:TargetFramework=%TFM% > build.log 2>&1
if not errorlevel 1 (
  rem Civil 3D needs the full DLL path in the .atc: write it into the tools catalog and the palette from the templates
  for %%A in ({{dll}}_tools.atc {{dll}}_palette.atc) do (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = [IO.File]::ReadAllText('%~dp0%%A.template'); [IO.File]::WriteAllText('%~dp0%%A', $t.Replace('{{DllPathToken}}', [Security.SecurityElement]::Escape('%~dp0{{dll}}.dll')), (New-Object Text.UTF8Encoding $false))"
    if errorlevel 1 (
      echo cannot write %%A
      exit /b 1
    )
  )
  echo OK: %~dp0{{dll}}.dll
  echo next: CONTENTBROWSER - Add Catalog - %~dp0{{dll}}.atc
  exit /b 0
)
findstr /c:"being used by another process" /c:"MSB3027" /c:"MSB3021" build.log >nul && (
  echo close Civil 3D first
  exit /b 1
)
echo FAILED:
findstr /r /c:": error " build.log
echo (full log: build.log)
exit /b 1
""";
        return s.Replace("\r\n", "\n").Replace("\n", "\r\n");
    }

    static string Readme(string dll, IReadOnlyList<ClassInfo> classes) => string.Join("\r\n", (string[])
    [
        $"{dll}: subassemblies for Civil 3D (source package from SA Drawing Studio)",
        "",
        "It holds the .cs files, the .csproj project, build.bat, the Tool Catalog (.atc + icons) and report.md; no Autodesk DLLs",
        "",
        "Steps (on a PC with Civil 3D 2025-2027):",
        "1. Install the .NET SDK: Civil 3D 2025 / 2026 use .NET 8, Civil 3D 2027 uses .NET 10 (https://dotnet.microsoft.com)",
        "2. Unzip into the folder you will really use, then add that folder as a Trusted Location of Civil 3D (Options → Files)",
        "3. Close Civil 3D and double-click build.bat (with several Civil 3D versions: set C3DInstall=C:\\Program Files\\Autodesk\\AutoCAD 2026\\ before running it)",
        $"4. You get {dll}.dll next to {dll}.atc (build.bat writes the full path of the DLL into {dll}_tools.atc; if you move the folder, run build.bat again). Open Civil 3D, type CONTENTBROWSER → Add Catalog → choose {dll}.atc",
        "5. Drag the tools onto a Tool Palette, then into an assembly",
        "",
        "Classes in the DLL:",
        .. classes.Select(c => "  " + c.FullName),
        "",
        "If the build fails, see build.log · if it says \"close Civil 3D first\", close Civil 3D and run it again",
        ""
    ]);
}

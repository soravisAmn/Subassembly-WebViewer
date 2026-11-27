# Architecture: layers, hosts, editions (round 12)

One repo, five projects. The shared part is a **library** that any host starts in a few lines, so the desktop app (round 13, "Subassembly Drawer", a separate folder) reuses the same server and UI as the web app the user runs today ("SA Drawing Studio").

```
SA.Core            geometry, ground, results (first approach; tests use it)
SA.Civil3DShim     simulator of the Civil 3D API (namespaces / names as the real DLLs)
SA.Engine          no ASP.NET: Drawing/ (DrawingSpec, SpecExpr, CodeGenerator), compile / run of .cs
                   (SubassemblyCompiler, Runner, Template, RunGuardRewriter, AssemblyService), Build/ (DLL, .atc,
                   report, source zip, Civil 3D detection, MachineSettings), Projects/ (file model, paths, registry,
                   pack), Ai/ChatFiles + AiAttachment (chat files are project files). Roslyn + LocalRoslynDir live here.
SA.Server          Razor class library: SaStudio.cs (AddSaStudio / UseSaStudio / endpoints), Projects/ProjectApi.cs,
                   Mcp/, Ai/ (chat API, Claude Code provider, history), Security/ApiGuard.cs, wwwroot/ (the whole UI)
SA.Web             the host the user runs: Program.cs (5 lines) + appsettings.json + launchSettings.json (port 5050)
SA.Tests           references SA.Server (gets SA.Engine); C# suites + JS suites under js/
```

Rules: the engine has no web dependency; the server has no `Program.cs`; a host is a few lines. Namespaces did not change when files moved (`SA.Drawing`, `SA.Build`, `SA.Projects`, `SA.Ai`, `SA.Mcp`, `SA.Security`); the host API is in `SA.Hosting`.

## UI files

`SA.Server/wwwroot` is served as **static web assets** at the site root (`StaticWebAssetBasePath = /`), so no URL in `index.html` or the JS changed.

- Development (`run-viewer.bat` = `dotnet watch --project SA.Web`): files are read from `SA.Server/wwwroot` directly. Edit a JS / CSS / HTML file and press Ctrl+F5: no rebuild, no restart. **Adding a new file** while `dotnet watch` runs crashes `dotnet watch` on SDK 10.0.401 (it did before round 12 too): restart `run-viewer.bat`.
- Any other environment (the desktop app runs its exe, not `dotnet run`): `AddSaStudio` calls `UseStaticWebAssets()`, which reads `<host>.staticwebassets.runtime.json` next to the exe. A published app (round 15 installer) gets the files copied into its own `wwwroot`.
- `ApiGuard` reads `index.html` through `WebRootFileProvider` (a composite of the host's web root and the static web assets) and serves it with the token meta and the edition meta.

## Writing a host

```csharp
using SA.Hosting;

var builder = WebApplication.CreateBuilder(args);
builder.AddSaStudio(o =>                       // every option may be left out: SA.Web sets none
{
    o.Edition = Edition.Desktop;               // unset = configuration "Edition" (--Edition=web), default desktop
    o.ProductName = SaStudio.ProductDesktop;   // "Subassembly Drawer"; default SaStudio.ProductWeb ("SA Drawing Studio")
    o.SubassemblyFolder = @"...";              // unset = configuration "SubassemblyFolder" (default "..") against the content root
    o.ProjectsFolder = @"...";                 // unset = configuration "ProjectsFolder" (used only when it exists)
    o.MachineDir = @"...";                     // unset = SA_STUDIO_MACHINE_DIR or %LOCALAPPDATA%\SA-Studio
});
var app = builder.Build();
app.UseSaStudio();                             // guard, MCP, static files, every endpoint; returns the page token
app.Run();                                     // the port is the host's business (launchSettings, --urls, UseUrls)
```

A host in another folder references the server by a relative path (decided in round 12, question 4):

```xml
<PropertyGroup><SaRepoDir Condition="'$(SaRepoDir)' == ''">..\Subassembly-WebViewer</SaRepoDir></PropertyGroup>
<ItemGroup><ProjectReference Include="$(SaRepoDir)\SA.Server\SA.Server.csproj" /></ItemGroup>
```

Proven by the round 12 smoke host `D:\test_cad\_host-smoke\` (not committed): Production environment, random port, `/`, `/api/info` and `/js/spec.js` served (`smoke-result.txt` there). The host is `Microsoft.NET.Sdk.Web`, net8.0, `RollForward Major` like `SA.Web`.

## Desktop app: Subassembly Drawer (round 13)

**Two repos.** The desktop app lives in `D:\test_cad\Subassembly-Drawer\` (its own git repo; `SaRepoDir` defaults to `..\Subassembly-WebViewer`). It holds **host code only** (window, process, dialogs, scripts, its docs). Shared code (`SA.Engine`, `SA.Server`, the UI) is changed and committed **in this repo**; the desktop repo picks it up through the relative `ProjectReference` and imports this repo's `Directory.Build.props` (one version number for both products).

- One process: single instance (per-user mutex + named pipe; a second start hands over its project path) → `SA.Server` in-process on `http://127.0.0.1:5151` (else a random port; IPv4 loopback only) with `Edition = Desktop`, `ProductName = "Subassembly Drawer"`, `MachineDir = %LOCALAPPDATA%\SubassemblyDrawer`, `NativeDialogs = true` → WinForms windows, one WebView2 each (shared environment, user data in `MachineDir\webview`).
- The page learns it runs in the shell from `js/host.js` (`window.saHost`, see [security.md](security.md) "Desktop bridge"): commands with `needs: "host"` (ไฟล์ › New window `Ctrl+N`, Copy diagnostics), native file / folder dialogs (`SaHost.fileDialog`), the close question (`saHost.hasUnsaved()`), fresh new windows. In a browser none of this exists and the page behaves as before.
- Shell side and its tests: `..\Subassembly-Drawer\docs\design.md`, `test-desktop.bat`, `tests-desktop\round13-checklist.md`. Design and milestone notes: `docs/prompts/prompt-13-design.md`.

## Setup check (round 13)

`GET /api/setup/check` (token-guarded; mapped only with the **build** feature, so the web edition answers 404) reads, never installs: Civil 3D versions found (`C3DVersions`, the `c3dInstall` setting included) with the target framework of each, the installed .NET SDKs (`dotnet --list-sdks`, `C3DVersions.SdkVersions()`), whether each found Civil 3D has a fitting SDK (2025 / 2026 → .NET 8, 2027 → .NET 10, an SDK of a higher major also builds) with a link to the official download page, and Claude Code's state and version when the AI feature is on (no message / plan: they may name the account). Pure part: `SA.Engine/Build/SetupCheck.cs`. `POST /api/setup/seen` sets the machine setting `setupSeen`. Page: `js/setup.js` (ไฟล์ › Setup check…, and once by itself on the first run **inside the desktop app only**, so `run-viewer.bat` users never get a surprise dialog).

## Editions and feature flags

| Edition | Build | AI chat | MCP (Claude Code / Desktop connect, proposals) | Browser (round 15) | Underlay (round 16) | Who |
|---|---|---|---|---|---|---|
| `desktop` (default) | on | on | on | on | on | `run-viewer.bat`, the desktop app |
| `web` | off | off | off | on | on | `run-viewer-web.bat` (`--Edition=web`), the later public web |

- **Browser** (round 15, `/api/browser/*`, palette `browser`) lists library folders through this server, which works in the desktop app and in the localhost web app, so it is on in both. A **public** web edition cannot read the user's folders: it will need another storage layer for libraries (upload / cloud folders) and then turns this flag off or replaces the endpoints.
- **Underlay** (round 16, `/api/underlay/*`, Reference tab, palette `underlay`, [underlay.md](underlay.md)) reads reference images from local files through this server: on in the desktop app and the localhost web app. A **public** web edition needs another storage layer (images uploaded with the project, or the File System Access API) and then turns this flag off or replaces the endpoints.
- `SaFeatures(Build, Ai, Mcp, Browser, Underlay)` comes from the edition (`SaFeatures.For`); only tests set it directly (`SaStudioOptions.Features`). The round 11 switch `Features:Ai=false` still turns the chat off in any edition (off wins).
- **Off means not mapped and not started.** Build off: no `BuildEngine`, no `/api/build/*` (Pack stays: it only zips files). AI off: no `ClaudeCodeProvider`, no `/api/ai/*`, no `chat-work` folder. MCP off: no MCP services, guard, `/mcp`, `/mcp-page`. Everything else (files, projects, settings, style, run of hand-written `.cs`, drawing → code) is the same in both editions.
- The page learns the edition from `<meta name="sa-edition">` in `index.html` (same fields as `/api/info`: `edition`, `features`, `appVersion`, `product`), read by `js/edition.js` before anything is drawn. No meta = desktop.
- `/api/info.appVersion` = `Version` in `Directory.Build.props` (one version for every project and host).

### Putting a new feature behind a flag

Step by step with the checks: project skill `sa-edition-flags` (`.claude/skills/sa-edition-flags/SKILL.md`). In short:

New features that need the user's PC (local files outside the project, running programs, Civil 3D, Claude Code) go behind a flag:

1. Server: if it fits an existing feature, register its services and map its endpoints inside that feature's `if` in `AddSaStudio` / `MapSaStudio` (`SA.Server/SaStudio.cs`). A new kind of feature: add a field to `SaFeatures` (on in desktop, off in web), to `/api/info.features` and to the edition meta (`EditionJson`).
2. Page: `needs: "<feature>"` on its commands in `js/commands.js` (hidden in ribbon, menus, keys, `?` table) and on its palette in `DockLayout.PALETTES` (`js/dock.js`). Code that runs at start for it checks `Edition.on("<feature>")` (as `js/mcp.js` and `js/chat.js` do).
3. Tests: a 404 case in `SA.Tests/EditionTests.cs` (web host) and a "still there" case (desktop host); `commands.test.js` lists the command among the hidden ones.

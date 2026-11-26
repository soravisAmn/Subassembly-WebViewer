# Round 12 design: split core / host + editions

Milestone 0 result (2026-11-27). Prompt: `prompt-12.md`. Hard rule: no behaviour change except the edition switch.

## 1. Baseline (`test-all.bat`, before any change)

Session start: `origin/main` = local `main` (ef64acb, round 11b). Pending: `CLAUDE.md` (status line points to round 12), `prompt-12.md` (new).

| Suite | Passed | Failed |
|---|---|---|
| C# (SA.Tests) | 299 | 0 |
| arc 19 · array 5 · attach 19 · auxiliary 11 · boundary 8 · bridge 3 · chat 14 · clip 6 · commands 22 · cond 16 | 123 | 0 |
| display 14 · dock 6 · evaluator 17 · extend 8 · history 6 · logic 22 · logicbatch 11 · logicops 16 · logictext 5 · loop 13 | 118 | 0 |
| notes 17 · offset 13 · ops 9 · polygon 12 · project 7 · proposal 5 · rockpitching 4 · rot 15 · round5bdemo 4 · round5demo 4 | 90 | 0 |
| scenarios 8 · security 6 · select 6 · slope 10 · snap 17 · style 16 · track 14 · variables 6 · view 6 | 89 | 0 |
| **Total (1 C# + 39 JS suites)** | **719** | **0** |

Every milestone must give these counts or more (new tests only add). The per-suite numbers above are the reference.

## 2. File → project

Rule used: a file goes to `SA.Server` if it uses ASP.NET types (`HttpContext`, `IResult`, `WebApplication`, MCP SDK) **or** belongs to a feature that the edition switches off (AI, MCP). Everything else goes to `SA.Engine`. Namespaces stay.

| File (today in `SA.Web/`) | ASP.NET? | Target | Notes |
|---|---|---|---|
| `Drawing/DrawingSpec.cs`, `SpecExpr.cs`, `CodeGenerator.cs` | no | Engine | pure |
| `SubassemblyCompiler.cs`, `SubassemblyRunner.cs`, `SubassemblyTemplate.cs`, `RunGuardRewriter.cs` | no | Engine | Roslyn + shim |
| `AssemblyService.cs` (incl. `FileUtil`) | no | Engine | no split needed: it has no HTTP part |
| `Build/*` (12 files: engine, atc, csproj, report, source package, manifest, checks, icons, C3D versions, class reader, paths, `MachineSettings`) | no | Engine | `ClassReader` uses Roslyn |
| `Projects/ProjectFile.cs`, `ProjectPaths.cs`, `ProjectRegistry.cs`, `ProjectPack.cs` | no | Engine | |
| `Ai/ChatFiles.cs` | no | **Engine** | `ProjectPack` (engine) calls `SA.Ai.ChatFiles.List/FolderOf`; it is project-file logic. Namespace stays `SA.Ai` |
| `Projects/ProjectApi.cs` (`ProjectHttp`) | yes | Server, **whole file** | Its logic methods (`Open`, `New`, `Save`, `StyleRead`, …) already return plain objects and tests call them directly; splitting would rename a class for no gain. Smallest edit = no split |
| `Ai/AiCore.cs`, `AiApi.cs`, `ChatHistory.cs`, `ClaudeCodeProvider.cs`, `KillOnCloseJob.cs` | partly | Server | AI feature (switched off in web) |
| `Mcp/McpHost.cs` + `sa_guide.md`, `edit_logic.md` (embedded) | yes | Server | MCP feature |
| `Security/ApiGuard.cs` | yes | Server | |
| `Program.cs` endpoints + local helpers (`FolderFile`, `Mtime`, `ReadShared`), request records, `HotReloadTracker` | yes | Server | becomes `MapSaStudio` groups; `HotReloadTracker` + its `MetadataUpdateHandler` attribute move with it (feeds `/api/info.buildId`) |
| `wwwroot/` (`index.html`, `css/`, `js/`, `lib/`, 1.8 MB) | — | Server (RCL static web assets) | see §5 |
| `appsettings.json`, `Properties/launchSettings.json`, a new ~10-line `Program.cs` | — | stays in `SA.Web` | |

Project references after the split: `SA.Engine` → `SA.Civil3DShim` (+ Roslyn); `SA.Server` → `SA.Engine` (+ `ModelContextProtocol.AspNetCore`, ASP.NET framework); `SA.Web` → `SA.Server`; `SA.Tests` → `SA.Server` (gets the engine transitively). `SA.Core` keeps being pulled in as today.

### Coupling found (must be handled in M2 / M3, no logic redesign)

1. **Machine folder comes from `BuildEngine`.** Project endpoints (`/api/fs/list`, `/api/project/*`, `/api/settings`) and the AI provider read `eng.MachineDir`. In the web edition `BuildEngine` is not registered, so `MachineDir` must come from the host options (`SaStudioOptions.MachineDir`, default `BuildPaths.DefaultMachineDir()`, same value as today). `BuildEngine` gets it from the same option.
2. **`ProjectRegistry` is built with the MCP `PageHub`** (`reg.SocketHandles = hub.Handles; hub.Focused = reg.Focused`). In the web edition there is no `PageHub`: the registry is created without it (`SocketHandles` is already nullable, so behaviour is "no socket handles").
3. **MCP tool `sa_build_check` asks the container for `BuildEngine`** and already answers "Build is not available" when missing. No change; in web MCP is off anyway.
4. **`/api/build/source`** (source zip, no compile) lives under `/api/build`. Proposed: it goes off with Build (question 8).
5. **Pack** (`/api/project/pack`, `includeBuild`) only zips an existing `build\` folder: it stays on in both editions, as decided. No other project endpoint is build-related.
6. **`SecurityTests` reads `SA.Web/Program.cs` as text** to check that the guard is registered before the static files. After M2 it reads the file that holds `UseSaStudio` instead (same assertion, new path).
7. `CodeGenerator` emits comments that mention `wwwroot/js/spec.js` into generated `.cs` files. They are **left unchanged** so generated output stays byte-identical (the relative name is still true under `SA.Server/wwwroot`).

## 3. Path references to fix (M1 / M2)

`SA.Web` appears in 69 files outside `docs/prompts/` and `docs/ideas/` (history, left alone):

| Where | Files | What changes |
|---|---|---|
| JS tests | 36 files in `SA.Tests/js/*.test.js` + `eval-cli.js` | `path.join(__dirname, "../../SA.Web/wwwroot/js", f)` → `SA.Server/wwwroot/js`. Proposed: one shared helper `SA.Tests/js/paths.js` exporting the UI folder, so the next move is one line (path change only, no test logic change) |
| `SA.Tests/gen-logic-doc.js` | 1 | UI folder path |
| `SA.Tests/*.cs` | `SA.Tests.csproj` (project reference), `SecurityTests.cs` (reads `Program.cs`), comment headers in `BuildTests`, `ChatFilesTests`, `ChatHistoryTests`, `DrawingTests`, `ProjectTests` | reference → `SA.Server`; comments |
| UI comments | `wwwroot/js/attach.js`, `build.js`, `chat.js`, `expr.js`, `mcp.js` | comment paths |
| Launchers | `run-viewer.bat` (`dotnet watch --project SA.Web` — **stays**, host is still `SA.Web`), `.claude/launch.json` (3 configs, `--project SA.Web` — stays), `SA.Web/Properties/launchSettings.json` (stays) | nothing, or comments only |
| Solution | `SubassemblyViewer.sln` | add `SA.Core`, `SA.Engine`, `SA.Server`, `SA.Tests` |
| Docs | `CLAUDE.md` (2), `docs/ai-chat.md` (8), `history.md` (4), `display.md` (2), `projects.md` (2), `build.md`, `connect-claude.md`, `overview.md`, `security.md`, `viewer.md` (1 each); `README.md` checked in M2 | new paths |
| Skills | `.claude/skills/sa-spec-change` (5), `sa-add-command` (1), `sa-civil3d-parity` (1) | new paths |
| Code comments | `Program.cs` header, `CodeGenerator.cs` / `DrawingSpec.cs` / `SpecExpr.cs` (`wwwroot/js/...` relative; kept, see §2 item 7) | header only |
| `build-c3d.bat`, `tests-civil3d/*` | no `SA.Web` path (only `wwwroot/js/spec.js` inside generated demo `.cs` files) | nothing |

## 4. Where the code touches the disk (for the later public-web round)

| Area | Files | Reads / writes |
|---|---|---|
| Project folder browsing | `ProjectApi.List` | `DriveInfo.GetDrives`, `DirectoryInfo.EnumerateDirectories/EnumerateFiles` on any path the page sends |
| Project open / new / save / save-as / relink | `ProjectApi`, `ProjectFile`, `ProjectRegistry` | read/write `*.assembly.json`, create folders, copy `*.chat.json` + `.chat-files\` on Save as |
| Style files | `ProjectApi.StyleRead/StyleSave` | read/write `*.style.json` |
| Subassembly sources | `Program.cs` (`/api/files`, `/api/source`, `/api/save`, `/api/new`, `/api/assembly-file`, `/api/drawing/*`), `AssemblyService` (`FileUtil.ReadShared/WriteText`, temp-file + move) | list/read/write `*.cs`, `*.assembly.json` in the project folder |
| Pack | `ProjectPack` | reads project files, `build\`, chat files; writes a zip (temp + move) |
| Chat | `ChatHistory`, `ChatFiles` | `{name}.chat.json`, `{name}.chat-files\` (write, copy, delete, prune) |
| AI provider | `ClaudeCodeProvider` | `%LOCALAPPDATA%\SA-Studio\chat-work\` (MCP config file), runs `claude` |
| Build | `BuildEngine`, `CsprojWriter`, `AtcWriter`, `ReportWriter`, `BuildManifest`, `SourcePackage`, `IconRenderer` | `build\<DLL>\<year>\` next to the project, Copy-to folder, runs `dotnet build` |
| Machine settings | `MachineSettings`, `BuildPaths.DefaultMachineDir` | `%LOCALAPPDATA%\SA-Studio\settings.json`, `scratch\` (or `SA_STUDIO_MACHINE_DIR`) |
| Civil 3D detection | `C3DVersions` | `Program Files\Autodesk\…`, runs `dotnet --list-sdks` |
| Compiler | `SubassemblyCompiler` | reads the .NET runtime folder DLLs + shim DLL (in memory compile, nothing written) |

For the web round (File System Access API) the page would own every row in the first five lines; the server parts become pure functions (parse / serialize / generate / validate) that already exist in `ProjectFile`, `CodeGenerator`, `DrawingSpec`. Estimate: the HTTP endpoints in `Program.cs` + `ProjectApi` are the only callers that do I/O around those functions, so an `IProjectStore` would wrap ~20 call sites in 4 files (`Program.cs`, `ProjectApi.cs`, `ProjectPack.cs`, `AssemblyService.cs`).

**Switching off hand-written `.cs` compile / run** (not this round): the entry points are `/api/run` and `/api/assembly` (via `AssemblyService.Run` → `SubassemblyCompiler.Compile` → `SubassemblyRunner.Run`). Generated-only previews also compile (`ItemResult.Generated`), so a web edition would either (a) refuse items whose source is not inside a valid SA-DRAWING block that matches its `sa-spec` (regenerate on the server from the spec, never compile user text), or (b) drop server preview entirely and rely on the JS evaluator. (a) is a gate in `AssemblyService.Run` plus a `features.run` flag; it still runs generated code, which is safe only because the generator is ours. Estimate: one feature flag, one gate, tests — a small item for the web-security round.

## 5. `LocalRoslynDir`

- Defined only in `SA.Web.csproj`, never set anywhere (no script, no doc, no `Directory.Build.*`, since the first commit). It is meant for an offline machine: `dotnet build -p:LocalRoslynDir=<folder with the two Roslyn DLLs>` uses those DLLs instead of the NuGet package.
- **It is broken today:** since round 6 the `ModelContextProtocol.AspNetCore` package and the embedded `Mcp\*.md` sit in the same conditional group, so with `LocalRoslynDir` set the MCP package is missing and `McpHost.cs` does not compile.
- Proposal: the Roslyn condition moves to `SA.Engine.csproj` unchanged (package vs. local DLLs); the MCP package and embedded files go to `SA.Server.csproj` **unconditionally**. Same switch, same meaning, and it compiles again. Nothing else reads it.

## 6. Spike: UI files in a Razor class library (outside the repo)

Throwaway projects in the session scratchpad: `SpikeUi` (`Microsoft.NET.Sdk.Razor`, net8.0, `StaticWebAssetBasePath=/`, `FrameworkReference Microsoft.AspNetCore.App`, `wwwroot/index.html`, `wwwroot/js/a.js`, an extension method that captures `app.Environment.WebRootFileProvider` exactly like `ApiGuard` and serves `index.html` with an injected meta, then `UseDefaultFiles` + `UseStaticFiles` with `no-cache`) and `SpikeHost` (`Microsoft.NET.Sdk.Web`, net8.0, `RollForward Major`, **no wwwroot of its own**, `builder.WebHost.UseStaticWebAssets()` when not Development). SDK 10.0.401, runtime ASP.NET 10.0.12.

| Requirement | Result |
|---|---|
| (a) `GetFileInfo("index.html")` through `WebRootFileProvider` | **pass** — provider is a `CompositeFileProvider`; `/` returns the page with the injected meta |
| (b) non-Development host | **pass** — `SpikeHost.exe` started from `bin\` with `ASPNETCORE_ENVIRONMENT=Production` (no `dotnet run`): `/`, `/js/a.js`, `/api/info` all served. Needs `UseStaticWebAssets()` (it reads `*.staticwebassets.runtime.json` from the build output). A published install (round 15) gets the files copied into its own `wwwroot` and needs nothing |
| (c) edit a JS file under the library, Ctrl+F5, no rebuild, under `dotnet watch` | **pass** — `a.js` changed `ONE` → `TWO`, next request served `TWO`, no rebuild / restart in the watch log. `index.html` edits are seen the same way |
| (d) `no-cache` | **pass** — `Cache-Control: no-cache` on `/js/a.js` |

Side finding (not caused by the split): **adding a new file** to `wwwroot` while `dotnet watch` runs crashes `dotnet watch` on SDK 10.0.401 (`HotReloadMSBuildWorkspace.cs line 158`). A control host with a plain `wwwroot` (today's layout) crashes the same way, so this already happens with `run-viewer.bat` today; the fix is to restart `run-viewer.bat` after adding a file. Editing existing files is fine.

Choice: **RCL with `StaticWebAssetBasePath=/`** (question 3). `AddSaStudio` calls `builder.WebHost.UseStaticWebAssets()` when the environment is not Development, so no host has to remember it.

## 7. Host API (proposal for M2 / M3)

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.AddSaStudio(o =>
{
    o.Edition = builder.Configuration.GetValue("Edition", Edition.Desktop);
    o.ProductName = "SA Drawing Studio";
    o.SubassemblyFolder = ...;   // today: ContentRoot + "SubassemblyFolder" (default "..")
    o.ProjectsFolder = ...;      // today: "ProjectsFolder" if it exists, else SubassemblyFolder
    // o.MachineDir defaults to BuildPaths.DefaultMachineDir() (SA_STUDIO_MACHINE_DIR or %LOCALAPPDATA%\SA-Studio)
});
var app = builder.Build();
app.UseSaStudio();   // guard, MCP guard, default + static files (no-cache), MapSaStudio (endpoints by feature)
app.Run();
```

`SaStudioOptions`: `Edition`, `ProductName`, `MachineDir`, `SubassemblyFolder`, `ProjectsFolder`, `Features` (derived from `Edition`, overridable only in tests; the old `Features:Ai` config still ANDs in). Port / URLs stay the host's business (`launchSettings.json`, `--urls`).

`Directory.Build.props` (root): `Version 0.12.0`, `Company`, `Product`, `Authors` only. `Nullable` / `ImplicitUsings` stay in each project because `SA.Core` and `SA.Civil3DShim` disable `Nullable`. `tests-civil3d/build/Round6.csproj` (the real Civil 3D DLL) also sits under the root and would inherit the props: it gets an empty `tests-civil3d/build/Directory.Build.props` that stops the import, so `SaRound6.dll` is unchanged.

## 8. Questions and answers

| # | Question | Decided |
|---|---|---|
| 1 | Project names | `SA.Engine`, `SA.Server`, host stays `SA.Web` |
| 2 | Namespaces | unchanged (only assemblies move) |
| 3 | UI files | RCL with `StaticWebAssetBasePath=/` (spike passed all four) |
| 4 | Desktop reference to the server | relative `ProjectReference` with `SaRepoDir` (default `..\Subassembly-WebViewer`); local NuGet feed in round 15 |
| 5 | Editions / features | `desktop` (default, all on) and `web`; features `build`, `ai`, `mcp`; off = not mapped (404) |
| 6 | Version + edition display | in the `?` dialog; `document.title` changes only in the web edition |
| 7 | `LocalRoslynDir` | same switch, condition moves to `SA.Engine`; MCP package unconditional in `SA.Server` (fixes the build with the switch set) |
| 8 | `/api/build/source` (source zip, no compile) in the web edition | off with the rest of `/api/build/*` this round; revisit as a browser download in the web round |

User answer (2026-11-27): "as proposed" for all eight. The "Decided" column is final for round 12.

## 9. M1 result (2026-11-27)

- `Directory.Build.props` (root: `Version` 0.12.0, `Company`, `Authors`, `Product`); empty `tests-civil3d/build/Directory.Build.props` stops it for `SaRound6.dll`.
- `SA.Engine` created; `git mv` of `Drawing/`, `Build/`, the compile / run files, `AssemblyService.cs`, `Projects/ProjectFile|ProjectPaths|ProjectRegistry|ProjectPack.cs`, `Ai/ChatFiles.cs`. One extra move found by the compiler: the `AiAttachment` record (used by `ChatFiles` to clean names) left `SA.Web/Ai/AiCore.cs` for `SA.Engine/Ai/AiAttachment.cs`, unchanged.
- `SA.Web.csproj` references `SA.Engine`; Roslyn (with `LocalRoslynDir`) is in `SA.Engine.csproj`; the MCP package and embedded `Mcp\*.md` are unconditional in `SA.Web.csproj`.
- `SubassemblyViewer.sln` lists `SA.Web`, `SA.Civil3DShim`, `SA.Core`, `SA.Engine`, `SA.Tests`; the whole solution builds with 0 warnings.
- Path references to moved files fixed in `CLAUDE.md`, skills, `docs/ai-chat.md`, `build.md`, `display.md`, `history.md`, test and UI comments.
- `test-all.bat`: 719 passed, 0 failed (= baseline). Scratch server (`.claude/launch.json` `viewer-12`, scratch machine folder): page loads without console errors, `/api/run` compiles and runs a fixture, a scratch project with that fixture **builds a real DLL for Civil 3D 2027** (`.dll`, `.atc`, report).

## 10. M2 result (2026-11-27)

- `SA.Server` (Razor class library, `StaticWebAssetBasePath=/`, ASP.NET framework reference, MCP package, embedded `Mcp\*.md`, the implicit usings of `Microsoft.NET.Sdk.Web` listed as `<Using>` items). `git mv` of `Ai/`, `Mcp/`, `Security/`, `Projects/ProjectApi.cs`, `wwwroot/`, and `Program.cs` → `SA.Server/SaStudio.cs`.
- `SaStudio.cs` (namespace `SA.Hosting`): `AddSaStudio(builder, options)` (services, JSON options, folders, `UseStaticWebAssets()` outside Development), `UseSaStudio(app)` (project API, guard, MCP guard, `/mcp`, default + static files with `no-cache`, endpoints; returns the page token) and the endpoint groups info / files / assembly / run / source / drawing / build / ai. Endpoint bodies copied unchanged; `HotReloadTracker` moved with them. `SaStudioOptions`: `SubassemblyFolder`, `ProjectsFolder` (unset = read from configuration as before). `Edition` / `ProductName` / `MachineDir` come in M3.
- `SA.Web` = `Program.cs` (5 lines of code) + `appsettings.json` + `launchSettings.json`. `SA.Tests` references `SA.Server`.
- Paths: `SA.Web/wwwroot` → `SA.Server/wwwroot` in 36 JS tests, `eval-cli.js`, `gen-logic-doc.js` (plain replace; the shared helper proposed in §3 was not needed), docs, skills, `CLAUDE.md`; `SecurityTests` reads `SA.Server/SaStudio.cs` for the guard-order check (same assertion).
- `test-all.bat`: 719 passed, 0 failed (= baseline). Scratch server without a launch profile (Production environment, so the static-web-assets path for a non-Development host): page, token, `no-cache`, `/api/ai/status`, `/mcp`, `/mcp-page` WebSocket all answer; a real Civil 3D 2027 build succeeds. `dotnet watch` (Development, like `run-viewer.bat`): editing `SA.Server/wwwroot/js/expr.js` is served on the next request, watch log "Static asset changes applied", no restart.

## 11. M3 result (2026-11-27)

- Server (`SA.Server/SaStudio.cs`): `enum Edition { Desktop, Web }`, `record SaFeatures(Build, Ai, Mcp)` (from the edition; tests may set it), `SaStudioOptions.Edition` (unset = configuration `Edition`, e.g. `--Edition=web`; default desktop), `ProductName` (`SaStudio.ProductWeb` / `ProductDesktop`), `MachineDir`, `Features`. The old `Features:Ai` still ANDs in. `StudioInfo` holds what the server is.
- Off = not mapped and not started: no `BuildEngine` (Build off), no MCP services / guard / `/mcp` / `/mcp-page` (MCP off), no `ClaudeCodeProvider` / `/api/ai/*` (AI off). Project endpoints now read the machine folder from a `MachineFolder` service (was `BuildEngine.MachineDir`, same folder); `ProjectRegistry` links the MCP page hub only when it exists.
- `/api/info` gains `edition`, `features { build, ai, mcp }`, `appVersion` (0.12.0 from `Directory.Build.props`), `product`; old fields unchanged.
- **Page:** instead of a first `/api/info` request, `index.html` carries `<meta name="sa-edition">` with the same fields (served by `ApiGuard` right after the token meta), so the ribbon is built hidden-correct on the first paint (no flash of Build / AI in the web edition, no extra request). `js/edition.js` reads it (no meta = desktop, all on). `needs` on `build` (build), `ai.chat`, `pal.chat` (ai), `ai.open`, `pal.ai`, `ai.connect`, the Claude status widget (mcp). `Commands.ribbon()` / `fileMenu()` / `quick()` / `helpRows()` / `forKey()` drop hidden commands, empty panels and empty tabs (the AI tab goes in web). `Chat` is null without AI; the page opens no `/mcp-page` socket without MCP. `DockLayout.allowed` / `hiddenIn`: hidden palettes are never added, and a saved layout that has them restores and then closes them.
- Version + edition at the end of the `?` dialog (`t("help.version")`); the tab title says "(web edition)" only in the web edition (`Edition.title()`, also used by `project.js`).
- `run-viewer-web.bat`: `dotnet watch --project SA.Web -- --Edition=web` (same port 5050).
- Tests: `EditionTests.cs` (12), `commands.test.js` +4, `dock.test.js` +2; `SecurityTests` guard-order check looks for `UseSaApiGuard(app` (the call now passes the meta). `test-all.bat`: 737 passed, 0 failed (baseline 719 + 18 new).
- Live check (scratch folders): web edition — no Build / Chat / AI tab / Claude connect anywhere, Chat palette from a saved layout closed, no console errors, `/api/ai/status`, `/api/build/versions`, `/mcp`, `/mcp-page` → 404, `?` shows "SA Drawing Studio 0.12.0 · web edition …". Desktop edition (dotnet watch, Development) — AI tab, Build, Chat, palettes, `/mcp-page` socket as before, title unchanged.
- Note: both editions on port 5050 share the browser's saved palette layout; after using the web edition, the desktop edition may open without the Chat / AI palettes (View › Palettes or Reset layout brings them back).

## 12. M4 result (2026-11-27)

- Smoke host outside the repo, left in place: `D:/test_cad/_host-smoke/` (`HostSmoke.csproj` with `SaRepoDir` default `..\Subassembly-WebViewer`, `Program.cs`, `smoke-result.txt`). Built exe run in Production on a random port, product `Subassembly Drawer`: `/` (token + edition meta), `/api/info` (desktop, 0.12.0, product), `/js/spec.js` (200, `no-cache`) all ok. So round 13 can start the server from its own folder.
- `docs/architecture.md` (layers, UI files, a host in ~10 lines, cross-folder reference, editions, how to put a new feature behind a flag). `docs/overview.md`, `README.md`, `docs/history.md`, `docs/testing.md` updated; `docs/security.md` got the edition meta in M3. `CLAUDE.md`: layout line, feature-flag rule, status, plan.
- `prompt-12.md` moved to `docs/prompts/`.
- Project skill `sa-edition-flags` created at the user's request (`.claude/skills/sa-edition-flags/SKILL.md`); proposal was for "a new feature that needs the PC": add the `SaFeatures` field or reuse one, gate services / endpoints in `SaStudio.cs`, `needs` on commands and palettes, `Edition.on` for start-up code, `EditionTests` 404 + desktop cases, docs. Today the same text is in `docs/architecture.md` and the `sa-add-command` skill points there.

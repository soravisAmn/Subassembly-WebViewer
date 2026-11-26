# Round 12: Split core / host + editions — no behaviour change

> How to use: tell Claude Code "Read CLAUDE.md and prompt-12.md, then do Milestone 0".
> One milestone at a time; stop after each so the user can check. Report to the user **in Thai, briefly** (what changed / how to check / what is not done).

## 0. Context

- Read `CLAUDE.md` first, then `docs/ideas/IDEA#2.md` sections 1, 2 and 6 only. Rounds 7–11b are done. This round is the **structural** step of the master plan: today almost everything lives in one ASP.NET project, `SA.Web` (server + generator + compiler + build + projects + AI + MCP + the whole UI in `wwwroot`). Round 13 builds a **second app, "Subassembly Drawer" (desktop)**, in a **separate folder outside this repo** that must reuse the same server and UI. So the shared part has to become a **library** that two thin hosts can start.
- **Hard rule of the round: no behaviour change.** Every feature, endpoint, route, file format, shortcut and Thai / English text stays exactly as it is. `test-all.bat` must give the same results before and after each milestone. The **only** new behaviour is the edition switch (section 3).
- Do the split with **`git mv`** (history and blame survive) and **keep namespaces** (`SA.Build`, `SA.Projects`, `SA.Ai`, …): only *assembly boundaries* move. One milestone = one commit-sized step that builds and passes all tests. Never mix moving files with changing logic.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | One repo, three layers: **`SA.Engine`** (library: no ASP.NET), **`SA.Server`** (library: endpoints, MCP, AI, security, the UI files), **`SA.Web`** (thin host: `Program.cs` + settings). `SA.Core` and `SA.Civil3DShim` stay as they are. The desktop host (round 13) will be a separate folder that references `SA.Server` by relative path |
| 2 | **Editions**: `desktop` (everything on; also what `run-viewer.bat` runs, so the user's daily use does not change) and `web` (restricted: no Build, no AI chat, no MCP). Chosen by the host through options / `appsettings` (`Edition`). The UI hides what the server says is off, and **the server really refuses it** (endpoint not mapped → 404) |
| 3 | The user's browser app on `http://localhost:5050` keeps working exactly as today |
| 4 | **No `IProjectStore` this round.** Project file access stays as it is; M0 only **lists where the code touches the disk**, so the later public-web round (File System Access API in Chrome / Edge, decided) can be estimated. Hand-written `.cs` compile / run is **not** switched off this round either (a later web-security item), but M0 lists what it would take |
| 5 | A single version number for all hosts (`Directory.Build.props`), shown by `/api/info`; both product names are known to the code (`Subassembly Drawer`, `SA Drawing Studio`) so installers and window titles can use them |

### Current state (checked in code)

| Item | What |
|---|---|
| `SubassemblyViewer.sln` | lists only `SA.Web` and `SA.Civil3DShim`; `SA.Core` and `SA.Tests` are built by project reference |
| `SA.Web/SA.Web.csproj` | `Microsoft.NET.Sdk.Web`, net8.0, `RollForward Major`; references `SA.Civil3DShim`; packages Roslyn 4.8.0 (or `LocalRoslynDir`) and `ModelContextProtocol.AspNetCore` 2.4.0; embeds `Mcp\*.md` |
| `SA.Web/Program.cs` | 455 lines of top-level minimal-API code: all `/api/*` endpoints inline, then `MapSaMcp`, `MapAiApi`, `MapChatHistory` (round 11: `Features:Ai`), static files with `no-cache` |
| `SA.Web/Drawing/` | `DrawingSpec`, `SpecExpr`, `CodeGenerator` (~1.7k lines): pure logic |
| `SA.Web/Build/` | build engine, `.atc`, csproj writer, report, source package, Civil 3D version detection, `MachineSettings` (`%LOCALAPPDATA%\SA-Studio\settings.json`) |
| `SA.Web/Projects/` | `ProjectFile`, `ProjectPaths`, `ProjectRegistry`, `ProjectPack`, `ProjectApi` (HTTP part) |
| `SA.Web/Ai/` | `AiCore` (provider interface, `Features`), `ClaudeCodeProvider`, `AiApi`, `ChatHistory`, `ChatFiles`, `KillOnCloseJob` |
| `SA.Web/Mcp/` | `McpHost` (tools, `PageHub` WebSocket relay, guard), `sa_guide.md`, `edit_logic.md` (embedded) |
| `SA.Web/Security/ApiGuard.cs` | Host / Origin check + `X-SA-Token`; **serves `index.html` with the token injected, reading it through `IWebHostEnvironment` (`web.GetFileInfo("index.html")`)** — this must keep working when the UI files move |
| `SA.Web/SubassemblyCompiler.cs`, `SubassemblyRunner.cs`, `SubassemblyTemplate.cs`, `RunGuardRewriter.cs`, `AssemblyService.cs` | compile / run user `.cs` with Roslyn + the shim (preview of hand-written files) |
| `SA.Web/wwwroot` | `index.html`, `css/`, `js/` (~30 files), `lib/` (dockview etc.), 1.8 MB |
| `run-viewer.bat` | `dotnet watch --project SA.Web` (hot reload of server and `wwwroot`) |
| References to `SA.Web/...` paths | `CLAUDE.md`, `docs/*.md`, `.claude/skills/*/SKILL.md`, `.claude/launch.json`, `SA.Tests/*.cs`, `SA.Tests/gen-logic-doc.js`, `run-viewer.bat`, tests-civil3d scripts (M0 inventories the full list) |

Files to read by topic: `SA.Web/Program.cs` (all of it: the split follows its sections), `SA.Web/SA.Web.csproj`, `SA.Web/Security/ApiGuard.cs`, `SA.Web/Ai/AiCore.cs` (`Features`), `docs/testing.md`, `docs/overview.md`.

## 1. Target layout

```
SA.Core            (as today: geometry, ground, results)
SA.Civil3DShim     (as today)
SA.Engine          Drawing/ (DrawingSpec, SpecExpr, CodeGenerator), Compile + run
                   (SubassemblyCompiler/Runner/Template, RunGuardRewriter), Build/ (engine,
                   atc, report, ...), Projects/ (file model, paths, pack — the non-HTTP parts)
                   → plain class library, no ASP.NET reference
SA.Server          Endpoints (the Program.cs content as extension methods), Mcp/, Ai/,
                   Security/, ProjectApi (HTTP part), the UI files (index.html, css, js, lib),
                   edition + features, AddSaStudio(...) / MapSaStudio(...)
                   → class library (ASP.NET shared framework reference)
SA.Web             Program.cs (a few lines: builder, AddSaStudio, UseSaStudio, Run) + appsettings
                   + launchSettings (port 5050). The host the user runs today.
SA.Tests           references the libraries it needs; suites unchanged
(round 13)  D:\test_cad\Subassembly-Drawer\   separate folder, references SA.Server
```

- Names are proposals (M0 question 1). What matters: **the engine has no web dependency, the server has no `Program.cs`, a host is a few lines.**
- `AddSaStudio(builder, options)` / `UseSaStudio(app)` / `MapSaStudio(app)` hide today's registrations (services, guard, static files, endpoints, MCP). Options: `Edition`, `ProductName`, `MachineDir` (default as today), anything else M0 finds a host must decide (port is the host's business).
- **UI files shared by two hosts.** Preferred: the files live in `SA.Server/wwwroot` as a **Razor class library with `StaticWebAssetBasePath` = `/`** (served at the site root, so no URL in `index.html` / the JS changes) — **M0 proves it in a throwaway spike** (see M0) before the files move. Alternatives if the spike fails: embedded files with `ManifestEmbeddedFileProvider`, or copying `wwwroot` into each host's output by a build target. Requirements: (a) `ApiGuard`'s `GetFileInfo("index.html")` keeps working; (b) it works in **Development and in a non-Development host** (the desktop app will not run as `dotnet run` in Development: static web assets need `UseStaticWebAssets()` there — prove it); (c) editing a JS file under `SA.Server/wwwroot` and pressing Ctrl+F5 shows the change **without a rebuild** under `dotnet watch` (the user's daily loop); (d) `no-cache` headers stay.
- `SA.Web.csproj` for the host keeps the Roslyn / `LocalRoslynDir` logic where the Roslyn reference is needed (move that condition to the project that compiles code, `SA.Engine`) — **do not change how the user restores packages offline** (`LocalRoslynDir`); M0 reads how it is used and says what it affects.

## 2. Moving the code (M1 and M2)

- M1 moves the **pure parts** into `SA.Engine` (no ASP.NET types). If a file mixes logic and HTTP (for example `ProjectApi`, `AssemblyService`), split it: the logic goes to the engine, the endpoint wiring goes to the server — as the smallest possible edit; **do not redesign** the logic.
- M2 turns `Program.cs` into `MapSaStudio` extension methods, grouped as today's sections (info / files / assembly / run / save / drawing / build / projects / ai / mcp); keep route strings, response shapes and status codes **byte-identical**.
- After each milestone: `dotnet build` of the whole solution (add `SA.Core`, `SA.Engine`, `SA.Server`, `SA.Tests` to the `.sln` in M1), `test-all.bat` identical to the baseline recorded in M0, `run-viewer.bat` opens the app and one real drawing still builds and previews.
- **Fix every path reference** to moved files in: `CLAUDE.md`, `README.md`, `docs/*.md` (not the archived `docs/prompts/prompt-*.md` and `docs/ideas/*` — those are history; leave them), `.claude/skills/*/SKILL.md`, `.claude/launch.json`, `run-viewer.bat`, `build-c3d.bat`, `tests-civil3d/*` scripts, `SA.Tests/*` (paths and `gen-logic-doc.js`), comments that name a path.

## 3. Editions

```csharp
enum Edition { Desktop, Web }
record SaFeatures(bool Build, bool Ai, bool Mcp);   // derived from the edition, overridable only in tests
```
- `desktop`: Build, Ai, Mcp all on (today's behaviour). `web`: all three off. `Edition` comes from host options, which `SA.Web` reads from `appsettings` / the command line (`--Edition=web`); default **`desktop`**. The old `Features:Ai` setting keeps working as an extra switch (off wins) so nothing the user may have set breaks.
- **Server side:** when a feature is off its endpoints are **not mapped** (404): `/api/build/*` and the build-related project endpoints (Pack stays: it is not a build), `/api/ai/*`, `/mcp`, `/mcp-page`; also nothing is started for it (no `McpSetup` services, no Claude Code lookup, no chat-work folder).
- **`GET /api/info`** gains `edition`, `features: { build, ai, mcp }`, `appVersion`, `product`. Existing fields unchanged.
- **UI side:** the command registry (`js/commands.js`) gets an optional `needs: "build" | "ai" | "mcp"` per command; the page reads `/api/info` once at start; a command whose feature is off is **hidden** (not greyed) everywhere it appears: ribbon, Quick Access, ไฟล์ menu, right-click menu, the `?` shortcut table, palettes (Chat, AI palette, Build dialog entry points, status bar items). The chat palette in the web edition is absent from View › Palettes. A stale layout that contains a hidden palette must not crash (Dock restore ignores it). Follow the **`sa-add-command` skill** for registry edits.
- Hand-written `.cs` compile / run stays on in both editions this round.
- `run-viewer.bat` unchanged in effect. Add **`run-viewer-web.bat`** (same, `--Edition=web`, same port) so the user can see the web edition.

## 4. Version and names

- `Directory.Build.props` at the repo root: `Version` `0.12.0`, `Company`, `Product` (hosts override `Product`), `Authors`, `Nullable`, `ImplicitUsings` where already common. Hosts report their product name through options; `/api/info.product` returns it. The page shows version + edition in the `?` dialog and in `document.title` suffix only for the web edition if it is not the desktop default — M0 asks (question 6). New UI text goes through `t()` in English (round 11 rule).

## 5. Tests

- **Baseline first:** M0 runs `test-all.bat` and records the per-suite counts in `prompt-12-design.md`; every milestone must match them (new tests are added, none removed or weakened).
- New C# tests: `SecurityTests`-style host tests run **twice** (desktop / web): web → `/api/ai/*`, `/api/build/*`, `/mcp`, `/mcp-page` give 404, `/api/info` says so, everything else answers as before; desktop → as before. `McpTests` / `AiTests` / `BuildTests` keep running against a desktop-edition test host. A test that starts the host with `Edition=web` **without** the Claude Code lookup, Roslyn build services or MCP services registered (proves "nothing is started").
- New JS tests: `commands.test.js` — a command with `needs` is hidden when `features` say off, every old command still present in desktop edition (the existing inventory test stays green); `dock.test.js` — a saved layout with a hidden palette restores without error.
- **Cross-folder smoke (M4):** a throwaway console host **outside the repo** (`D:\test_cad\_host-smoke\`, not committed, left in place) that references `SA.Server` through a relative path, starts it on a random port in a **non-Development** environment, and fetches `/`, `/api/info` and a JS file. This proves round 13 can do the same.
- Never touch the user's real projects; fixtures only.

## 6. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Run `test-all.bat`; record the baseline. **Inventory:** which `SA.Web` files use ASP.NET types (candidates for the server) and which do not (engine); the full list of path references to fix; every place that reads or writes the disk (for the later web round); how `LocalRoslynDir` is used. **Spike (outside the repo):** a tiny RCL with `StaticWebAssetBasePath="/"` + a host, proving the four requirements of section 1 (incl. non-Development + `ApiGuard`-style `GetFileInfo`). Write `docs/prompts/prompt-12-design.md` (file → project table, spike result, options chosen). Questions (7) | Read the design doc: file table, spike result; answer the questions |
| 1 | `Directory.Build.props`, solution gets all projects, create `SA.Engine`, `git mv` the pure parts, fix references. Server still in `SA.Web` | `test-all.bat` = baseline; `run-viewer.bat` works; one drawing builds |
| 2 | Create `SA.Server`: endpoints → `MapSaStudio`, MCP / AI / security / project API move, UI files move, `AddSaStudio` / `UseSaStudio`; `SA.Web` becomes a thin host. Fix all path references | Same checks; **edit a JS file, Ctrl+F5, see it without restarting** (the daily loop) |
| 3 | Editions + features: options, `/api/info`, endpoint gating, `needs` in the registry, hidden UI, `run-viewer-web.bat`, tests in both editions | `run-viewer-web.bat`: no Build / Chat / AI-connect anywhere, the rest works, a `curl` of `/api/ai/status` → 404; `run-viewer.bat`: everything as before |
| 4 | Cross-folder smoke host (outside the repo), `docs/architecture.md` (layers, how a host is written in ~10 lines, how to put a new feature behind an edition flag), update `docs/overview.md`, `docs/testing.md`, `docs/security.md` paths, `CLAUDE.md` (status + layout + rule "new features that need the PC go behind a feature flag"), propose a skill `sa-edition-flags` (do not create it); ask permission to commit | Final walk-through in both editions; read the smoke result |

No Civil 3D step this round (Build is untouched, only moved). Restart `run-viewer.bat` after M1, M2 and M3.

## 7. Questions for the user in M0 (proposed default — "ตามที่เสนอ" is fine)

1. Project names **`SA.Engine`**, **`SA.Server`**, host stays **`SA.Web`**.
2. **Namespaces unchanged** (only assemblies move).
3. UI files: **RCL with `StaticWebAssetBasePath="/"`** if the spike passes all four requirements; otherwise embedded files.
4. Desktop references the server by a **relative `ProjectReference`** with a property `SaRepoDir` (default `..\Subassembly-WebViewer`); a local NuGet feed is revisited in round 15 (installer builds).
5. Edition values **`desktop` (default, everything on)** and **`web`**; features `build`, `ai`, `mcp`; disabled = not mapped (404).
6. Show **version + edition** in the `?` dialog; change `document.title` only in the web edition. 
7. `LocalRoslynDir`: keep the same switch, move the condition into `SA.Engine` — or tell me what else it affects.

## 8. Not in this round

The desktop host itself (round 13); a project-store interface; switching hand-written `.cs` run off in the web edition; the web file storage (File System Access API); translation of the UI (round 14); the installer (round 15); any new feature.

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, Logic API first for spec changes, no fake API in the shim, new UI text English through `t()`, docs / comments / MCP output English, short script output, no commit / push without permission, tell the user whether to restart `run-viewer.bat` or just Ctrl+F5, never commit Autodesk DLLs).

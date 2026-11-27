# Round 13: Subassembly Drawer — the desktop shell

> How to use: tell Claude Code "Read CLAUDE.md and prompt-13.md, then do Milestone 0".
> One milestone at a time; stop after each so the user can check. Report to the user **in Thai, briefly** (what changed / how to check / what is not done).

## 0. Context

- Read `CLAUDE.md` first, then `docs/architecture.md` (round 12: layers, "Writing a host", editions) and `docs/ideas/IDEA#2.md` sections 1, 2, 4.2 and 6. Rounds 7–12 are done: `SA.Server` is a library that a host starts in a few lines, and a smoke host already proved that a host in **another folder** can reference it by relative path, in Production, on a random port.
- **This round creates the second product**: **Subassembly Drawer**, a Windows desktop app in a **new folder outside this repo**: **`D:\test_cad\Subassembly-Drawer\`** (a sibling of this repo). It is a **shell**: a window that starts `SA.Server` inside its own process on a loopback port and shows the app in an embedded browser control (**WebView2**). Everything the user sees in the window is the same UI as the web app. **Do not copy any shared code**: the shell references `SA.Server` through `SaRepoDir`.
- Edition: **`desktop`** (Build, AI chat, MCP all on), product name `SaStudio.ProductDesktop` ("Subassembly Drawer").
- **Two repos from now on.** Shared code (anything in `SA.Server`, `SA.Engine`, the UI files) is changed **in this repo** and committed here. The desktop repo contains only host code (window, process, dialogs bridge, scripts, its own docs). This session works in this repo and also creates and fills the new folder (the user approves the access to the folder outside the working directory).
- The previous rounds' rules still apply: no behaviour change of the web app, no commit / push without permission (also **no `git init`** in the new folder before the user says yes), new UI text English through `t()`, CRLF, Claude Code never opens Civil 3D.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | **WebView2** inside a **.NET** Windows app (the user's language of the project is C#; no Electron, no Tauri) |
| 2 | Separate folder `D:\test_cad\Subassembly-Drawer\`, references `SA.Server` with `SaRepoDir` (default `..\Subassembly-WebViewer`); exe name **`SubassemblyDrawer.exe`** |
| 3 | Edition `desktop`; the web app (`run-viewer.bat`, port 5050) keeps running side by side — the desktop app uses **a preferred port 5151**, otherwise a random free loopback port (so the "connect Claude" instructions can be stable, and the two apps never clash) |
| 4 | Distributed free to other people later (round 15 builds the installer): from the start the app must have **its own identity** (name, icon, settings folder, logs) and must run on a PC that has **no dev tools** except what Build needs (.NET SDK for Build only — see the setup check, section 5) |
| 5 | New UI text in English through `t()`; the old Thai text stays until round 14 |

### Current state (checked in code, round 12)

| Item | What |
|---|---|
| `SA.Web/Program.cs` | 5 lines: `builder.AddSaStudio(); app.UseSaStudio(); app.Run();` — the host recipe in `docs/architecture.md` ("Writing a host") |
| `SaStudioOptions` | `Edition`, `ProductName`, `SubassemblyFolder`, `ProjectsFolder`, `MachineDir` (default `%LOCALAPPDATA%\SA-Studio`), `Features` (tests only) |
| `docs/architecture.md` | smoke host `D:\test_cad\_host-smoke\` (not committed) proves Production + random port + relative `ProjectReference` |
| `SA.Server/wwwroot/js/core.js:~164` | `pagehide` handler (closes the tab's project on the server; stops its chat) |
| `SA.Server/wwwroot/js/editor.js:~376` | `beforeunload` handler (unsaved changes) — **a window close from a host does not run it** |
| page JS | **76** uses of `alert / confirm / prompt` (modal dialogs): WebView2 shows them by default as "localhost says…"; no `window.open`, no `target=_blank`, no download links (checked) |
| Pack, Build report, source zip | the **server** writes to a path the user chose in the web's own file dialog; no browser download |
| Shortcuts | the registry has F1, F3, F8, F9, F11, Ctrl+Z / Y / X / C / V / A / S / E, letters, Delete, Esc … (some are browser shortcuts: F5, F11, Ctrl+P, Ctrl+F …) |
| `/api/ai/*` | the chat's Claude Code child process calls `http://localhost:<port>/mcp`, the port taken from the request (works with any port); `Features` / `Edition` on `/api/info` + `<meta name="sa-edition">` |
| `docs/connect-claude.md` | tells users to run `claude mcp add … http://localhost:5050/mcp` (fixed port in text only, not in JS) |

Files to read by topic: `docs/architecture.md`, `SA.Server/SaStudio.cs` (options, `UseSaStudio` returns the page token), `SA.Server/Security/ApiGuard.cs` (Host / Origin rules: a host name `127.0.0.1` and the port must be accepted), `docs/security.md`, `docs/ai-chat.md` (process cleanup), `docs/projects.md` (per-tab projects, read-only second tab), `docs/screen.md` (shortcuts, palettes), `D:\test_cad\_host-smoke\` (the proven csproj).

## 1. The shell (folder layout)

```
D:\test_cad\Subassembly-Drawer\
  SubassemblyDrawer.sln
  Directory.Build.props         SaRepoDir; imports the version / product from the web repo's props (one version number)
  SA.Desktop\                   WinForms exe, net8.0-windows, WebView2 (Microsoft.Web.WebView2)
  SA.Desktop.Tests\             console test project for the pure logic (section 6)
  tests-desktop\                round13-checklist.md (manual) + smoke script
  run-drawer.bat   build-desktop.bat   publish-desktop.bat   test-desktop.bat
  CLAUDE.md  README.md  docs\   short; says: shared code lives in ..\Subassembly-WebViewer
```

- **WinForms** (small, WebView2 control works well; M0 question 1).
- Start order: single-instance check → read settings → start `SA.Server` on `http://127.0.0.1:<port>` (5151 else free) → create the window (dark background immediately, no white flash) → WebView2 navigates to `/` → the page gets its token through `index.html` as today.
- **Same process** for server and window (simplest to clean up). The server runs on a background thread / `WebApplication.StartAsync`; the host reads the actual URL from the server after start. A startup failure (server cannot start, port rules) shows one clear English message with the log path.
- `MachineDir` for the desktop app: **`%LOCALAPPDATA%\SubassemblyDrawer\`** (settings, recent projects, logs, `chat-work`, the WebView2 user data in a subfolder `webview`) — separate from the web app's `SA-Studio` (M0 question 2).

## 2. Window behaviour

- Title = the page title (sync `DocumentTitleChanged`, e.g. "SR03 * — Subassembly Drawer"); app icon (placeholder generated by a script, replaced by the user later; M0 question 7); **dark title bar** (DWM immersive dark mode) when the OS supports it; per-monitor DPI aware.
- **Remember** size, position, maximised / normal; restore only if the rectangle is still on a connected monitor (otherwise centre on the primary one).
- **WebView2 settings:** status bar off, general autofill / password autosave off, browser zoom keys off (the app has its own zoom), default context menu off (the app has its own right-click menus; text fields keep Ctrl+C / V), `DefaultBackgroundColor` = the app's dark colour. **DevTools: F12 and Ctrl+Shift+I stay on** (support and the user's debugging).
- **Navigation lock:** the window may only show the app's own origin. Any link or `window.open` to another origin opens in the **default browser** (the "Claude Code install" link in the chat, etc.); never inside the window.
- **Dialogs:** `alert / confirm / prompt` (76 places) keep working: handle `ScriptDialogOpening` so they appear as native dialogs titled "Subassembly Drawer" (Thai text must render correctly), blocking correctly with the page's expectations (`confirm` returns bool, `prompt` returns the text or null). No change to the page code.
- **Closing a window with unsaved work:** `FormClosing` asks the page (script call to a small function in shared UI code, M3: `window.saHost.hasUnsaved()` returning a short summary) and, if there is something (project `*`, a `●` drawing, a pending proposal does **not** count), shows a native Yes / No / Cancel: "Close anyway — your unsaved drawings are kept as drafts" / Cancel. (The app already keeps drafts and restores them; this is a warning, not the only safety.) Closing also lets the page send its `pagehide` project close so the tab's chat process is stopped; the **host additionally** calls the server's close endpoint for that window's project handle if the page could not. **On exit every Claude Code child process must be gone** (test it).
- **Multi-window:** `Ctrl+N` (shell shortcut) and ไฟล์ › "New window" (a registry command visible only when `window.saHost` exists) open another window with its own WebView2 (shared environment) = its own "tab", so SR03 and SR04 can be open at once; the same project in a second window opens read-only (existing rule). Closing the last window ends the app.
- **Single instance:** a second start of the exe (or `SubassemblyDrawer.exe <path-to-project.assembly.json>`) hands its command line to the running instance (named pipe) which brings its window forward and opens the project in a new window if a path was given; the second process exits. File association of `.assembly.json` is **round 15**.
- **Downloads:** none expected; if one starts (`DownloadStarting`), show a native Save-as dialog (never write silently).
- **Fullscreen / F11:** F11 belongs to the app (OSNAP tracking); make sure WebView2 / the form do not take it.
- **Focus:** the page gets keyboard focus on start and when the window is activated; `Alt` alone must not open a system menu; shortcuts of the app work as in Chrome (checklist, section 6).

## 3. Native dialogs bridge (shared code change in `SA.Server`)

The web UI has its own file dialog (path box, drives, recent). The desktop shell offers **native Windows dialogs as an option, with the web dialog as fallback**:
- A tiny, versioned bridge object `window.saHost` exists only inside the desktop shell (`chrome.webview.postMessage` / `addEventListener("message")` wrapped in a promise API; request ids; timeouts; every call has a **web fallback** when `saHost` is missing). Operations: `pickFolder(opts)`, `openFile(opts: filters)`, `saveFile(opts: default name, filter)`, `hasUnsaved()` / `setClosingGuard`, `newWindow()`, `openExternal(url)`, `copyText(text)` (clipboard, used by "Copy diagnostics").
- The page uses it for: **Open project…** (pick the `.assembly.json`), **Save project as…**, **New project…** (parent folder), **Pack destination**, **Copy-to / Civil 3D install folder** in settings. Everything else (the server-side file browsing for `.cs` links, relink, etc.) keeps the web dialog.
- The bridge is **same-origin only** (the host checks the page's origin on every message), accepts only the listed operations, validates arguments (paths are returned to the page; the **server still validates every path** it receives — the bridge is not a new way to write files). Add it to `docs/security.md`.
- Because this changes shared UI, it is done **in this repo** (`SA.Server/wwwroot/js/host.js` + registry entries), behind `info.host.nativeDialogs` (false in the web edition and in a plain browser, true when the shell announces itself). New UI text goes through `t()`.

## 4. Logs and diagnostics

- Rolling log in `%LOCALAPPDATA%\SubassemblyDrawer\logs\` (`app-yyyyMMdd.log`, keep 7 files, ≤ 2 MB each); startup / shutdown, port chosen, WebView2 version, unhandled exceptions (UI thread and tasks), ASP.NET warnings and errors. **Never log chat text, file contents, tokens or full project paths of other people's files** (project file name is fine).
- **ไฟล์ › Help › "Copy diagnostics"** (also reachable from the setup check): copies a plain-text block — product, version, edition, OS, .NET runtime, WebView2 version, Civil 3D versions found and their target frameworks, .NET SDKs found, Claude Code status (no account name), the last 50 log lines — to the clipboard for a support message.

## 5. Setup check (shared code in `SA.Server`, desktop edition)

A dialog that tells the user whether the PC is ready, shown automatically on the **first run** (a machine setting `setupSeen`) and from ไฟล์ › "Setup check…":

| Row | Source | Missing → what it says |
|---|---|---|
| Civil 3D versions found | existing detection (`C3DVersions`, TFM from `acdbmgd.runtimeconfig.json`) | "Not found. Choose the install folder (Autodesk folder)" + the existing folder picker |
| .NET SDK for each Civil 3D found | `dotnet --list-sdks` vs the TFM (2025 / 2026 → .NET 8 SDK, 2027 → **.NET 10 SDK**) | "Build needs the .NET 10 SDK. Download: <official download link>" (a link, no auto-install) |
| Claude Code | `/api/ai/status` | "Not installed / not signed in" with the existing instructions |
| WebView2 runtime | host | (cannot be missing if the window shows; shown for diagnostics) |

Endpoint `GET /api/setup/check` (token-guarded, feature `build` for the first two rows; the page uses it); never installs or downloads anything. English text via `t()`. The dialog can be closed; the rest of the app works without any of this (draw and create `.cs` need none of it).

## 6. Tests

- **Pure logic in `SA.Desktop.Tests`** (console exe, `test-desktop.bat`): command-line parsing; window-rectangle restore against a list of monitors; navigation allow-list (same origin only; `http://127.0.0.1:<port>` and `http://localhost:<port>` rules); port selection (preferred taken → random); settings read / write / corrupt file; log rotation; diagnostics text builder (no secrets, no chat text); single-instance message framing.
- **Smoke test `SubassemblyDrawer.exe --smoke`:** starts everything, loads `/`, waits for the page, checks `document.title`, `/api/info` (`edition = desktop`, features on), that the ribbon DOM exists and no script error was logged, then writes a short result file and exits 0 / 1 (a minimised window is fine). `test-desktop.bat` runs it. It never opens a real user project (scratch project in a temp folder).
- **Shared-code tests stay in this repo's `test-all.bat`:** the bridge fallback when `saHost` is missing (JS), `/api/setup/check` with fake SDK / Civil 3D folders (C#, like `BuildTests`), the registry command `file.newWindow` hidden without `saHost`, `info.host.nativeDialogs`.
- **Manual checklist `tests-desktop/round13-checklist.md`** (the user runs it, ~15 min): start / second start / start with a project path; every ribbon tab; each function key and the Ctrl / letter shortcuts of the registry work and are not eaten by WebView2 (list them from the registry); paste an image and drag a file into the chat; open the project dialog natively; Pack to a chosen file; New window and the same project twice (read-only); close with unsaved work (Cancel keeps it); close → no `claude` process in Task Manager; Build a real project → the DLL and `.atc` as with the web app; copy diagnostics; delete `%LOCALAPPDATA%\SubassemblyDrawer` → first-run setup check appears; Thai text renders in dialogs.

## 7. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status` (this repo). **Check this PC:** `dotnet --list-sdks`, WebView2 runtime version (registry), Windows version. Inventory: every `alert / confirm / prompt` category (to confirm the dialog handler is enough), keyboard shortcuts the registry uses that Chromium / WebView2 may intercept, what `core.js` `pagehide` and `editor.js` `beforeunload` do exactly. Read `SaStudio.cs` options and `ApiGuard` host rules for `127.0.0.1:<port>`. Write `docs/prompts/prompt-13-design.md`. Ask permission to create `D:\test_cad\Subassembly-Drawer\`. Questions (9) | Read the design doc; answer the questions |
| 1 | The new folder with the skeleton: solution, `Directory.Build.props`, `SA.Desktop` (WinForms) starts `SA.Server` on 5151 / random and shows the app in WebView2; title sync, dark chrome, loading / error screens, navigation lock + external links in the default browser, single instance + command-line project path (new window), window state, logs, script dialogs, clean exit (no child processes), `--smoke`; `run-drawer.bat`, `test-desktop.bat`; `SA.Desktop.Tests` for the pure parts | `run-drawer.bat` → the app opens in its own window, every tab and a real project work; start it twice → one window |
| 2 | Multi-window, closing guard (needs the small `saHost.hasUnsaved` in shared code — see M3 for the bridge file; here only that function), downloads, F-keys / focus fixes found by the shortcut list | Two projects in two windows; close with unsaved work asks; no `claude` left after exit |
| 3 | Native dialogs bridge in this repo (`js/host.js`, `info.host.nativeDialogs`, fallbacks, tests, `docs/security.md`) + desktop side (`message` handling, origin check) | Open project / Save as / Pack show Windows dialogs; in the web app (`run-viewer.bat`) nothing changed |
| 4 | Setup check dialog + `/api/setup/check` + first-run flag + Copy diagnostics; app icon (placeholder) ; `build-desktop.bat` / `publish-desktop.bat` (framework-dependent publish folder; **run the published exe** to prove static assets work outside `dotnet run`); the desktop repo's `CLAUDE.md`, `README.md`, `docs/`; update this repo's `docs/architecture.md`, `docs/testing.md`, `docs/security.md`, `CLAUDE.md` (status, the two-repo rule); `tests-desktop/round13-checklist.md`; ask permission to commit (**two repos; `git init` of the desktop folder only with a yes**) | Run the checklist; the published exe works on this PC; delete the settings folder → setup check appears |

Restart notes: shared-code edits in this repo need `run-viewer.bat` restarted and Ctrl+F5; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 8. Questions for the user in M0 (proposed default — "ตามที่เสนอ" is fine)

1. **WinForms** (not WPF).
2. Settings / logs folder **`%LOCALAPPDATA%\SubassemblyDrawer\`**, separate from the web app's `SA-Studio` (no automatic import of the old settings).
3. Preferred port **5151**, otherwise random; the connect-Claude text in the AI tab / `docs/connect-claude.md` shows the **actual** port of the running app.
4. The desktop folder becomes **its own git repo** (`git init` only after the user says yes in M4).
5. **Multi-window** included now.
6. **Native dialogs** for the six operations in section 3 (web fallback everywhere).
7. App icon: a **generated placeholder** (simple cross-section mark), the user replaces it later.
8. Version number: **one shared version** from this repo's `Directory.Build.props` (`0.13.0` at the end of the round).
9. Self-contained / single-file publishing is **round 15**; this round only produces a framework-dependent publish folder.

## 9. Not in this round

Installer, file association, auto-update, code signing, self-contained publish (round 15); UI translation (round 14); Browser palette / icon generator; web-edition storage; any behaviour change of the web app; Civil 3D steps (Build is unchanged — the checklist only confirms it works from the desktop app).

General rules from CLAUDE.md apply (CRLF, localhost only — the desktop server listens on **127.0.0.1 only** —, do not break existing features, never touch the user's project files during tests, Logic API first for spec changes, no fake API in the shim, new UI text English through `t()`, docs / comments / MCP output English, short script output, no commit / push without permission, tell the user how to run the desktop app after each milestone, never commit Autodesk DLLs, never read or log any Claude credential).

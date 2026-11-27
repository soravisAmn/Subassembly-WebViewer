# Round 13 design: Subassembly Drawer (desktop shell)

Milestone 0 result (2026-11-27). Prompt: `prompt-13.md`. The shell is a new folder `D:\test_cad\Subassembly-Drawer\` (not created yet: waits for the user's yes). Shared code changes stay in this repo.

## 1. Baseline

Session start: `origin/main` = local `main` (nothing to pull). Pending: `CLAUDE.md` (status line points to `prompt-13.md`), `prompt-13.md` (new).

`test-all.bat` before any change: **737 passed, 0 failed** (C# suite + 39 JS suites, all `ok`). Every milestone must give this count or more.

## 2. This PC

| Item | Found | Consequence |
|---|---|---|
| Windows | Windows 11 Home (build 26300.10075, 26H2) | DWM immersive dark title bar (attribute 20) is supported |
| .NET SDK | **10.0.401 only** | Builds `net8.0` targets (as the web app does today). Civil 3D 2027 Build needs the .NET 10 SDK: present |
| .NET runtimes | NETCore / AspNetCore / **WindowsDesktop 10.0.9 + 10.0.12**, NETCore 3.1; **no 8.0 runtime** | The web app already runs `net8.0` with `RollForward=Major`. The shell does the same: `net8.0-windows` + `RollForward=Major` (runs on WindowsDesktop 10). Self-contained publish (round 15) will fix the runtime |
| WebView2 runtime | Evergreen, per-machine, **158.0.4370.45** (`HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-…}` value `pv`) | All APIs used below exist (`ScriptDialogOpening`, `NewWindowRequested`, `DownloadStarting`, `AcceleratorKeyPressed` + `IsBrowserAcceleratorKeyEnabled`, `NonClientRegionSupport` not needed) |
| Ports | 5050 / 5051 / 5151 free (viewer closed) | Preferred port 5151 is usable |
| Smoke host | `D:\test_cad\_host-smoke\` passed (Production, `127.0.0.1:0`, relative `ProjectReference`, `edition=desktop`, product "Subassembly Drawer") | The shell's csproj copies its pattern (`SaRepoDir` default `..\Subassembly-WebViewer`) |

## 3. Script dialogs (`alert / confirm / prompt`)

76 lines / 78 calls, all **synchronous and inline** (no `await`, no use during unload, no `window.open`):

| Kind | Count | Files | Notes for the handler |
|---|---|---|---|
| `alert` | 40 | ui 17, project 11, stylepal 5, scenarios 3, build 3, condtree 1 | Error / info text, often multi-line, Thai. Native `MessageBox` OK, icon Information |
| `confirm` | 17 | ui 7, project 2, draw 2, build 2, stylepal / scenarios / condtree / chat 1 each | Several texts say "OK = … / Cancel = …" (ui.js:342, 1511, build.js:266) → buttons must be **OK / Cancel**, never Yes / No. Return `true` only for OK |
| `prompt` | 21 | ui 12 (incl. one in a context menu), condtree 7, scenarios 2 | Always with a default value; callers treat `null` and `""` the same (`(prompt(…) || "").trim()`). Needs a small native input form (label, one-line text box, OK / Cancel), default text selected |

Conclusion: one `ScriptDialogOpening` handler with a deferral (show the WinForms dialog, then `Accept()` / set `ResultText`, then `Complete()`) covers every case; no page change. `AreDefaultScriptDialogsEnabled = false`. Dialog title "Subassembly Drawer", owner = the window, font Segoe UI (Thai renders through font fallback; checked in the M1 checklist). `beforeunload` dialogs: see section 5.

## 4. Keyboard shortcuts

Registry keys (`js/commands.js` + `main.js` dispatcher): `Ctrl+Z / Y / Shift+Z / Shift+Y / X / C / V / A / E / S`, `F1 F3 F8 F9 F11`, `?`, `Delete`, `Backspace`, `Esc`, `Tab`, `Enter`, `Space` (pan), letters `A B C F M R X Z` and the draw-tool letters, digits (typing values). Mouse: wheel zoom on the drawing, Ctrl+click.

| Key | Chromium / WebView2 default | Plan |
|---|---|---|
| F11 | WebView2 itself has no browser fullscreen key; a page `requestFullscreen` is not used | Keep `IsBrowserAcceleratorKeyEnabled = false` for F11 anyway; the form must not handle it |
| F3 | Find next (browser accelerator) | Disable as browser accelerator → reaches the page (OSNAP) |
| F1 | none in WebView2 | nothing |
| F5, Ctrl+R, Ctrl+Shift+R | Reload | **Disable** (a reload loses nothing thanks to drafts, but it surprises; the app has no reload command). Keep Ctrl+F5? no: disabled too. Support reloads through DevTools |
| Ctrl+F, Ctrl+G, F3 | Find bar | Disable (Ctrl+F / G are not app keys today) |
| Ctrl+P, Ctrl+Shift+P | Print | Disable |
| Ctrl+E | not a WebView2 accelerator (Edge address bar only) | verify in M1 |
| Ctrl+S | page gets it first; browser "save page" | page calls `preventDefault` already; also disable as accelerator |
| Ctrl+N | none in WebView2 | **shell shortcut**: new window (M2). Not in the page registry, so no clash |
| Ctrl+Shift+N, Ctrl+T, Ctrl+W, Ctrl+Tab | none in WebView2 | nothing |
| Ctrl+ + / − / 0, Ctrl+wheel | browser zoom | `IsZoomControlEnabled = false` (the app has its own zoom; wheel on the drawing still works) |
| F12, Ctrl+Shift+I / J / C | DevTools | **keep on** (`AreDevToolsEnabled = true`, accelerators left enabled for these keys) |
| Alt alone, Alt+Space | form system menu | WebView2 holds focus; Alt goes to the page. Alt+Space keeps the normal Windows system menu (harmless) |
| Ctrl+C / V / X / A / Z / Y in text fields | editing commands | not browser accelerators: untouched |

Implementation: `AreBrowserAcceleratorKeysEnabled` stays **true** (otherwise F12 / DevTools dies); `AcceleratorKeyPressed` sets `IsBrowserAcceleratorKeyEnabled = false` for a fixed deny list (F3, F5, F11, Ctrl+R, Ctrl+Shift+R, Ctrl+F, Ctrl+G, Ctrl+Shift+G, Ctrl+P, Ctrl+Shift+P, Ctrl+S, Ctrl+H, Ctrl+J, Ctrl+U). The key still reaches the page. The list is pure data → unit test. The M1 checklist lists every registry key from `commands.js`.

## 5. Unload handlers

| Handler | What it does | In the shell |
|---|---|---|
| `core.js:164` `pagehide` | If the tab has a project handle: `POST /api/project/close` (`keepalive`, `X-SA-Project`). The server then closes that handle and stops the handle's chat (Claude Code child) | Runs when WebView2 navigates away or the control is disposed **only if the page gets the chance**. Not guaranteed on `Form.Close` → host does it itself (below) |
| `editor.js:376` `beforeunload` | Only when the code editor (`#ed`) is open, ready, dirty and not in conflict: a folder file → last `keepalive` save through the patched `fetch` (carries the token); any other kind → `preventDefault()` = browser "Leave site?" question | WebView2 raises `ScriptDialogOpening` kind `BeforeUnload` only on navigation, not on host close. The shell never navigates the page itself except the first load, so this only matters on a reload (disabled). The closing guard (M2) covers it instead |

Closing sequence planned for M2 (one window):
1. `FormClosing` (not forced by Windows shutdown): `ExecuteScriptAsync("window.saHost?.hasUnsaved?.()")` with a 1 s timeout. Unsaved = project `*` (`projDirty()`), any `●` drawing, a dirty code editor. A pending AI proposal does not count.
2. Something unsaved → native Yes / No / Cancel ("Close anyway — your unsaved drawings are kept as drafts"). Cancel stops the close.
3. Ask the page to close its project: `ExecuteScriptAsync` of a tiny `saHost.closing()` that runs the same `/api/project/close` call and returns the handle. If the script fails or times out, the host calls `POST /api/project/close` itself with the token (read from the server's `ApiToken`, in-process) and the handle it learned from the page at load time (`saHost` reports it on every project change).
4. Last window → stop the server (`StopAsync`: `ApplicationStopping` → `chats.StopAll`) → exit. Every Claude Code child is already in a kill-on-close Job Object (`SA.Server/Ai/KillOnCloseJob.cs`) owned by this process, so the tree ends even on a crash; no extra host code (test: no `claude` / `node` child left).

Shared-code need: `window.saHost.hasUnsaved()` and `closing()` live in `js/host.js` (M2 adds only these two; M3 adds the rest). In a plain browser `saHost` is absent and nothing changes.

## 6. Server options and the Host / Origin rules

- `SaStudioOptions`: the shell sets `Edition = Desktop`, `ProductName = SaStudio.ProductDesktop`, `MachineDir = %LOCALAPPDATA%\SubassemblyDrawer`, `SubassemblyFolder` = a `default` subfolder of `MachineDir` (no project open = scratch, like today), `ProjectsFolder` = the user's Documents (or the last used folder from settings). `Features` stays null.
- Listen: `http://127.0.0.1:5151`; if bind fails (port in use) → `http://127.0.0.1:0` and read the real address from `IServerAddressesFeature` after `StartAsync` (proven by the smoke host). Port choice is a pure function → test.
- `McpSetup.Allowed`: Host must be `localhost`, `127.0.0.1` or `[::1]`; Origin (when present) must be loopback **and the same port**. The page loads from `http://127.0.0.1:<port>` → Host `127.0.0.1:<port>`, Origin `http://127.0.0.1:<port>`: allowed. No change needed in `ApiGuard`.
- **Risk found:** `ClaudeCodeProvider.cs:174` writes the MCP URL as `http://localhost:<port>/mcp`. The desktop server listens on `127.0.0.1` only. Claude Code (Node) resolves `localhost` to `::1` first and falls back to IPv4 (happy eyeballs, Node ≥ 20), so it should work but may be slow or fail on some PCs. Plan: in M1 the smoke test calls `/mcp` through `localhost`; if it is not reliable, the provider uses the host the request came in on (`127.0.0.1`) — a one-line shared change, tested in `test-all.bat`. The same applies to the "connect Claude" text (question 3).
- The token is read in-process (`UseSaStudio` returns it) only for the host's own close call; never logged.

## 7. Shell structure (decided in the prompt; summary)

- `SA.Desktop` (WinForms, `net8.0-windows`, `RollForward=Major`, `UseWindowsForms`, PerMonitorV2 DPI, package `Microsoft.Web.WebView2`) + `SA.Desktop.Tests` (console). `Directory.Build.props` imports `$(SaRepoDir)\Directory.Build.props` and sets `Product = Subassembly Drawer`, `AssemblyName = SubassemblyDrawer`.
- One process: single-instance mutex + named pipe `SubassemblyDrawer-<user SID>` (message = framed command line) → settings → server → first window. WebView2 environment shared by all windows, user data folder `%LOCALAPPDATA%\SubassemblyDrawer\webview`.
- Pure logic classes (no WinForms): `CommandLine`, `WindowPlacement` (restore against monitor list), `NavigationPolicy` (same origin; `127.0.0.1` and `localhost` with the same port count as the app), `PortChooser`, `DesktopSettings` (JSON, corrupt file → defaults + backup), `RollingLog`, `Diagnostics` (text builder with a redaction pass), `PipeFraming`, `AcceleratorPolicy`.
- Navigation lock: `NavigationStarting` cancels other origins and opens them with `Process.Start(UseShellExecute)` only for `http` / `https`; `NewWindowRequested` the same (handled, never a WebView2 popup).

## 8. Open points for later milestones (not questions)

- WebView2 runtime missing on a user PC: impossible to show the window; round 15 installer checks it. M1 shows a native message with the download page link if `CoreWebView2Environment.GetAvailableBrowserVersionString()` throws.
- `beforeunload` "Leave site?" on a reload: reload keys are disabled, so not handled.
- Antivirus / SmartScreen: round 15.

## 9. Questions for the user (M0)

Proposed defaults from `prompt-13.md` section 8; "as proposed" accepts all.

| # | Question | Proposed |
|---|---|---|
| 1 | Window framework | WinForms |
| 2 | Settings / logs folder | `%LOCALAPPDATA%\SubassemblyDrawer\`, separate from `SA-Studio`, no import |
| 3 | Port | 5151, else random; connect-Claude text shows the actual port |
| 4 | Desktop folder as its own git repo | yes, `git init` only after a yes in M4 |
| 5 | Multi-window now | yes |
| 6 | Native dialogs for the six operations | yes, web fallback everywhere |
| 7 | App icon | generated placeholder |
| 8 | Version | one shared version from this repo (`0.13.0` at the end) |
| 9 | Publishing | framework-dependent folder now; self-contained in round 15 |

Also asked: permission to create `D:\test_cad\Subassembly-Drawer\` (needed for M1).

Answers (2026-11-27): **all as proposed** (questions 1-9). Permission to create `D:\test_cad\Subassembly-Drawer\` given; `git init` there still waits for M4.

## 10. Milestone 1 notes (2026-11-27)

- **Keys, changed from section 4:** the WinForms `WebView2` control does not expose the controller's `AcceleratorKeyPressed`, so per-key `IsBrowserAcceleratorKeyEnabled` is not available. Instead `AreBrowserAcceleratorKeysEnabled = false` (every browser accelerator off: find, print, reload, F3, F5, F11 … all reach the page only) and the shell's own document script (`SA.Desktop/HostScript.cs`, not shared UI) sends F12 / Ctrl+Shift+I / J / C to the shell, which calls `OpenDevToolsWindow()`. Editing keys in text fields are not accelerators and keep working.
- **MCP host (shared change, this repo):** the smoke test measured `http://localhost:<port>/mcp` at about 2 s per connection against the IPv4-only desktop server (`::1` refused first). `AiApi` now passes the loopback name the page used (`AiRequest.McpHost`), and `ClaudeCodeProvider` writes `127.0.0.1` for it; anything else stays `localhost`, so the web app is unchanged. Test in `AiTests` (738 tests).
- **Ready probe:** `Proj.opening` goes back to null when an opening ends, so the shell waits for `Proj.settings != null && !Proj.opening` before it opens a command-line project with `openProjectPath(path)` (a page global; no page change).
- **Single instance:** mutex `Local\SubassemblyDrawer-<SID>` + pipe `SubassemblyDrawer-<SID>` (server side `CurrentUserOnly`). A pipe write waits for its reader, so the server always reads while the client writes.
- **Closing:** each window asks the page for `Proj.handle` (1 s) and posts `/api/project/close` itself; the unsaved-work question is M2. Checked: two windows open, all closed → process gone, 0 child processes, `desktop.json` written.
- `--machine-dir <folder>` (and `SUBASSEMBLY_DRAWER_DIR`) point the app at a scratch settings folder for manual tests; `--smoke` always uses a temporary one and a random port.

## 11. Milestone 2 notes (2026-11-27)

- **Shared code (this repo):** `js/host.js` (new, loaded after `edition.js`): `SaHost` / `window.saHost` exist only when the shell's document script set `window.__saShell` (frozen, `{ version, fresh }`) **and** `chrome.webview` exists; otherwise `SaHost.present = false`. Functions: `hasUnsaved()` (English summary through `t()`), `projectHandle()`, `newWindow()` (posts `{ sa: "newWindow" }`), `fresh`. `edition.js`: `needs: "host"` = `globalThis.saHost` present. `commands.js`: `file.newWindow` (New window, `Ctrl+N`, first in the ไฟล์ menu, `?` table row); `main.js` runs it before the text-field check, so `Ctrl+N` works while typing. `core.js` / `project.js`: a `fresh` window does not take the last tab's workspace backup and does not reopen the last project (it would open read-only next to the first window).
- **Shell:** `HostScript.Js(fresh)`; `HostMessages` accepts `newWindow` from the app origin only; windows opened by New window, by a project path or by a second start are `fresh`. Closing: one script call (1 s) reads `{ hasUnsaved, projectHandle }`; something unsaved → `TaskDialog` "Close this window?" with **Close anyway** / Cancel (Cancel is the default); then `/api/project/close` for the handle. Downloads: native Save-as dialog, cancel = no file. After every native dialog the page gets the keyboard focus back.
- **Wording of the close question:** the prompt's "your unsaved drawings are kept as drafts" is only true for the window changed last (localStorage keeps one backup per browser profile, `core.js`), so the text says exactly that.
- **Checked automatically:** `--smoke` now also checks the bridge (`saHost`, New window in the ไฟล์ menu, nothing unsaved), the close state (handle read), and opens a real second window through `saHost.newWindow()` (fresh, empty workspace, no script error) and closes it. Real processes: the same project from a second start opens in a new window **read-only** with the native Thai alert (read through UI Automation). Web app in a browser (test server, `ui-smoke.js` 11/11): no `saHost`, New window hidden, ไฟล์ menu unchanged. Tests: web 743, desktop 24 + smoke.
- **Not checked automatically:** real key presses (Ctrl+N, F-keys) and the close question with unsaved work. Windows does not let a background test process bring the app to the front, so synthetic keys cannot be aimed at it. These go on the manual checklist.

## 12. Milestone 3 notes (2026-11-27)

- **Server:** `SaStudioOptions.NativeDialogs` (default false; forced false in the web edition) → `StudioInfo.NativeDialogs` → `host: { nativeDialogs }` in `/api/info` and the `sa-edition` meta; `Edition.info.host.nativeDialogs` on the page. Tests in `EditionTests` (default false, desktop host true, web never).
- **Bridge (`js/host.js`):** `call(op, args)` with request ids and a pending map; replies `{ sa: "reply", id, ok, value | error }`; unknown ids and duplicates ignored; timeouts 30 min for dialogs (the user decides), 5 s for `copyText` (timers `unref`'d for node). Arguments are rebuilt from known fields with limits before sending. `SaHost.fileDialog(o)` keeps the web `fileDialog` contract: open → path, save → path with the extension, folder → `{ dir, name }` (native folder dialog, then the name through `prompt()`, which the shell shows natively), cancel → null; any bridge failure → the web dialog. Without `saHost` (browser, web app) `SaHost.fileDialog = fileDialog`.
- **Page:** the four project dialogs call `SaHost.fileDialog`; ตั้งค่า gets **Browse…** buttons (only with native dialogs; there was no picker before, the text boxes stay). Relink / style / `.cs` pickers keep the web dialog (they browse inside the project, as the prompt says).
- **Shell:** `HostMessages.Parse` returns `Call` / `BadCall` / `OpenExternal`; `BrowserForm.RunCall` runs `FolderBrowserDialog` / `OpenFileDialog` / `SaveFileDialog` (owner = the window, `OverwritePrompt`, double extensions added by `WithExtension`) / `Clipboard`, answers only its own page, and gives the focus back. Smoke: dialogs answer null without opening.
- **Checked:** web 750 (C# 314, host.test 9); desktop 30 + smoke (bridge round trip: flag on, a call answered, a bad name refused). Web app in a browser: Open project shows the web dialog, no Browse… buttons, flag false. **Not checked:** the Windows dialogs themselves by eye (manual checklist).

## 13. Milestone 4 notes (2026-11-27)

- **Setup check:** `SA.Engine/Build/SetupCheck.cs` (pure) + `GET /api/setup/check` / `POST /api/setup/seen` inside the build feature (`MapSetup`), `MachineSettings.SetupSeen`, `C3DVersions.SdkVersions()` / `ParseSdks`. Claude Code row = state + version only (the provider is shared through `Studio.AiProvider`). Page `js/setup.js`: ไฟล์ › Setup check… (needs `build`), first run only inside the desktop app; "Choose the Civil 3D folder…" opens ตั้งค่า (its Browse… is the folder picker); download links open in the default browser through the navigation lock.
- **Copy diagnostics:** ไฟล์ › Copy diagnostics (needs `host`) and a button in the setup check → bridge call `diagnostics` → the shell builds the text (`Logic/Diagnostics.cs`, redacted) from the setup check, its own versions and the last 50 log lines, and sets the clipboard.
- **Icon:** `SA.Desktop/app.ico` drawn by `tools/make-icon.ps1` (PNG frames 16–256). The user compared 3, then 5 blue designs (from his reference picture: blue tile, white embankment section, a road behind), took design 5 (plan + section) with the two overlapping, dark tones, nodes and a grid, then the section on the middle of the alignment with a hatched shape: final `dark-blue` (blue nodes, blue hatch). Kept from looking machine-made: flat colours, one stroke width, no glow or fading lines, details only at 48 px and up (16 px = the section only). Options sheet: `tools/icon-options.png` in the desktop repo.
- **Scripts:** `build-desktop.bat`, `publish-desktop.bat` (framework-dependent `publish\SubassemblyDrawer\`, 54 files, UI in its own `wwwroot`; runs `--smoke` on the published exe: passed). `run-drawer.bat`, `test-desktop.bat` from M1.
- **MCP message:** "no page open" now names both apps (`McpHost.NoPage`). `docs/connect-claude.md` gives the desktop URL; the AI tab already shows `location.origin + "/mcp"`.
- **Version** 0.13.0 (`Directory.Build.props`, both products).
- **Checked:** web suite, desktop 32 + smoke (first-run setup check shown, diagnostics answered without the user name), published exe smoke. **Manual:** `..\Subassembly-Drawer\tests-desktop\round13-checklist.md`.

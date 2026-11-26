---
name: sa-edition-flags
description: Use when adding or changing a feature of SA Drawing Studio that needs the user's PC (Build, Civil 3D, local files outside the project, running programs, Claude Code / MCP), or anything that must behave differently in the desktop and web editions.
---

# Putting a feature behind an edition flag (round 12)

Background: `docs/architecture.md`. Editions: `desktop` (default, everything on, `run-viewer.bat`) and `web` (`--Edition=web`, `run-viewer-web.bat`: no Build, no AI chat, no MCP). Off means **not mapped (404) and not started**, never "hidden only".

## 0. Decide
- Does it need the PC? (local files outside the project, a program, Civil 3D, Claude Code, the machine folder beyond settings) → behind a flag. Pure drawing / spec / generator / project-file work → no flag, same in both editions.
- Reuse a flag when it belongs to one: `Build` (DLL, `.atc`, Civil 3D detection), `Ai` (in-app chat, Claude Code), `Mcp` (Claude connection, proposals from Claude). Otherwise a new field.

## 1. Server (`SA.Server/SaStudio.cs`)
- New flag: add the field to `SaFeatures` (+ `SaFeatures.For`: on in `Desktop`, off in `Web`), to `EditionJson` (`/api/info.features` and the `sa-edition` meta use it) and to `js/edition.js` (`from()`: default on).
- Services: register them only inside the flag's `if` in `AddSaStudio`. Nothing else may need them: a service that other endpoints use (like the machine folder) must not live in a flagged service (round 12 moved `MachineDir` out of `BuildEngine` into `MachineFolder` for this reason). Optional links use `sp.GetService<T>()`, never `GetRequiredService`.
- Endpoints: map them in their own `MapXxx(app, s)` called under `if (s.Info.Features.X)` in `MapSaStudio`. Route strings under one prefix (`/api/build/*`, `/api/ai/*`) so the whole prefix is 404.
- Middleware / background work / folders it creates: only under the flag (web must not create `chat-work\`, start processes, or open sockets).
- Engine code (`SA.Engine`) stays free of ASP.NET and of edition checks: the server decides what is reachable.

## 2. Page
- Commands: `needs: "<flag>"` on each registry entry (`js/commands.js`); ribbon / ไฟล์ menu / Quick Access / keys / `?` table drop them, and a tab or panel left empty disappears. Ribbon widgets take `needs` too (`{ widget, needs }`). Follow `sa-add-command` for the rest of the entry.
- Palettes: `needs` in `DockLayout.PALETTES` (`js/dock.js`) and on its `pal.<id>` toggle; a saved layout that has it restores and closes it.
- Start-up code that calls the feature's endpoints or sockets: `if (Edition.on("<flag>"))` (see `js/mcp.js`), or make the module `null` without it (see `Chat` in `js/chat.js`; callers check `if (Chat)`). No 404 may appear in the console of the web edition.
- New UI text in English through `t()` (`js/i18n.js`).

## 3. Tests
- `SA.Tests/EditionTests.cs`: web host → the new endpoints give 404 and the services are not registered; desktop host → they answer as before. A new flag: a single-feature case with `o.Features = new SaFeatures(...)`.
- `SA.Tests/js/commands.test.js`: the command is hidden in web and shown in desktop (the "every old command still shows" test must stay green). A palette: `dock.test.js`.
- `test-all.bat`; then check both editions on a **test** server (scratch `SA_STUDIO_MACHINE_DIR`): web shows nothing of the feature and no console errors, desktop unchanged.

## 4. Docs
- `docs/architecture.md` (edition table when a flag is added), the feature's topic doc (which edition has it), `docs/screen.md` if commands appear or disappear, `docs/testing.md` for new test cases.

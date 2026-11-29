# CLAUDE.md

## Project

**SA Drawing Studio (Subassembly Viewer)**: a localhost web app (ASP.NET + JS).
1. Shows the shape of a Civil 3D 2027 subassembly from its `.cs` file: compiles with Roslyn, runs against the API simulator `SA.Civil3DShim`, traces test surfaces for every case.
2. Draws subassemblies AutoCAD / SAC style and generates the `.cs` (`SA.Engine/Drawing/CodeGenerator.cs`; spec in `SA.Server/wwwroot/js/spec.js`).

Docs index: `README.md`. Topic docs are in `docs/`.

**Layout (round 12, `docs/architecture.md`):** `SA.Engine` (no ASP.NET: Drawing, compile / run, Build, project files) · `SA.Server` (Razor class library: `SaStudio.cs` = `AddSaStudio` / `UseSaStudio` + endpoints, MCP, AI, security, project API, the UI in `wwwroot` served at the site root) · `SA.Web` (the 5-line host the user runs) · `SA.Core`, `SA.Civil3DShim`, `SA.Tests`. Editions: `desktop` (default, `run-viewer.bat`) and `web` (`run-viewer-web.bat`, `--Edition=web`: no Build / AI chat / MCP).

**Two repos (round 13):** the desktop app **Subassembly Drawer** is `D:\test_cad\Subassembly-Drawer\` (own git repo, WinForms + WebView2, host code only; its own `CLAUDE.md`). Shared code (`SA.Engine`, `SA.Server`, the UI) is changed and committed **here**; the desktop repo references `SA.Server` through `SaRepoDir` and imports this repo's version. Page code that needs the shell goes through `js/host.js` (`window.saHost`, `needs: "host"`) and must keep working without it.

**User:** Soravis, civil / water engineer. Knows AutoCAD, Civil 3D and Subassembly Composer (SAC) very well; Python more than C#. **Talk to him in Thai, briefly.**

## Machine and git

- One machine: `DESKTOP-GK62KQM`, `D:\test_cad\Subassembly-WebViewer`. Civil 3D 2027 at `C:\Program Files\Autodesk\AutoCAD 2027\C3D`. `node` v26 installed.
- Git is the only sync point: `origin` = github.com/soravisAmn/Subassembly-WebViewer, branch `main`.
- **Session start:** `git status` + `git fetch`. If `origin/main` is newer, tell the user and pull before working. If files have pending edits, summarise them first.
- **End of work:** offer commit + push (permission needed every time) and update "Status" below.
- What is agreed in chat must be written to a file (prompt, design doc, `docs/`, or this file).

## Rules

- Text files use **CRLF**.
- The server listens on localhost only. Do not break existing modes or features.
- The user's projects live outside the repo, one folder each (`D:\test_cad\SA-Projects\SR03\`, round 8). Never edit them during tests; tests never read them (nor any `*.cs` / `*.assembly.json` left at the repo root). Use locked copies in `SA.Tests/fixtures/` instead.
- A manual test server (preview) sets `SA_STUDIO_MACHINE_DIR` to a scratch folder (not the real `%LOCALAPPDATA%\SA-Studio` settings / recent projects) and opens copies of projects only.
- No commit, push or new branch without the user's permission.
- Every milestone: run all tests, update the relevant `docs/` file, tell the user whether to reopen `run-viewer.bat` or just press Ctrl+F5.
- New shortcuts go in the `?` table and must not clash. Options inside a command beat general shortcuts.
- No fake API in the shim that real Civil 3D lacks (reference: `link-API-Reference.txt`). Civil 3D links are straight only.
- The web must render exactly like Civil 3D. The shim must never be more lenient than the real API (order, direction, missing links, etc.). Any difference found in Civil 3D is fixed in the shim first (so the web shows the same problem), with a test, then in the generator. To check that an API member exists, compile a probe against the real DLLs in `C:\Program Files\Autodesk\AutoCAD 2027`.
- Features that change spec data (points, links, shapes, parameters, conditions, variables, Arrays, etc.) are functions in the Logic API (`js/logicops.js`) first, then the UI calls them. The UI must not edit the spec directly. Update `docs/logic-api.md` each time. (Pure screen features such as panel size, colour, zoom are exempt.)
- When a round is finished, its prompt + design doc move to `docs/prompts/`.
- New features that need the PC (local files outside the project, running programs, Civil 3D, Claude Code) go behind a feature flag: services / endpoints inside the feature's `if` in `SA.Server/SaStudio.cs`, `needs` on their commands and palettes, a 404 case in `EditionTests` (skill `sa-edition-flags`, `docs/architecture.md`). Engine code (`SA.Engine`) never references ASP.NET.

## Language

| What | Language |
|---|---|
| `CLAUDE.md`, `README.md`, `docs/`, prompts, design docs, commit messages | English (the user's Thai answers are recorded in English) |
| New or edited code comments | English. Do not bulk-translate existing Thai comments |
| MCP tool descriptions and results | English |
| Web UI text, web messages, the `?` shortcut table | **Every sentence goes through `t()` / `tx()` (`js/i18n.js`) and is added to both tables** (EN default, TH = second table); key rules and glossary in `docs/i18n.md`. No Thai in page code (lint). Button / tool names stay English in both tables |
| Chat reports to the user | Thai, short |

## Token rules

- Read `docs/` files by topic. Never read the whole docs folder or old prompts unless the task needs them.
- Never `cat` or read whole generated `.cs` files: the `// sa-spec:` line is huge. Use grep, line ranges, or load the spec through the web / tests.
- Prefer `test-all.bat`. Read full logs only when something fails.
- When updating docs, edit the one relevant file. Do not rewrite unrelated sections.
- Keep reports to the user short.

## Tests

`test-all.bat` at the root runs the C# suite and every JS suite: one line per suite plus only the failures; full log in `SA.Tests/test-all.log`. Close the viewer first (it locks the build output). Details: `docs/testing.md`. Real Civil 3D (`build-c3d.bat`, `tests-civil3d/`): `docs/civil3d-testing.md`.

## Status

- Last finished: round 18 (Annotate rework: Annotate tab = Annotation (Select, Dimension, Text, Leader, Slope label) / Format (Text size, Decimals, Arrow, Slope format = defaults in the style file `dim { decimals, arrow, prefix, suffix }`, `slope { format }`, a style draft, no Undo) / Show (Annotations, Delete all annotations, Style palette …); free Dimension (aligned, Shift = h / v by the mouse offset, no decimals stored), Text (anchored or floating `at: { x, y }`), Leader (tip on a point or free `{ x, y }`), slope formats ratio (new default) / ratioHV / percent / degrees / auto, optional fields prefix / suffix / arrow / size / textAt / at / decimals (`null` clears = Format default); default arrow kept as Arrow (user); round 10 commands kept as aliases off the ribbon; Select state: annotation grips (`Grips.annGrips` pure, `annGripList` / `annGripPatch` page, also outside Edit), double-click edits a Text / Leader, full Properties, hover; Logic API fields + `sa_guide.md`; generated C# unchanged (test); version 0.18.0), M0-M5 (M0-M2 then M3-M5 unattended; choices and every test run in `report-prompt-18.log`). **M4 (Angle, Radius, Level) moved to round 18b** (shapes in design doc §6). Docs: `docs/display.md` (Annotate tab, "Select state: editing annotations (round 18)"), `docs/logic-api.md`, `docs/screen.md`, `docs/drawing-tools.md` pointer, `docs/i18n.md`. Prompt + design: `docs/prompts/prompt-18*.md`. Checklist (not run yet): `tests-manual/round18-checklist.md` (no Civil 3D check). Before it: round 17b (free corners for Offset Edges: `offsetSets[].free` corner keys `L2>L3`, chip `joined ⇄` / `free` / `free (auto)` in the Start ± / End ± cells of Edit Offset Set, a closed loop opens at a free corner, all free = None, Logic API `setOffsetCorner` / `updateOffsetSet { free }`; "On the line between 2 points" Mode Ratio t / Distance dl (`between { mode: "dl", dl }`, C# reuses `AlongLine` with `-(dl)`, old files byte-identical, conversion of plain numbers); Select tool `sel.tool` (arrow, key `V`, first in Home and Draw › Draw, Esc order in `Grips.escStep`) with grips: `js/grips.js` pure + `js/gripsui.js` page — free points / link ends / link middle through the Move op, grey derived points with a hint, Offset Edges line end grips → Start ± / End ± (grid step, Tab = typed value), image underlay picked by a click on the canvas with corner (scale, aspect kept) / centre (move) grips and Delete, double-click a set line = Edit Offset Set; version 0.17.1), M0-M5 unattended after the user's "continue" for M4 / M5 (choices and every test run in `report-prompt-17b.log`). Docs: `docs/drawing-tools.md` "Select tool and grips (round 17b)" + free corners in "Offset Edges (round 17)" + point type table, `docs/logic-api.md`, `docs/screen.md`, `docs/underlay.md`, `docs/i18n.md`, `sa_guide.md`. Prompt + design: `docs/prompts/prompt-17b*.md`. Checklists (not run yet): `tests-manual/round17b-checklist.md`, one section added to `tests-civil3d/round17-checklist.md`. Before it: round 17 (Offset Edges: tool `offset.edges` in Draw › Construct next to Offset, no default key; choose straight edges (click, inside a shape = all edges, or select first) → Enter → side (Inside / Outside for loops and shape edges) → associative set `O1` in `spec.offsetSets` whose lines are ordinary `offset` / `intersect` / new `alongLine` points + links with stable ids per key; Miter (fallback None when parallel or > 10 × distance) / None; per-edge distance and Start / End ± in Edit Offset Set…; Detach / Delete set; deleting a source edge rebuilds, deleting a line detaches; Logic API `addOffsetSet` / `updateOffsetSet` / `detachOffsetSet` / `removeOffsetSet`; `AlongLine` C# helper emitted only when used (old files stay untouched); Style palette now counts uncoded links (dashed needs a code; no code bug found); version 0.17.0), M0-M5 unattended (choices and every test run in `report-prompt-17.log`). Docs: `docs/drawing-tools.md` "Offset Edges (round 17)", `docs/logic-api.md`, `docs/code-generation.md`, `docs/display.md`, `docs/screen.md`, `sa_guide.md`. Prompt + design: `docs/prompts/prompt-17*.md`. Checklists (not run yet): `tests-manual/round17-checklist.md`, `tests-civil3d/round17-checklist.md`. Before it: round 16b (chat answers rendered as Markdown: `js/mdrender.js` + markdown-it 15.0.3 vendored in `wwwroot/lib/markdown/` (`docs/third-party.md`), HTML built from tokens with an allow-list, links http(s) only opened outside the app, no images, limits 200 KB / 200 rows / 30 columns, Copy / Copy table / ⋯ › Copy text, incremental render + 100 ms throttle while streaming, one Markdown sentence in the system prompt; `Ctrl+S` = the old `.cs` / code panel step then Save project when `*` (scratch / read-only: notice only; `js/savekey.js` pure plan), `Ctrl+Shift+S` = Save project as…; Ctrl+S also from the chat input; version 0.16.1), M0-M3 unattended (choices and every test run in `report-prompt-16b.log`). Desktop finding: the Drawer shell does not swallow `Ctrl+S` (`AreBrowserAcceleratorKeysEnabled = false` still delivers the key to the page). Docs: `docs/ai-chat.md` "Markdown in the answers", `docs/security.md` "Chat output", `docs/screen.md`, `docs/projects.md`. Prompt + design: `docs/prompts/prompt-16b*.md`. Checklist (not run yet): `tests-manual/round16b-checklist.md` (no Civil 3D check). Before it: round 16 (Reference tab: image underlays pinned behind the drawing in world coordinates; project key `underlays` with relative paths; server registry per project handle, `/api/underlay/attach|paste|register|image` (registered ids only, 50 MB, signature check); Calibrate in the Underlays palette (2+ points, Keep aspect / free affine, per-point error + RMS + "Check Xn", Pick on drawing, Offset / Elev frame of the status bar); Move / Scale / Rotate / Rotate 90-180, Lock, Show / Hide, Opacity, Make white transparent, Locate…, Remove; Undo for each; Pack tick box; feature flag `underlay` on in both editions; version 0.16.0), M0-M4 all unattended (choices and every test run in `report-prompt-16.log`). Docs: `docs/underlay.md`, `docs/security.md` "Underlay", `docs/screen.md`, `docs/projects.md`, `docs/architecture.md`. Prompt + design: `docs/prompts/prompt-16*.md`. Checklist (not run yet): `tests-manual/round16-checklist.md` (no Civil 3D check: nothing reaches the `.cs`). Before it: round 15 (Browser palette: library / shared folders as a machine setting `browserRoots` + the open project as roots, tree with `.cs` counts, thumbnails, search; drag / double-click copies `.cs` + `.png` into `<project>\lib\` with `origin { root, path, sha }` on the item; Save to library; Update from library with diff and `lib\.backup\`; ribbon tab Browser; Settings › Browser folders; feature flag `browser` on in both editions; overlays above floating palettes; version 0.15.0), M0-M5 all unattended (questions, choices and every test run in `report-prompt-15.log`). Docs: `docs/browser.md`, `docs/security.md` "Browser", `docs/projects.md`. Prompt + design: `docs/prompts/prompt-15*.md`. Checklists (not run yet): `tests-manual/round15-checklist.md`, `tests-civil3d/round15-checklist.md`. Before it: round 14 (whole UI from the string table `js/i18n.js`, English default, Thai in Settings › Language; machine setting `uiLang` + `sa-lang` meta; `tx()` / `tAll()`; MCP results English; C# messages and generated `.cs` text English, old Thai blocks still count as untouched; JS + C# lints; version 0.14.0), M0-M6 (M2-M6 unattended: questions, choices and every test run in `docs/prompts/prompt-14.log`). Docs: `docs/i18n.md`, `docs/code-generation.md` "Generated text and old files". Prompt + design: `docs/prompts/prompt-14*.md`. Checklists (not run yet): `tests-manual/round14-checklist.md`, `tests-civil3d/round14-checklist.md`. Before it: round 13 (Subassembly Drawer desktop shell in `D:\test_cad\Subassembly-Drawer\`; shared here: MCP url on 127.0.0.1, `js/host.js` bridge, New window, close question, native dialogs + `host.nativeDialogs`, setup check `/api/setup/check` + `js/setup.js`, Copy diagnostics; version 0.13.0), M0-M4. Docs: `docs/architecture.md` "Desktop app" / "Setup check", `docs/security.md` "Desktop bridge". Prompt + design: `docs/prompts/prompt-13*.md`. Manual checklist: `..\Subassembly-Drawer\tests-desktop\round13-checklist.md` (not run yet). Before it: round 12 (split core / host: `SA.Engine` + `SA.Server` + 5-line `SA.Web`; editions `desktop` / `web` with feature flags; version 0.12.0 in `Directory.Build.props`; no other behaviour change), M0-M4. Docs: `docs/architecture.md`. Prompt + design: `docs/prompts/prompt-12*.md`. Smoke host for round 13 (not committed): `D:\test_cad\_host-smoke\`. Before it: round 11b (chat attachments: images + text files, MCP tool `sa_attachment`, `{name}.chat-files\`). Before that: round 11 (in-app AI chat with the user's own Claude Code: Chat palette, `/api/ai/*`, proposal chips, `{name}.chat.json` history; API token + Host / Origin check on every `/api`). Docs: `docs/ai-chat.md`, `docs/security.md`. Prompt + design: `docs/prompts/prompt-11*.md`. History: `docs/history.md`. Before round 10: `docs/display.md`.
- Fix after round 18 (30 Nov): a subassembly that calls `RecordError` in Layout mode is drawn by Civil 3D as a red line in the assembly (RockPitchingBaseWeb, condition `ExtHit`). Simulator shows it (no geometry + Severe `RecordErrorInLayoutMode`), generated `Warn` / `Severe` skip Layout mode, old blocks still untouched; `SA.Tests/LayoutModeTests.cs`; `docs/civil3d-testing.md` "Round 18". To confirm in Civil 3D: Save the base in the web, rebuild, assembly shows the trapezoid.
- Fix after round 18 (30 Nov, 2): the Drawer hung on "Starting Subassembly Drawer…" (page renderer at 100% CPU) when the Chat palette was visible and the project's chat had many image attachments (RockPitchingRevetment: 20). `js/attach.js` `messageHtml` added a redraw callback per render per pending image, so renders doubled per image; now one wait per id + one coalesced redraw. Found by pausing the hung page through CDP in headless Edge; `docs/ai-chat.md` "Attachments". No automated test (browser-only code).
- The user's projects are in `D:\test_cad\SA-Projects\` (SR03, rock-pitching-compare); none left at the repo root.
- Round 8 Civil 3D checklist passed. Round 10 Civil 3D checklist (`tests-civil3d/round10-checklist.md`: a `.cs` with display data builds and draws the same) not run yet. Next: round 18b (Angle, Radius, Level annotations; design `docs/prompts/prompt-18-design.md` §6), then 19. Plan 28 Nov: 17 Offset Edges + rebar (done), 17b (done), 18 Annotate rework (done), 18b Angle / Radius / Level, 19 installer, 20 AI draws from an attached image, 21 icon generator (ideas: `docs/ideas/IDEA#2.md` queue). Before distributing (round 19): accept Anthropic's Commercial Terms (design doc 11 §1).
- Project skills: `sa-spec-change`, `sa-civil3d-parity`, `sa-add-command`, `sa-edition-flags` (in `.claude/skills/`). Generic agents `reviewer`, `test-runner` are user-level.
- Civil 3D results of each round (round 6 shape link order, round 7 `.atc` DLL path): `docs/civil3d-testing.md`.
- Not yet tested in real Civil 3D: the demo files listed in `docs/history.md`.

## Plan

Decided ideas: `docs/ideas/IDEA#1.md` (features, Thai) and **`docs/ideas/IDEA#2.md` (master plan: two products, round order, distribution; read it first)**. Read only the item for the current round. UI wireframes: Design canvas "SA Drawing Studio — UI wireframe" on claude.ai (the user shares screenshots).

| Round (7-10 done: `docs/history.md`) | Work |
|---|---|
| 11 | In-app AI chat (user's Claude Code, proposals, history, API token / Origin check, English text via `t()`) — done |
| 11b | Chat attachments (images + text files via MCP tool `sa_attachment`) — done |
| 12 | Split core / host + `edition` flags (web / desktop); web unchanged — done |
| 13 | **Subassembly Drawer** desktop shell (.NET + WebView2, separate repo) — done |
| 14 | Translate the whole UI (string table, English default, Thai optional) — done |
| 15 | Browser palette (IDEA#1 item 2) — done |
| 16 | Reference tab: image underlay (pin an image to the workspace by 2+ points, trace over it) — done |
| 16b | Markdown in the AI chat (tables etc.) + Ctrl+S saves the project — done |
| 17 | Offset Edges (associative parallel lines for chosen edges, per-edge edit, dashed by Style; used for rebar) — done |
| 17b | Free corners for Offset Edges (per-corner Joined / Free) + Select tool with grips (underlay, points, link ends, Offset Edges line ends) + between Mode dl — done |
| 18 | Annotate rework (one Annotation panel, free dimension, Text / Leader anywhere, slope formats, annotation grips) — done |
| 18b | Angle, Radius, Level annotations (moved from round 18 M4) |
| 19 | Installer, update, signing, distribution |
| 20 | AI draws from an attached image (reads the underlay calibration) |
| 21 | Icon generator (IDEA#1 item 5) |

Any time: `.pkt` experiment, app settings page. Later: public web (IDEA#2 section 5); keep **core** (spec, evaluator, CodeGenerator, shim, pages) separate from **host** (localhost, local files, local compile). Postponed: drawing from a CAD screenshot via MCP. SAC-style flowchart: `docs/prompts/prompt-flowchart-later.md`.

Full roadmap: Trello board "SA Drawing Studio".

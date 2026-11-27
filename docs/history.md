# Project history (rounds 3 to 13)

Condensed from the old `CLAUDE.md`. Prompts and design docs of each round are in `docs/prompts/`. Rounds 1, 2, 3 and 3b were finished in commit `ha`. Feature details are in the topic docs (see `README.md`).

## Not yet tested in real Civil 3D

`tests-civil3d/round3-demo.cs`, `round4-demo.cs`, `round4c-base.cs`, `round4c-body.cs`, `round5-demo.cs`, `round5b-demo.cs`, and the round 6 files `base_rock-pitching-web.cs`, `body_rock-pitching-web.cs`, `pavement-assembly.cs` (now the SR03 project in `D:\test_cad\SA-Projects\SR03\`; `tests-civil3d/round6-checklist.md`). Round 7: the Build dialog output (`.atc`, icons, Copy-to, source package) in `tests-civil3d/round7-checklist.md`. (`round4b-demo` was deleted together with Max / Min.)

## Round 4: Logic style ก (`prompt-4.md`, `prompt-4-design.md`)

All answers "as proposed". Repo cleaned up (bin/obj no longer tracked).

- M1: condition expressions, `P3.x/y`, `ground()`, `exists()`, `hasGround()` in JS / C# (`cond.test.js`, `ExprTests.cs`, drawing-cases 31–35).
- M2: if / switch / nested branches + `firstOf` in JS / C# + minimal "เกิดเมื่อ" UI (`logic.test.js`, cases 36–44). Originally firstOf was auxiliary only and real links after branches had to start from points in each branch; round 4c M3 changed this (firstOf aux = "real end", can be a real link end if all listed points are real).
- M3: "ถ้าตัด / ถม" button (`Spec.addCutFill`; cases 45–49).
- M4: Logic tab (live values, branch tree, rename / delete), show all cases (`evaluate` + `allBranches`), branch tags in the tree, scenario branch coverage, `B` = draw into branch, "เกิดเมื่อ" on several objects.
- M5: hand-edited files outside the block + branches (`DrawingTests`), codelink for conditions / branches, `round4-demo.cs` + checklist (cases 50–54).
- Proposal not done (prompt-4 item 6): show in the Logic tab which `if` line hand-written code enters. Separate task if the user wants it.

## Round 4b: Max / Min (`prompt-4b.md`, `prompt-4b-design.md`)

Button "Max / Min" controlling vertical / perpendicular-to-ground / length / horizontal distance. `p.limit` in evaluate, C# `Limit()`, `limited()`, live preview dialog (`js/limit.js`), Rotate refused for limited points. **Removed in round 4c M1.**

## Round 4c (`prompt-4c.md`, `prompt-4c-design.md`)

Decisions: button names in English (other text Thai) · Offset ticks Aux itself · Intersect asks trim / no trim every time.

- M1: Max / Min removed (commit `ea9dd1a`; old data dropped on load with one notice; `limited()` = "no such function") · Parameter table `positive` (> 0 → Severe + default), min / max, warning when default conflicts, Parameter button (`Spec.setParamBounds` / `paramBoundsIssue`) · English button names.
- M2: point type `offset` (JS + C# `Offset()`), `Spec.addOffset` / `addIntersect`, Intersect tool (`I`; T trim-extend, N no trim, no default), Offset tool (`O`) (`offset.test.js` against ParallelY of body_rock-pitching; cases 58–60).
- M3: Extend to Surface: `extendToGround` (not floating / no ground = silently off, `Spec.GROUND_OFF`), C# `ExtendToGround()`, link `optional` in shapes (C# `Opt()`), real end (`Spec.isAlias` / `auxEnd`, C# alias Point var), `Spec.addExtendToGround` (`extend.test.js`, cases 61–67).
- M4: Clipped Surface Link: link `followClipped` (flat `refLink` | `refLevel`, not `ref: {}` as drafted; side below / above; codes / codesGround / codesLine) = `Spec.clipPath` + C# `FollowClipped()` (Link[]). DrawingTests now compare link codes (`clip.test.js` against BuildBottom, cases 68–74).
- M5: Array: `spec.arrays`, `Spec.addArray` / `updateArray` / `rebuildArray` / `arrayOf` (set k = delta from the same point of the previous set; n includes the original; join share | link); deleting a member asks, then dissolves. No C# changes (`array.test.js`, cases 75–76).
- M6: base / body rock-pitching redrawn with tools only → `tests-civil3d/round4c-base.cs` / `round4c-body.cs`; sequence in `buildBase()` / `buildBody()`; `RockPitchingTests.cs` runs them against the real files: 15 grounds × Right / Left × 4 value sets match in points / links / shapes / codes (known difference: body end line hitting ground past the origin). Fixed M2 bug: Offset distance as a +/- expression lacked parentheses in C# (case 77).

## Round 4d (`prompt-4d.md`)

Resizable left / right panels (`js/panes.js`, `--lw` / `--rw`, `state.leftW` / `rightW`, double-click = 280 / 300, workspace ≥ 320), full-name tooltips in the tree, split panes (left tree / Scenarios, right Drawer / Properties; dividers `state.drawerH` / `scH`; fold `drawerFold` / `scFold`).

## Round 4e (`prompt-4e.md`, `prompt-4e-design.md`)

- M1: close buttons. Root cause: CSS `.ghost{pointer-events:none}` for SVG preview hit `button.ghost` → `:where(svg) .ghost`. `cancelDialog()` (× / cancel / Esc / background; background does not close with pending values, `#dlg-note`), × in `#dyn`.
- M2: parameter value type `unit` (number | slope | length | percent: `Spec.UNITS` / `fmtParam` / `parseUnitValue` / `setParamUnit`, C# `Unit` + `UnitPre` / `UnitSuf`), matching warning text web = C#, ↗ ↘ slope fields (`Spec.slopeRead` / `slopeWrite`, stored expression unchanged) (`slope.test.js`, cases 78–81).
- M3: `base_rock-pitching-web.cs` / `body_rock-pitching-web.cs` saved through `/api/drawing/save`; body lower point = Extend to Surface on a vertical (replaces min()); `rock-pitching-compare.assembly.json`.
- Fix: a project item holding only `file` of a web-generated file now reads sa-spec on Edit (`enterEdit` → `loadSpecFromFile` → `enterEditNow`); it used to get an empty spec that Save could overwrite.

## Round 5 (`prompt-5.md`, `prompt-5-design.md`)

Item 1, user's choice "style 2": Points / Links / Shapes list everything with a coloured branch tag, and objects also appear under their branch.

- M1: `js/logicops.js` (`Logic.*` returns `{ ok, error }`; error = spec unchanged; wraps 4c / 4e functions; describe). UI calls the API; `specEdit` shows errors in the banner. Daylight Cut/Fill dialog got slope-style fields (`Spec.slopeMagnitude`, direction locked; number = x as before) (`logicops.test.js`, cases 82–83).
- M2: Conditions tree (`js/condtree.js`: treeConditions / updateTreeLive / condDialog / condCtxItems, drag = setBranch), live chips, + Condition / + Switch, elif, case ↑↓, double-click edit.
- M3: Variables: `spec.logic.variables` (rules if / elif, first wins, warn `{name}`, error); evaluate via getters in env; C# `VariableLines` (double + if / else if; point references = double? through Val + `VN()` only when used); Logic.addVariable / edit / rename / remove / move / variableUses (cycles through variables / points = error) (cases 84–90; RockPitchingTests: base + DepthUsed = real file).
- M4: Logic.toText (Thai pseudo-code + current values) / Logic.diffText (+ - ~); table / text buttons + copy (`logictext.test.js`).
- M5: `round5-demo.cs` (+ assembly, checklist) built with the Logic API only (`buildRound5()`, cases 91–95).
- Known limits: berm has one level only (Loop came in 5b) · branchRisks does not trace points referenced through variables.

## Round 5b: Loop (`prompt-5b.md`, `prompt-5b-design.md`)

Decisions: style ก (build up to the max, occur by count), nMax 10 (max 50), N < 1 = 1, `i` of the original = 0, Array button + Loop tick, C# as an if per set, `i` only in dx / dy, N not computable = 1 + warning, N rounding `loop.nRound` (round .5 away from zero), ℹ (web only) vs ⚠ levels. Other places that substitute values were listed as a proposal in the design doc, not changed.

- M1: `floor / ceil / round` (JS + C#), `arrays[].loop` in evaluate (`loopN`; set k off when k ≥ N) + C# (`LoopN`, `N_A1 > k` gate, DrawingSpec.Arrays), Logic `updateArray` / `setArrayLoop` / `removeArray`, Array dialog + Properties + live preview, Messages ℹ / ×n / click = select (`loop.test.js`, cases 96–104 comparing `loopMsgs`).
- M2: `i` (substituted on build / edit, `Spec.withI`, Expr `allowI`, reserved name), `lastOf` (firstOf of last set → original, `refreshLastOf`, does not block rebuild, C# FirstOf), `Logic.addLastOf`, `count(A1)` (JS `ctx.count`, C# `ExprScope.ArrayCount`, TopoOrder `LoopDeps`), branchRisks for references to sets 2.. (branch "A1#k"), ⚠ also on always-occurring objects (cases 105–108).
- M3: Arrays tree (`treeArrays`: ×N + ℹ / ⚠ live, ✓ / –, click selects), "A1 ×N" label (`.arr-lbl`), ghost for non-occurring sets (`Spec.offLabel`), scenarios (`scenarioEval` / `scenarioLoops`, `logicCoverage().loops / loopMiss`), toText Arrays + shortened members, diffText for Arrays. Fixed: scenario snapshot shared live params (now a deep copy).
- M4: `round5b-demo.cs` (+ assembly, `round5b-checklist.md`): fill embankment, Variable FillH + HighFill › Loop A1 (`buildRound5b()`, cases 109–114), Array in an inactive branch shows – (`arrOff`).

## Round 5c: token housekeeping (`prompt-5c.md`, `prompt-5c-notes.md`)

Finished prompts moved to `docs/prompts/`, `test-all.bat`, tests moved to locked copies in `SA.Tests/fixtures/`, README split into English `docs/`, this file and a slim `CLAUDE.md`.

## Round 6: MCP (`prompt-6.md`, `prompt-6-design.md`)

Decisions: Claude Code first, Desktop via a stdio bridge (Desktop's custom connectors cannot reach localhost); AI tab; a user edit cancels a pending proposal; Accept all / Reject / Step through only; bottom boundary = lower envelope of real links; test fixtures locked before the user added Datum.

- M1: Logic API drawing functions, `applyBatch` (`${name.path}` references, all or nothing), `Logic.META` as the one source for `catalog()` and the doc table.
- M2: `/mcp` in SA.Web (SDK `ModelContextProtocol.AspNetCore` 2.4.0, stateless), WebSocket to the page, 7 read-only tools, `js/boundary.js`, Host / Origin checks.
- M3: proposals (`js/proposal.js`, `js/aipanel.js`), `sa_new` / `sa_apply` / `sa_scenarios` / `sa_proposal`, AI tab and overlay; `diffText` reports code and definition edits.
- M4: `sa_guide` / `edit_logic`, `SA.Mcp/bridge.js`, `SA.Tests/e2e/mcp-e2e.js`. The user then edited the 3 files through the web.
- M5: `build-c3d.bat`, `tests-civil3d/round6-checklist.md`. The 3 files compile against the real Civil 3D 2027 API.
- Known at the end of M5: by `sa_check`, `body` lacks `Datum` on L13 and L10, and `pavement` on L57 (and more when the ground is above the whole section). Left for the user to judge in Civil 3D.
- Postponed: drawing from a CAD screenshot.

## Round 7: Build dialog, report, .atc, source package (`prompt-7.md`, `prompt-7-design.md`)

Decisions: all as proposed; same-named DLL in another folder = an OK / Cancel box like a file-replace prompt; two `.atc` files like the stock catalogs (Catalog → Category); icons fitted into 256 px, declared 64 × 64; Copy-to only for the newest ticked year.

- M0: stock `.atc` read (BasicLane in the Road Catalog, literal-text tools in the SAC / XAML catalogs), design doc.
- M1: build engine `SA.Engine/Build/` (Civil 3D / TFM / SDK detection, generated `.csproj`, `dotnet build`, error summary, locked DLL, `build-manifest.json`, machine build history), `/api/build*`.
- M2: Build dialog `js/build.js`, server-side pre-build checks (`BuildEngine.Check`, also MCP `sa_build_check`), namespace / class rename (Logic API `setClassName` + Roslyn rename outside SA-DRAWING), Copy-to machine setting.
- M3: parameter description / options (Logic API `setParamInfo`, Parameter card), `.atc` with stable GUIDs (`AtcWriter`), icons drawn on the server (`IconRenderer`), locked expected `.atc`.
- M4: `report.md` (also shown in the dialog), Copy-to after build, source package zip with `build.bat` (tested by building the unpacked zip).
- M5: `tests-civil3d/round7-checklist.md`. User's Civil 3D run: the bare DLL name did not load, so the `.atc` now always uses the full path (source package: `build.bat` writes it); Side shows as a Right / Left list; re-adding the catalog duplicates the tools (open). Thai text and Bool parameters not checked yet.

## Round 8: project folders (`prompt-8.md`, `prompt-8-design.md`)

Answers: 1-7 as proposed; 8 changed to one project per browser tab (handle in every request, MCP lists tabs, second tab read-only); 9: edits while a scenario is active are temporary (`*`, "อัปเดต", ask on switch). Root files: SR03 and rock-pitching-compare moved to `D:\test_cad\SA-Projects\`, `test2.cs` deleted, `build-c3d.bat` builds the snapshot `tests-civil3d/round6/`.

- M0: confirmed the scenario bug (a scenario was a whole-workspace snapshot, applying it reverted the drawing); several codes per object was not a bug.
- M1: server `SA.Engine/Projects/` + `SA.Server/Projects/ProjectApi.cs` (paths, v1 / v2 → v3 with drafts, per-tab registry, fs list, open / new / save / relink, settings); every file endpoint, Build and MCP follow the tab's project.
- M2: page `js/project.js` + `fetch` wrapper in `core.js`: web file dialog, Open / Save / Save as / New / Recent, "ตั้งค่า…" (Copy-to moved there), title `*`, read-only tab, migration questions, "ไฟล์หาย" + relink; workspace per tab (sessionStorage).
- M3: scenarios in the project file (`js/scenarios.js`): ground / differing values / mode only, Default, pending edits, export / import, old-scenario import dialog; the old snapshot code removed.
- M4: Pack project (zip, outside files into `ext\`), `.atc` palette (`<DLL>_palette.atc`), user files moved, CLAUDE.md rules.
- M5: `docs/projects.md`, `tests-civil3d/round8-checklist.md`.

## Round 9: new UI shell (`prompt-9.md`, `prompt-9-design.md`)

No Figma pass. Answers: all as proposed (Code palette tabbed with Properties, floating palettes, Build not in Quick Access, ribbon minimise remembered, dead placeholders removed; Mirror in Home › Assembly, ถ้าตัด / ถม = Daylight Cut/Fill in both panels, Regular Polygon added).

- M0: inventory of every UI entry point → new place (design doc §1), dockview-core check (MIT, UMD, floating built in).
- M1: command registry `js/commands.js`, `js/ribbon.js` (title row, ไฟล์ menu, Quick Access, Home / View / Output / AI); keyboard through the registry; Tabler icons vendored.
- M2: contextual Draw / Modify / Logic + Finish, Edit flow (switch to Draw, return), Drawer removed (its SVGs are the Draw icons), styled tooltips with the reason a button is off, ribbon minimise.
- M3: dockview palettes (`js/dock.js`, `lib/dockview`), layout per machine + Reset layout, View › Palettes, `panes.js` removed; MCP e2e passes (its helper fixed for the two-block `sa_status` of round 8).
- M4: `?` table generated from the registry, narrow window (ribbon scrolls, palette minimum sizes), old layout state dropped, `docs/screen.md` rewritten, `SA.Tests/e2e/ui-smoke.js` (headless Chrome / Edge, Playwright not installed).

## Round 10: web display (`prompt-10.md`, `prompt-10-design.md`)

Answers: all as proposed (fixed screen line weights, 11 px screen-constant text, 2 decimals, Style palette behind Properties, annotation outside Edit = unsaved ●, slope `auto` at 5 %); Ctrl+S outside Edit saves the selected ● item; Civil 3D preview = neutral grey; stable hash-based automatic colours. Changed during M2-M3: a parameter rename renames an explicit dimension label; only dimensions can span two items; Civil 3D preview also hides point ids while editing.

- M0: no server path dropped sa-spec `display` (`SpecLine` keeps every key); design doc with data shapes, resolution order, ops.
- M1: style by code (`js/style.js`, `{name}.style.json`, `styleFile` in the project file, "ไฟล์หาย", Pack `ext\`), Style palette, Properties › Display overrides, View › Show › Style, neutral Civil 3D preview, `DrawingSpec.Display`.
- M2: Annotate tab, dimensions h / v / aligned with the automatic parameter label, slope labels (`js/display.js`, `js/annot.js`), Logic ops, cascades, View › Show › Annotations.
- M3: notes (leader, `{expression}`), cross-item dimensions in the project file (`projEdit`), point names, Side Left / branch ghosts, MCP proposals with annotations.
- M4: `docs/display.md` completed, `tests-civil3d/round10-checklist.md` (display data must not change what Civil 3D draws).

## Round 11: in-app AI chat + API token (`prompt-11.md`, `prompt-11-design.md`)

M0 checked Anthropic's rules (legal-and-compliance page): an end user may sign in to the unmodified Claude Code with their own plan, also when another program runs it; distributing it in a product needs the Commercial Terms (before round 15). Answers: all as proposed. Found on the way: `--safe-mode` drops our MCP server and `--bare` ignores the plan login (neither used); the user's `"agent"` setting leaked into the child (fixed with `--setting-sources ""`); the sa-studio MCP note "answer in Thai" made Claude answer English questions in Thai (the chat's system prompt overrides it).

- M1: Host / Origin check on every request, `X-SA-Token` on every `/api/*` (meta in `index.html`), `api()` in `core.js`, stale tab = "reload" ([security.md](security.md)).
- M2: provider interface, `ClaudeCodeProvider` (headless, stream-json, only `sa_*` tools), `/api/ai/*` (SSE), `Features:Ai`, `js/i18n.js` `t()`, Chat palette + `ai.chat`, fake `claude` for tests.
- M3: proposal chips, plain activity lines, stale-session fallback (last 6 messages), kill on tab close and Job Object kill-on-close.
- M4: `{name}.chat.json` history, New chat / Clear / delete message, Pack option, read-only tab, Save as copy ([ai-chat.md](ai-chat.md)).

## Round 11b: chat attachments (`prompt-11b.md`, `prompt-11b-design.md`)

M0 found in the round-11 session files that an image returned by an MCP tool reaches the model in headless Claude Code (and that Claude Code keeps its own copy of it), and that text results over ~50 000 characters are spilled to a file the chat cannot read. Answers: all as proposed, plus a notice when an image is reduced below 1568 px, text parts that state range / total / next offset, and a doc note that Clear does not remove Claude Code's copy.

- M1: `js/attach.js`: tray, 📎 / paste / drop, type by content, resize (1568 → 1280 → 1024, PNG stays PNG), thumbnails, large view.
- M2: MCP tool `sa_attachment` (page memory; text in 40 000-character parts), metadata block on stdin, system prompt rules, `Forward` image type. Real check: a 1.4 MB image reached the model.
- M3: `{name}.chat-files\` (`SA.Engine/Ai/ChatFiles.cs`), `/api/ai/attachment`, reload fallback, prune on Clear / delete, Save as, Pack, 50 MB guard.
- M4: docs.

## Round 12: split core / host + editions (`prompt-12.md`, `prompt-12-design.md`)

M0 baseline 719 tests; inventory (file → project, path references, every disk access, `LocalRoslynDir` broken since round 6 because the MCP package sat in its condition); spike outside the repo proved a Razor class library can serve the UI at the site root in Development and in a non-Development host, with the `dotnet watch` edit loop. Answers: all as proposed (+ `/api/build/source` off with Build in the web edition).

- M1: `SA.Engine` (no ASP.NET) by `git mv`; Roslyn + `LocalRoslynDir` moved there (MCP package unconditional: the switch builds again); `Directory.Build.props` (0.12.0).
- M2: `SA.Server` (Razor class library, UI as static web assets); `Program.cs` → `SaStudio.cs` (`AddSaStudio` / `UseSaStudio`, endpoint groups, bodies unchanged); `SA.Web` = 5-line host.
- M3: editions `desktop` / `web`: endpoints not mapped and services not started when a feature is off, `/api/info` + `sa-edition` meta, `needs` in the command registry, hidden palettes, `run-viewer-web.bat`, `EditionTests`.
- M4: smoke host outside the repo (`D:\test_cad\_host-smoke\`), [architecture.md](architecture.md).

## Round 13: Subassembly Drawer desktop shell (`prompt-13.md`, `prompt-13-design.md`)

All answers "as proposed". New repo `D:\test_cad\Subassembly-Drawer` (WinForms + WebView2, `SA.Server` in-process on 127.0.0.1:5151). Shared changes here: MCP url on `127.0.0.1` (M1), `js/host.js` bridge + New window / fresh windows / close question (M2), native dialogs + `host.nativeDialogs` (M3), setup check (`/api/setup/check`, `js/setup.js`), Copy diagnostics, version 0.13.0 (M4). Keys and native dialogs by eye: `tests-desktop/round13-checklist.md` in the desktop repo.

## Round 14: translate the whole UI (`prompt-14.md`, `prompt-14-design.md`)

All answers "as proposed"; M2-M6 ran unattended (every question and test run: `docs/prompts/prompt-14.log`). Every UI sentence comes from `js/i18n.js` (EN default, TH full second table, ~2,000 keys); machine setting `uiLang` + `<meta name="sa-lang">`, Settings › Language reloads the page; `tx()` / `tAll()`; MCP results always English; C# messages and generated `.cs` text English (old Thai blocks still count as untouched); JS and C# lints keep Thai out of code. Version 0.14.0. Docs: `docs/i18n.md`, `docs/code-generation.md`. Checklists: `tests-manual/round14-checklist.md`, `tests-civil3d/round14-checklist.md` (not run yet).

## Long-term plan notes

- A SAC-style flowchart is postponed to the public web phase and must edit **the same data** as style ก (`docs/prompts/prompt-flowchart-later.md`).
- Public web later: accounts, sandboxed C# compile, user-supplied AI key, Chat / Code modes. So keep **core** (spec, evaluator, CodeGenerator, shim, pages) clearly separate from **host** (localhost, local files, local compile). Round 12 made the split inside one repo (`SA.Engine` / `SA.Server` / hosts, [architecture.md](architecture.md)).
- Second machine (no longer used): desktop-3l6r773, `D:\Yo\Subassembly-WebViewer`.
- Before node was installed, JS tests ran in the browser with simulated `require` and `eval-cli.js` results fed through a temporary `node.exe` stand-in (method in `docs/prompts/prompt-4-design.md`).

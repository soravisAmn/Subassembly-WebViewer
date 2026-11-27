# Round 14: translate the whole UI (English default, Thai optional)

> How to use: tell Claude Code "Read CLAUDE.md and prompt-14.md, then do Milestone 0".
> One milestone at a time; stop after each so the user can check. Report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). The desktop app (`Subassembly-Drawer`) needs no code change; after this round the user runs `build-desktop.bat` to pick up the new UI.

## 0. Context

- Read `CLAUDE.md` first, then `docs/ideas/IDEA#2.md` (sections 3 and 4.2: English UI was decided for distribution) and `docs/architecture.md` ("UI static assets", editions).
- **Goal:** every sentence the user sees comes from a string table. **English is the default.** **Thai stays available** as a language the user can pick (Settings). Today ~all UI text written before round 11 is Thai and sits inside the code; rounds 11–13 already use `t("key")` with an English table in `SA.Server/wwwroot/js/i18n.js` (EN only, ~200 keys). This round moves everything else there and adds the Thai table.
- **This is a mechanical, high-volume round. The risk is breaking behaviour while moving text** (a lost `${var}`, a changed id, text that tests compare). Move text, never logic. The Thai UI after the round must look and behave exactly as before.
- Rules from earlier rounds still apply: no behaviour change, no commit / push without permission, CRLF, localhost only, never touch the user's project files in tests.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | **English is the default** language of the product (decided in IDEA#2 for distribution to colleagues) |
| 2 | **Thai is optional**: selectable in Settings, kept as a full second table (not dropped) |
| 3 | Round order is fixed: this round before the installer (round 15) |

### Current state (checked in code, after round 13)

| Item | What |
|---|---|
| `SA.Server/wwwroot/js/i18n.js` | 132 lines. `const I18N = { EN: {…} }`, `t(key, vars)` replaces `{name}` with vars, unknown key returns the key itself. `module.exports = { t, I18N }` for node tests. **No Thai table, no language setting.** |
| Thai in JS (lines containing Thai, comments included) | `ui.js` 584 (145 comments) · `spec.js` 364 (230) · `draw.js` 267 (140) · `logicops.js` 150 (52) · `commands.js` 141 (4) · `condtree.js` 124 (27) · `cmd.js` 92 (43) · `expr.js` 77 (27) · `workspace.js` 76 (43) · `project.js` 74 (2) · plus smaller ones in other `js/*.js` and `index.html` (labels, `title=` tooltips, placeholders) |
| Thai in C# (user-visible) | `SA.Engine/Drawing/CodeGenerator.cs` (134 string lines: `FormatException` messages, **text written into the generated `.cs`**), `SpecExpr.cs`, `SA.Engine/Build/BuildChecks.cs` and other `Build/*`, `SA.Server/Projects/ProjectApi.cs` (messages returned to the page), `SaStudio.cs` |
| Generated `.cs` text | `CodeGenerator.cs:34` `BeginLine` = `BeginMark + " (สร้างโดย SA Drawing Studio …) ====="`; lines 63–66 file header comments (new files); `:188` parameter description suffix `, ไม่น้อยกว่า N` / `, ไม่เกิน N` — **this text ends up in the DLL and in Civil 3D's parameter UI** |
| Marker detection | `CodeGenerator.cs:1610` finds the block by `BeginMark` = `// ===== SA-DRAWING BEGIN` (prefix only) and `EndMark` — the Thai tail of the line is not needed to read a file |
| Tests that compare Thai | `SA.Tests/BuildTests.cs` (157 Thai lines), `ProjectTests.cs` (119), `DrawingTests.cs` (69), `SA.Tests/js/logicops.test.js` (175), `logic.test.js`, `loop.test.js`, `cond.test.js`, `arc.test.js`, `drawing-cases.json` (178), golden `.cs` under `SA.Tests/fixtures/` (they contain Thai comments / the begin line) — **M0 separates "asserts the message" from "Thai is only data"** |
| Settings | `/api/settings` (machine settings in `%LOCALAPPDATA%\SA-Studio\`; the desktop app uses its own folder), page token / `<meta name="sa-edition">` already injected into `index.html` by the server |
| `<html lang="th">` | `index.html:2` |
| AI chat | MCP output and the chat system prompt are English; Claude answers in the language the user writes in |

Files to read by topic: `SA.Server/wwwroot/js/i18n.js`, `SA.Server/wwwroot/js/edition.js` (how a meta value is read at startup), `SA.Server/wwwroot/js/commands.js` + `ribbon.js` + `cmd.js` (registry: labels, tips, `needs` reasons), `SA.Server/Projects/ProjectApi.cs` (settings endpoints, `SettingsView`), `SA.Server/SaStudio.cs` (index.html injection), `SA.Engine/Drawing/CodeGenerator.cs` (begin / end marks, header, descriptions), `docs/code-generation.md`, `docs/testing.md`, `docs/screen.md`.

## 1. String table and language switch

- `I18N = { EN: {…}, TH: {…} }`. **Both tables must have exactly the same keys and the same `{var}` names.** `t()` looks in the chosen language, **falls back to EN**, then to the key itself (never throws).
- **Never build a sentence from fragments** (`"Delete " + name + "?"`). One key = one whole sentence with `{vars}` (word order differs between languages). Counts: write keys that read well for any n ("{n} point(s)" is not acceptable in the Thai table either; write `points.one` / `points.other` only when the wording really differs, otherwise a neutral form such as "Points: {n}").
- **Key naming:** `area.thing` in lower camel (`cmd.proj.open`, `draw.point.prompt`, `spec.param.dupName`). Keys follow the code area, not the English text (so changing the wording does not rename the key). Command registry: `cmd.<id>` = label, `cmd.<id>.tip` = tooltip, `cmd.<id>.why.<reason>` for `needs` reasons; the registry stops carrying text and `ribbon.js` resolves them (M0 confirms the least invasive way; the registry tests must still pass).
- **Static text in `index.html`:** `data-i18n="key"` (text), `data-i18n-title`, `data-i18n-placeholder`, `data-i18n-aria`. A small `applyStaticText()` runs once at startup (before the first render, no flash of the wrong language) and sets `<html lang>`.
- **Language setting `uiLang` = `en` | `th`**, default `en`:
  - desktop edition: machine setting via `/api/settings` (so it is the same in every window and survives the random port); the server injects `<meta name="sa-lang" content="en|th">` into `index.html` (like `sa-edition`), so the page knows its language synchronously.
  - web edition (no machine settings): `localStorage` (wrapped in try/catch) with `?lang=th` as a one-off override; default `en`.
  - **Settings dialog:** a "Language" dropdown (English / ไทย — each name written in its own language). Changing it saves the setting and **reloads the page** (no live re-render; unsaved work is protected by the existing draft / close guards — the reload goes through the same path as F5).
- Numbers, units, code, file names, command names the user types (`rect`, `fill` …), AutoCAD-style prompts that are part of the command syntax stay as they are. Technical terms that are the same in both languages (Surface, Edit, Import .cs, Subassembly, Civil 3D, OSNAP, Code, Link, Point, Shape) stay English in the Thai table too, as today.
- **Thai table = the existing Thai text moved verbatim** (do not reword it; the user knows these sentences). **English table = Claude's translation**: short, plain, AutoCAD / Civil 3D vocabulary (same words the Civil 3D docs use for point / link / shape / offset / elevation / baseline / daylight), consistent across the app (one word per concept; keep a glossary in `docs/i18n.md`). Keys already added in rounds 11–13 (EN only) get a Thai translation written by Claude.
- Text built by the server and shown by the page (`message` fields, Build issues, spec / expression errors): see section 3.

## 2. How to migrate a file (the same recipe every time)

1. List the Thai **non-comment** text in the file (string literals, template literals with `${}`, HTML in templates, `title=` / `placeholder=` attributes, `textContent` / `innerHTML` assignments, `alert / confirm / prompt` calls).
2. For each, add a key to **both** tables (TH = the old Thai text with `${expr}` turned into `{name}`; EN = the translation), replace the literal with `t("key", { name: expr })`. **Keep HTML-escaping exactly where it was** (`esc()` on user data before it goes into a template; do not put raw user text into the table text). If a string contains markup (`<b>…</b>`), keep the markup in the table text and escape only the vars.
3. Do **not** change ids, class names, data attributes, event wiring, or any logic. Do **not** translate or move comments (see M0 question 6).
4. Run the suites; fix tests that assert Thai text by making them assert the key or the English text (never by loosening a check).
5. The lint (section 4) allow-list loses that file.

Dynamic keys (`t("cmd." + id + ".tip")`, `t("chat.tool." + name)`) are allowed only for the documented prefixes; each prefix gets a test that every id that can occur has a key.

## 3. Server side: C# messages and the generated `.cs`

- **Server messages** (exceptions and `message` fields returned to the page — `ProjectApi`, `BuildChecks` and other `Build/*`, `SpecExpr`, `CodeGenerator` validation, `SaStudio`): this round they become **English only** (no table on the server). They still show inside the page's own wording (`t("build.failed", { text })`), so Thai users see Thai sentences around an English reason. M0 lists which are **codes the page can map** cheaply (an existing `code` / `kind` field such as the Build issue `code`) — those get a `t("server.<code>")` mapping on the page in both languages; the rest stay English. Do not invent a new error protocol.
- **Generated `.cs` text becomes English**, because it ends up in files colleagues read and in Civil 3D:
  - `BeginLine` tail, the file header comments (`:63–66`), and the parameter description suffix (`, ไม่น้อยกว่า N` → `, min N`, `, ไม่เกิน N` → `, max N` — exact wording decided in M0 so it reads naturally in Civil 3D's parameter grid).
  - **The reader keeps working on old files:** it keeps finding the block by the unchanged `BeginMark` prefix; the old Thai begin line is accepted and is replaced by the new English line the next time the block is written. A test with a file that has the **old Thai** begin line + Thai header must open, show the same drawing, and save without losing the hand-written code outside the block.
  - This changes the generated text of **existing projects on their next save** (a one-time diff in the user's `.cs`). Tell the user in the report. Golden fixtures that contain the old text are regenerated **only for these lines**; show the diff and confirm that nothing else in them changed.
  - **Civil 3D check (the user runs, the checklist in M6):** Build one project and load the DLL; parameter descriptions show the new text; behaviour is unchanged.
- C# tests that assert Thai message text: assert the English text, or better a stable `code` where one exists.
- AI side: check `SA.Server/Ai` prompts and MCP texts are English (they should be). Add one sentence to the chat system prompt: "Reply in the language the user writes in; the UI language is `{lang}`" (read from the setting) — M0 confirms where the prompt lives and whether this is safe with the attachment flow.

## 4. Tests (and the lint that keeps it translated)

- `SA.Tests/js/i18n.test.js` (new):
  1. **Parity:** `EN` and `TH` have the same key set and the same `{var}` set per key.
  2. **Used keys exist:** every literal `t("…")` / `data-i18n*="…"` in `js/*.js` and `index.html` exists in both tables (a small scanner; dynamic-key prefixes are checked by their own tests).
  3. **No Thai outside the table:** no Thai character in JS **code** (strings, templates) or in `index.html` text / attributes, except `i18n.js` (TH table) and files still on the allow-list. Comments are ignored. The allow-list starts as the current state (M1) and **must be empty at the end (M6)**; each milestone removes the files it migrated.
  4. `t()` behaviour: language switch, EN fallback, `{var}`, missing key.
  5. Both tables render every key with sample vars without `undefined` / `{x}` left over.
- `SA.Tests` (C#): a lint test that fails on Thai in **non-comment** string literals in `SA.Engine`, `SA.Server`, `SA.Core`, `SA.Civil3DShim` (same allow-list rule, empty at the end). Old-file compatibility test (section 3). Settings: `uiLang` saved / loaded / invalid value ignored; `<meta name="sa-lang">` injected; desktop and web edition defaults.
- Existing suites keep passing (`test-all.bat`). **Fixtures only; never the user's projects.**
- Manual checklist `tests-manual/round14-checklist.md` (new folder; the user runs it, ~20 min): switch to Thai and compare with the pre-round look (screens listed per ribbon tab, right-click menus, every dialog, Build report, Setup check, the chat panel); switch to English and walk the same list looking for leftover Thai, cut-off text (English is usually longer: buttons, ribbon labels, table columns), and wrong wording; keyboard shortcuts / commands typed in the command line still work in both; reload keeps the language; desktop app after `build-desktop.bat`.

## 5. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. **Inventory** (script output kept short): per file, Thai lines split into comments / strings / templates / HTML attributes; every `alert / confirm / prompt`; dynamic text built by concatenation; HTML templates with `${}`; tests and fixtures that depend on Thai text; the command registry text fields; places that read text back from the DOM (`textContent` compared to a Thai string — these are bugs waiting to happen; list them); `SA.Server/Ai` prompt location. Decide the cheapest registry approach and the English wording of the generated `.cs` text. Write `docs/prompts/prompt-14-design.md` with the numbers and the plan. Questions (10) | Read the design doc; answer the questions |
| 1 | Infrastructure: `TH` table + `t()` fallback + `applyStaticText()` + `uiLang` setting (desktop machine setting + `<meta sa-lang>`, web localStorage, `?lang=`) + Settings dropdown + reload; Thai translation of the existing round 11–13 keys; `i18n.test.js` with the allow-list = current state; `docs/i18n.md` (rules, glossary, how to add a string) | Settings → Language switches the existing English-keyed parts (chat, setup check, host dialogs) between English and Thai; reload keeps it |
| 2 | **App shell:** `index.html` (static text), `commands.js` (all labels, tips, `needs` reasons), `ribbon.js`, `cmd.js` (command line prompts and messages), menus, status bar, `workspace.js`, `project.js`, `build.js`, `edition.js`, `host.js`, `setup.js`, `aipanel.js`, `proposal.js`, `scenarios.js`, `dock.js`, `history.js` | Run the shell part of the checklist in both languages |
| 3 | **Drawing tools:** `draw.js`, `select.js`, `ops.js`, `snap.js`, `view.js`, `boundary.js`, `track.js`, `style.js`, `stylepal.js`, `display.js`, `annot.js`, `codelink.js`, `attach.js`, `ui.js` (the largest: 584 lines) | Draw / edit / dimension / style in both languages; Thai UI identical to before |
| 4 | **Spec, logic and code panels:** `spec.js`, `logicops.js`, `condtree.js`, `expr.js`, `editor.js`, `core.js`, `main.js` and whatever is left in `js/` | Parameters, logic tree, expressions, code tab in both languages |
| 5 | **Server:** C# messages English; generated `.cs` text English with old-file compatibility; mapping of the known codes on the page; golden fixtures regenerated only for the changed lines; C# lint; AI prompt sentence | `test-all.bat` green; open an old project: it looks the same, saves with the new header, hand-written code untouched |
| 6 | Allow-lists empty; docs (`docs/i18n.md`, `docs/screen.md` / `docs/code-generation.md` where text is quoted); `CLAUDE.md` status + language policy ("UI text: add to both tables via `t()`"); `tests-manual/round14-checklist.md` and `tests-civil3d/round14-checklist.md` (one project built, DLL loads, parameter text); version bump; ask permission to commit (do not commit) | Run the two checklists; run `build-desktop.bat` and open the desktop app |

Restart notes: JS-only changes need Ctrl+F5; C# changes need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 6. Questions for the user in M0 (proposed default — "ตามที่เสนอ" is fine)

1. Default language **English** for everyone, including this PC's existing settings (the user switches to Thai in Settings).
2. Language switch **reloads the page** (no live switching).
3. Setting stored as machine setting (desktop) / `localStorage` + `?lang=` (web edition).
4. Server-side C# messages **English only** this round; known codes mapped on the page in both languages.
5. Generated `.cs` text **English** (begin line, header, `min N` / `max N`); old Thai files still read; rewritten on next save; fixtures regenerated for those lines only.
6. **Comments stay as they are** (no mass translation of Thai comments; new comments English); only user-visible strings move. Old `docs/prompts/*` and `docs/ideas/IDEA#1.md` stay Thai.
7. Thai table = old text verbatim; English wording follows Civil 3D vocabulary; glossary in `docs/i18n.md`.
8. Command registry: text moves to keys by command id (`cmd.<id>`, `cmd.<id>.tip`), registry keeps ids / icons / `needs` only.
9. Tests that assert Thai text are rewritten to assert English text or codes (never loosened).
10. Languages beyond EN / TH are not added now, but the structure allows a third table later.

## 7. Not in this round

Installer, signing, update (round 15); translating docs, prompts, or code comments; a third language; right-to-left layout; localised number / date formats; changing any behaviour, id, shortcut, file format or API; the web-public track.

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, spec changes through the Logic API, no fake API in the shim, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

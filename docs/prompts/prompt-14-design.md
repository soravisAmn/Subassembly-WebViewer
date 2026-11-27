# Round 14 design: translate the whole UI (English default, Thai optional)

Status: M0 done; questions answered 2026-11-27 (see "Answers"). M1-M6 done (M2-M6 unattended; decisions Q1-Q16 and every test run in `docs/prompts/prompt-14.log`). Prompt: `docs/prompts/prompt-14.md`.
Inventory script: a throw-away node scanner (JS / C# tokeniser: comments vs strings vs template literals). Numbers are **lines** that contain Thai, measured 2026-11-27 on `main` = `origin/main` (pending edits: `CLAUDE.md` status line, new `prompt-14.md`).

## 1. Inventory

### 1.1 JS (`SA.Server/wwwroot/js`)

| file | Thai lines | comment | string | template | HTML / attr | alert/confirm/prompt | concat |
|---|---|---|---|---|---|---|---|
| ui.js | 579 | 166 | 296 | 153 | 57 | 31 | 49 |
| commands.js | 141 | 4 | 134 | 3 | 0 | 0 | 2 |
| draw.js | 265 | 159 | 61 | 71 | 13 | 2 | 11 |
| spec.js | 364 | 244 | 50 | 71 | 0 | 0 | 5 |
| condtree.js | 124 | 27 | 76 | 42 | 21 | 7 | 15 |
| logicops.js | 150 | 53 | 40 | 66 | 0 | 0 | 10 |
| project.js | 74 | 2 | 61 | 13 | 9 | 7 | 5 |
| annot.js | 52 | 0 | 31 | 29 | 2 | 0 | 1 |
| stylepal.js | 55 | 2 | 46 | 10 | 4 | 5 | 3 |
| cmd.js | 91 | 47 | 28 | 24 | 5 | 0 | 14 |
| build.js | 50 | 2 | 37 | 13 | 17 | 4 | 3 |
| expr.js | 77 | 31 | 21 | 26 | 0 | 0 | 2 |
| scenarios.js | 30 | 3 | 19 | 9 | 1 | 6 | 3 |
| workspace.js | 76 | 52 | 6 | 18 | 0 | 0 | 4 |
| editor.js | 43 | 25 | 17 | 1 | 1 | 0 | 1 |
| aipanel.js | 14 | 0 | 6 | 10 | 1 | 0 | 1 |
| ribbon.js | 16 | 3 | 11 | 3 | 5 | 0 | 1 |
| codelink.js | 29 | 19 | 10 | 1 | 1 | 0 | 1 |
| ops.js | 53 | 44 | 6 | 3 | 0 | 0 | 0 |
| core.js | 39 | 34 | 5 | 0 | 0 | 0 | 0 |
| snap.js | 21 | 16 | 1 | 4 | 0 | 0 | 0 |
| style.js, main.js, track.js, dock.js, history.js | 70 | 55 | 12 | 3 | 0 | 0 | 0 |
| host.js, select.js, setup.js, view.js | 17 | 17 | 0 | 0 | 0 | 0 | 0 |
| **total** | | **1005** | **974** | **573** | **137** | **62** | **131** |

- Code lines to migrate: ~1,500 (strings + templates). Expected new keys: **~1,300–1,600** (some lines hold two strings, many repeat).
- `i18n.js` today: 132 lines, **113 EN keys** (not ~200 as the prompt guessed).
- Files with Thai only in comments (nothing to migrate): `host.js`, `select.js`, `setup.js`, `view.js`.
- `index.html` (178 lines): 13 lines of Thai text, 15 `title=`, 2 `aria-label=`, 0 `placeholder=`, no inline script. `<html lang="th">` on line 2.

### 1.2 Concatenation (131 lines)

Sentences built from fragments, e.g. `draw.js:260-261` (status prompt built from `br + aux + t + ...`), `ui.js:540` (`"แกน " + a.name`), `spec.js:1026` (`"ไม่ " + o.name`). Each becomes one key with `{vars}`. Where a prompt is a list of independent parts joined with ` · ` (draw / cmd status lines) the parts stay separate keys: they are separate sentences, not fragments.

### 1.3 Text compared or stored as data (bugs waiting to happen)

No `textContent === "<Thai>"` reads from the DOM were found. But Thai text is **stored in the spec** (the user's files) and later **compared**:

| where | what |
|---|---|
| `logicops.js:177, 185` | default branch labels `ใช่` / `ไม่ใช่` / `อื่นๆ` written into `spec.logic.branches[].label` |
| `spec.js:1026` | condition branch label default `"ไม่ " + name` |
| `spec.js:1052` | rename condition: renames branch labels equal to `"ไม่ " + oldName` (compares stored text) |
| `spec.js:1107-1112` | Daylight cut/fill tool: param descriptions `ลาดตัด` / `ลาดถม`, decision `ตัดหรือถม?`, branches `ตัด` / `ถม`, and `some(b => b.label === "ตัด")` decides the suffix |
| `condtree.js:14`, `logicops.js:598` | `caseText` shows `อื่นๆ` / `ใช่` / `ไม่ใช่` (display only, fine) |

Spec data text (labels, parameter descriptions) ends up in the user's files and the DLL. Proposal in question 12.

### 1.4 Text that also leaves the page

- `logicops.js` `describe()` (:480) and `diffText()` (:571), `Spec` warnings / errors, `Expr` errors: shown in the page **and** returned by MCP tools to Claude (`js/mcp.js`). CLAUDE.md says MCP results are English. Proposal in question 13.

### 1.5 Command registry (`commands.js`)

- 69 `label:` and 63 `tip:` fields; `MENU_LABEL` (:297) overrides menu text; `RIBBON` items may carry a custom label (`[id, size, label]`); `NEED_EDIT` and other reasons are returned by `enabled()` as Thai strings (`:379` `"ไม่มีคำสั่งนี้"`); 4 commands already `en: true` with `tip: tr("cmd.<id>")`.
- `ribbon.js:167` builds the tooltip `ใช้ไม่ได้ตอนนี้: {reason}`; tab names from the registry (`t.label`).
- `SA.Tests/js/commands.test.js:23-27` asserts **"tip must be a Thai line"** unless `en: true` - must change in M2.

**Chosen approach (least invasive):** entries keep `id`, `icon`, keys, `needs`, rules; the literal `label` / `tip` text is removed and a loop after `LIST` fills `c.label = tr("cmd." + id)` and `c.tip = tr("cmd." + id + ".tip")` once at load (the language is fixed per page load because switching reloads). Everything that reads `x.label` / `x.tip` (ribbon, menu, Quick Access, `?` table, tests) keeps working unchanged. `MENU_LABEL[id]` → `cmd.<id>.menu`, ribbon custom labels → `cmd.<id>.short`, tab names → `ribbon.tab.<name>`. Disabled reasons are shared, not per command: `cmd.why.<reason>` (`cmd.why.needEdit`, `cmd.why.noCommand` …) - the prompt's `cmd.<id>.why.<reason>` would duplicate the same sentence ~40 times. The 4 existing keys that hold a tip under the label name (`cmd.ai.chat`, `cmd.setup.check`, `cmd.help.diagnostics`, `cmd.file.newWindow`) are renamed to `….tip`. `en: true` is dropped; the test becomes "every command has a label and tip key in both tables".

### 1.6 C# (non-comment Thai string lines)

| file | strings | | file | strings |
|---|---|---|---|---|
| Engine/Drawing/CodeGenerator.cs | 118 | | Engine/Build/ReportWriter.cs | 12 |
| Engine/Drawing/SpecExpr.cs | 39 | | Engine/AssemblyService.cs | 11 |
| Server/Projects/ProjectApi.cs | 37 | | Engine/Build/SourcePackage.cs | 11 |
| Server/SaStudio.cs | 27 | | Core/TrapezoidLogic.cs | 11 |
| Engine/Build/BuildEngine.cs | 15 | | Engine/Projects/ProjectFile.cs | 9 |
| Engine/Build/BuildChecks.cs | 14 | | Shim/Runtime.cs | 8 |
| | | | others (≤ 7 each, 14 files) | 50 |

`CodeGenerator.cs` breakdown (non-comment Thai lines): **15** exceptions (`FormatException` → page), **40** runtime warnings written into the generated code (`Warn(cs, CorridorError…, "<Thai>")` - shown by Civil 3D at corridor build time), **26** comment lines written into the generated file (header, parameter list, section comments), **~37** other: per-point inline comments in the generated code (`:531-546`, e.g. `$"{id} บนผิวดิน"`), labels passed to the expression checker (`X(…, "ท่อนโค้ง", …)` → end up in exception text), `BeginLine` (:34) and the min / max suffix (:188).

So the generated `.cs` holds far more Thai than the three places named in the prompt. Proposal in question 11.

`SA.Core/TrapezoidLogic.cs`, `SA.Civil3DShim/Runtime.cs` / `RunGuard.cs` / `SimWorld.cs`: messages of the simulator (shown in the page's warnings list). Same rule as server messages (English).

### 1.7 Codes the page can map

Build issues already carry a `code` (BuildChecks / ReportWriter); project API answers carry `error` text only. Plan: map the Build issue codes (`t("server.build.<code>")`), keep everything else English. A full list of codes is produced in M5 (no new protocol).

### 1.8 Tests and fixtures

- Thai in tests is mostly **test labels** (the description argument of `eq` / `True` / `test(...)`) and **test data** (parameter descriptions, branch labels in specs): unaffected. Lines that compare produced text (heuristic upper bound): **~340** in 56 files; largest `BuildTests.cs` 42, `loop.test.js` 29, `logicops.test.js` 24, `cond.test.js` 20, `ProjectTests.cs` 20, `ExprTests.cs` 19, `slope` / `variables` 16, `logic.test.js` 15, `arc` / `extend` / `offset` 13, `DrawingTests.cs` 11. Each milestone fixes the ones its files break (assert key / English / code, never loosen).
- `SA.Tests/js/drawing-cases.json`: 178 Thai lines (case names / data; checked in M4).
- Golden `.cs` fixtures with the Thai begin line: `fixtures/base_rock-pitching-web.cs`, `body_rock-pitching-web.cs`, `round6/base_…`, `round6/body_…`, `round6/pavement-assembly.cs`; Thai comments only (no begin line): `base_rock-pitching.cs`, `body_rock-pitching.cs` (hand-written, not generated - leave alone).

### 1.9 Settings and the page language

- `MachineSettings` (`SA.Engine/Build/MachineSettings.cs`) + `/api/settings` (`ProjectApi.cs:208, 265-286`, `SettingsView`). **`MachineFolder` is registered in both editions** (`SaStudio.cs:110`, project API unconditional), so the local web edition has machine settings too (the prompt assumed it has none).
- `index.html` injection: `ApiGuard.UseSaApiGuard(app, extraHead)` inserts `extraHead` after the token meta; `SaStudio.EditionMeta` (:183) builds `sa-edition`. `sa-lang` is added the same way, read per request from `MachineSettings` (so a change is seen on the next reload, every window).
- Settings dialog: `project.js:270 openSettings()`.

### 1.10 AI

System prompt: `SA.Server/Ai/ClaudeCodeProvider.cs:133 SystemPrompt(AiRequest)`, written to a file and passed with `--append-system-prompt-file`. All English already; it already says "Answer in the language the user writes in". Change: append "The UI language is {English|Thai}." from `MachineSettings.UiLang` read when the request is built. The attachment flow is separate lines of the same prompt, not affected. MCP texts: English (checked by AiTests).

## 2. Plan

### 2.1 i18n.js

`I18N = { EN, TH }`, `I18N_LANG` read once at load: `<meta name="sa-lang">` → else `?lang=` → else `localStorage["sa.uiLang"]` (try/catch) → else `en`. `?lang=` with a meta present: one-off override for that load only. `t(key, vars)`: chosen table → EN → key. `applyStaticText(root = document)`: `data-i18n`, `data-i18n-title`, `data-i18n-placeholder`, `data-i18n-aria`, sets `<html lang>`; run by `i18n.js` itself right after it loads (scripts sit at the end of `<body>`, so the static DOM exists and nothing has been rendered yet; no inline script, CSP unchanged). Node: `module.exports = { t, I18N, setLang }` (tests switch language).

### 2.2 Generated `.cs` wording (proposal)

| place | now | new |
|---|---|---|
| begin line | `(สร้างโดย SA Drawing Studio — แก้ด้วยการวาดในเว็บ อย่าแก้ช่วงนี้ด้วยมือ)` | `(generated by SA Drawing Studio: edit by drawing, do not edit this block by hand)` |
| header | `{file} — subassembly ที่สร้างจาก SA Drawing Studio` / … | `{file}: subassembly generated by SA Drawing Studio` · `The section is drawn in the web app: the code in the SA-DRAWING block is generated from the drawing (open this file in SA Drawing Studio to edit it).` · `Code outside that block is yours; the web app never touches it.` |
| min / max | `, ไม่น้อยกว่า 0.30 m` / `, ไม่เกิน 2 m` | `, min 0.30 m` / `, max 2 m` (Civil 3D's parameter grid shows the description in one narrow column; short wins) |

Old files: the reader already finds the block by `BeginMark` (prefix) and `EndMark`; the begin line is rewritten as a whole on save. Test in M5: a fixture copy with the old Thai begin line + Thai header opens, draws the same, saves with the English begin line, and the code outside the block is byte-identical.

### 2.3 Milestones (unchanged from the prompt, with these notes)

- M1: also rename the 4 `cmd.<id>` tip keys; lint allow-list = every file with Thai code today (JS 26 files + `index.html`).
- M2: registry approach of 1.5; `commands.test.js` rules updated.
- M3/M4: spec-data defaults per answer 12; `describe` / `diffText` per answer 13.
- M5: generated code per answer 11; Build code map; C# lint; AI sentence.

## 3. Questions

The 10 questions of `prompt-14.md` section 6 (proposed answers there) plus:

11. **Generated `.cs` beyond the 3 named places:** make *all* generated text English (header, section comments, per-point inline comments, the ~40 runtime warnings Civil 3D shows, and generator exceptions), not only the begin line / header / min-max. Golden fixtures then differ on more lines (only comment and warning-string lines; no code line changes). Proposed: yes, all English.
12. **Text written into the spec (user's files):** default branch labels (`ใช่` / `ไม่ใช่` / `อื่นๆ` / `ไม่ X`), the Daylight cut/fill defaults (`ตัด` / `ถม` / `ตัดหรือถม?`, descriptions `ลาดตัด` / `ลาดถม`). Proposed: new objects take the default from the UI language at creation (`t()`); existing files are never rewritten; the two comparisons (`spec.js:1052`, `:1110`) accept both the Thai and the English form.
13. **Logic text that also goes to Claude via MCP** (`describe`, `diffText`, spec / expression errors): proposed: functions take the text through `t()`; the page shows the UI language; MCP tool results always use EN (one `lang` argument, no second copy of the code).
14. **Language storage, both editions:** the local web edition also has machine settings today. Proposed: both editions store `uiLang` as a machine setting and get `<meta name="sa-lang">`; `localStorage` + `?lang=` is used only when there is no meta (a file opened directly, the later public web). `?lang=` still works as a one-off override everywhere.
15. **Disabled-command reasons:** shared keys `cmd.why.<reason>` instead of per-command `cmd.<id>.why.<reason>` (same sentence for ~40 commands). Proposed: shared.

## Answers (2026-11-27)

The user accepted every proposed answer ("as proposed"): questions 1-10 as in `prompt-14.md` section 6, questions 11-15 as proposed above (all generated `.cs` text English; spec-data defaults follow the UI language at creation, old files untouched, both forms accepted when compared; MCP results always English; `uiLang` is a machine setting in both editions with `sa-lang` meta, `localStorage` / `?lang=` only without meta, `?lang=` a one-off override everywhere; shared `cmd.why.<reason>` keys).

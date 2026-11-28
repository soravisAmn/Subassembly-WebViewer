# Round 18: Annotate rework (one Annotation panel, free dimension, Text and Leader anywhere, slope formats, grips)

> How to use: tell Claude Code "Read CLAUDE.md and prompt-18.md, then do Milestone 0".
> One milestone at a time unless the user's message says otherwise; report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). After this round the user runs `build-desktop.bat` for the desktop app.

## 0. Context

Round 10 (M2 / M3) built annotations: dimensions (h / v / aligned) between two points, slope labels on a link, notes with an optional leader, project-level cross-item dimensions; all bound to **point / link ids**, web-only (never in the generated C#, never in Civil 3D; annotation in Civil 3D is done with Code Set Style). Round 17b added the Select tool with grips (`js/grips.js` pure, `js/gripsui.js` page part), but **no grips for annotations** yet (the doc said they come with this round). This round reworks the Annotate tab around what the user asked for after a mock-up:

- **One panel "Annotation"** instead of three panels (Note / Dimension / Slope): Select, Dimension, Text, Leader, Slope (then Angle, Radius, Level in M4), plus a Format panel and a Show panel.
- **Dimension is free**: one tool, no horizontal / vertical / aligned buttons (like CAD). The line follows the two points; Shift locks it horizontal / vertical.
- **Text** (was Note): a floating text placed anywhere, or anchored to a point. **Leader**: an arrow whose tip goes anywhere or on a point, then text.
- **Slope display format** selectable: ratio, grade %, degrees.
- **In the Select state every annotation can be edited**: grips, double-click edit, Properties, Delete.

Read first: `CLAUDE.md`, `docs/display.md` (Annotate tab, Select, Cascades, project-level dimensions, Logic API table ~line 151), `docs/prompts/prompt-10*.md` (design of round 10), `docs/prompts/prompt-17b-design.md` §5 (grips), skills `sa-spec-change`, `sa-add-command`. Code: `js/annot.js` (554 lines: tool, stages, drag, Properties section), `js/display.js` (pure rules: `dimGeom`, `dimText`, `slopeText`, `visible`, project helpers), `js/logicops.js` (`addDim`, `addSlopeLabel`, `addNote`, `updateAnnotation`, `removeAnnotation` ~1166–1230, `ANN_FIELDS`), `js/grips.js` + `js/gripsui.js`, `js/commands.js` (tab table ~334, commands ~164), `js/style.js` (`text.size`), `js/ui.js` (Properties), `SA.Server/Mcp` tool list, `SA.Tests/js/display*.test.js`.

Rules from earlier rounds apply: spec changes through the **Logic API first**, annotations stay **web-only** (generated C# identical before / after), Side = Left mirrors positions with text staying upright, annotations hidden when the bound point / link is missing in the branch / scenario, no commit / push without permission, CRLF, localhost only, tests never touch the user's project files, new UI text English through `t()` in both tables (EN and TH), docs / comments English, no new key without a collision check.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | One **Annotation** panel (Select, Dimension, Text, Leader, Slope; later Angle, Radius, Level), a **Format** panel and a **Show** panel replace the Note / Dimension / Slope / Style panels. The old Style palette buttons stay reachable (Format panel or View) |
| 2 | **Dimension** is one tool: click point 1, click point 2, move to place. Direction = aligned with the two points by default; **Shift** locks horizontal or vertical (whichever the mouse offset is closer to). Stored `kind` stays `h` / `v` / `aligned` (no file change); Properties can change it |
| 3 | The dimension value is the **real measured value** from the two points (decision "จุดจริง"); the auto parameter label and the `label` field keep working as today |
| 4 | **Slope** is computed from the **link** (bound to it). Display format: ratio `1 : n` (V:H), ratio `n : 1` (H:V), grade `%`, degrees `°`, or `auto` (today's rule). Default for new labels: `1 : n`. Chosen per label and as a default in the Format panel. Decimals: from the Format default, overridable per label |
| 5 | **Text** (rename of Note): free text placed anywhere (floating) or anchored to a point (clicking a point). Not bound to a link. Double-click edits. Several lines allowed |
| 6 | **Leader**: click the arrow tip (anywhere, or on a point = attached and follows it), click the text position, type the text. A free tip stays where it is. A Text can get / lose a leader in Properties |
| 7 | **One annotation at a time** (the tool ends after placing one; no auto-run of annotations by code) |
| 8 | **Select state edits everything**: grips on every annotation, double-click edits text, Properties edits all fields, Delete removes. Grips follow the round 17b framework and Esc order |
| 9 | Other kinds the user liked: **Angle**, **Radius**, **Level** (elevation label of a point: its Y). They come in M4 and may be cut to a follow-up round 18b if the round runs long |
| 10 | Units: the dimension text has **no unit by default**; optional **prefix / suffix** per dimension (and in the Format default) |
| 11 | Annotation text height stays the existing screen-constant px size (`text.size` in the style file); per-object size override allowed. **No print / export feature in this round** (the Output tab has none; do not add "Print with drawing") |
| 12 | Annotations stay web-only, nothing changes in the generated C# or in Civil 3D |

### Current state (checked in code, after round 17b)

| Item | What |
|---|---|
| Data in the spec | `spec.display.dims = [{ id: "D1", kind: "h" \| "v" \| "aligned", a, b, offset, label: "auto" \| <parameter> \| null, decimals }]`, `slopes = [{ id: "G1", link, format: "auto" \| "ratio" \| "percent" }]`, `notes = [{ id: "N1", text, at: { point, dx, dy }, leader: <point id> \| null }]`, `display.seq` for ids (`js/display.js` header) |
| Project level | cross-item dimensions in the project file `display.dims` with `{ item, point }` refs; only dimensions span items |
| Logic API | `addDim`, `addSlopeLabel`, `addNote`, `updateAnnotation(id, patch)` (fields per kind in `ANN_FIELDS`), `removeAnnotation(ids)`; MCP `sa_apply` uses the same ops; `sa_describe` lists annotations |
| Slope text | `Display.slopeText(g, format)`: `ratio` = `1:x` (x = run / rise, 2 decimals), `percent` = `5.0%`, `auto` = `1:x` when steeper than 5 %, else `%` |
| Note | needs a real anchor point (`at.point`, offset `dx`, `dy`); `leader` is a point id; text may hold `{expression}` |
| Tool | `js/annot.js`: `ann.tool` = `note` / `noteL` / `h` / `v` / `aligned` / `slope`, stages a → b → place (→ text); dragging a dimension line or a note text exists (`annDrag`); Properties section exists |
| Ribbon | Annotate tab: panels Note (Note, Note with leader), Dimension (Horizontal, Vertical, Aligned), Slope (Slope label), Style (Style palette, From colours, Open style) — `js/commands.js` ~334 |
| Grips | `js/grips.js`: no annotation grips; `isSelectState` already excludes `annTool` |
| Style | `text.size` px (screen-constant), no dimension / arrow / slope keys |
| Output | tab has Build, Code, Scenarios only (no print / PNG export) |
| Cascades / hiding | deleting a point / link deletes the annotations bound to it (Undo restores both); an annotation whose point / link is missing in the current branch / scenario is hidden; Civil 3D preview hides all annotations |

## 1. The Annotation panel (ribbon)

- Panel **Annotation**: Select · Dimension · Text · Leader · Slope (M4 adds Angle · Radius · Level). Large buttons with the usual icons; tooltips with the command help. No single-letter keys (as today).
- Panel **Format**: Text size (px, the style `text.size`), Decimals, Arrow (Tick / Arrow / Dot), Slope format (the default for new labels). They are **defaults**: changing them changes every annotation that has no override, and new annotations. M0 decides where they live: the **style file** (`{name}.style.json`, like `text.size`; keys proposed `dim.decimals`, `dim.arrow`, `slope.format`) — preferred, since they are display settings by project — or the spec `display`. The existing Style palette keeps working and shows the same keys.
- Panel **Show**: Show annotations (the existing `view.annot` toggle) · Delete all annotations (asks to confirm, one Undo step) · Style palette.
- The banner texts guide each tool: e.g. "Dimension: click the first point, then the second, then move to place the line. Shift = horizontal / vertical only, Tab = type the offset".
- Old command ids may stay as aliases for scripts / AI; the three old buttons for Horizontal / Vertical / Aligned disappear from the ribbon.

## 2. Dimension (free)

- Stages as today: first point → second point (real points; snap as in other tools, also across items for project dimensions) → place (the mouse sets the offset) → click. Tab / digit types the offset.
- Direction: `aligned` unless Shift is held: then `h` or `v` by the larger component of the mouse offset (not of the two points). Properties › Kind can change it afterwards.
- The text shows the measured value with decimals from the dimension, else the Format default; optional prefix / suffix; the existing `label` (auto parameter / named parameter) logic stays.
- Free dimensions still follow the points (they are bound to point ids) and parameters. Nothing becomes a coordinate.
- Project-level (cross-item) dimensions: same tool, same behaviour, stored as today.

## 3. Slope label

- Click a straight / follow-ground link as today (the label sits at its middle, draggable along the link).
- New formats (spec `format`): `auto` (today), `ratio` (`1:n`, V:H, kept), `ratioHV` (`n:1`), `percent` (kept), `degrees` (`33.7°`). Zero run → `∞` as today; degrees at a vertical link = `90.0°`. New labels take the Format panel default (`ratio` unless the user changes it); old files keep their stored value.
- Decimals: per label override `decimals`, default from Format (today `1` for %, `2` for ratio, `1` for degrees; M0 documents the rule). Prefix / suffix not used.
- The label is bound to the link: deleting the link deletes the label (existing cascade).

## 4. Text and Leader

- **Text:** click the position (a free point of the drawing, or a real point = anchored), type the text (multi-line: Enter = new line? no — Enter = OK, Shift+Enter = new line; M0 confirms against the existing typing box). Stored as a note: `at` is either `{ point, dx, dy }` (anchored, as today) or **`{ x, y }`** (floating, in the item's Side = Right frame; mirrored with F for Side = Left; text stays upright). Floating text does not follow points (nothing to bind to) — Properties says so.
- **Leader:** stages: tip (anywhere = `{ x, y }`, or a real point = point id) → text position → type. Stored in the same note: `leader` is a point id (as today) **or `{ x, y }`**. The arrow head style comes from Format › Arrow.
- Properties of a Text / Leader: text, position (anchor point or x, y), leader on / off with the tip, per-object size, arrow. `{expression}` in the text keeps working.
- Old files: notes with `at.point` and `leader: <point id>` open and behave exactly as before; they appear as Text / Leader. **No migration is written to files.** An older build reading a note with `{ x, y }` must not crash: M0 checks how `Display.visible` / `refs` treat it and makes the new shapes safe (hidden, never an exception).

## 5. Select state: every annotation is editable

Grips come from round 17b's framework (`grips.js` pure list + `gripsui.js` page part, one undo step per drag, snap and Ortho as for other grips, Esc cancels, a drag shorter than 3 px is a click). Add:

| Annotation | Grips | Drag result |
|---|---|---|
| Dimension | the dimension-line **offset grip** (middle of the line), the **text grip** (slides the text along the line), the two **end markers** (shown, not draggable: they are the bound points; hint "move the points, or Edit › Properties") | offset = signed distance from the two points (typed value allowed with Tab); text position along the line stored as a fraction (`textAt`, new optional field, default middle) |
| Slope label | **text grip** along the link | position fraction (`at`, optional field, default middle) |
| Text | **move grip** (the text), **size grip** (the corner) | move = `at` (floating x, y or anchored dx, dy); size = per-object `size` px (snapped to whole px, min 6, max 48 as the style rule) |
| Leader | **tip grip**, **text grip** | tip: free `{ x, y }` or snaps to a real point (becomes attached); text: as Text |
| Angle / Radius / Level (M4) | by kind, same pattern | |

- **Double-click** a Text / Leader / dimension text edits the text inline (the typing box, Enter = OK, Esc = cancel); double-click a dimension value with `label` auto lets the user type a text override (`label` stays; override stored as `text`, optional field) — M0 decides if a dimension may have a text override; default: **no override** (value always measured), the user changes `label` / prefix / suffix instead.
- **Properties** (Display section) edits every field (kind, label, decimals, prefix, suffix, offset, size, arrow, format, text, anchor, leader tip) with the existing Logic API, one undo step each.
- **Delete** removes the selection (annotations with other selected objects in one Undo step, as today).
- Hover highlights an annotation; the cursor shows the grab hand over a grip.
- Locked / hidden annotations (Show off, branch missing) show no grips and cannot be picked (as today).
- Annotations of an item with a pending AI proposal remain unpickable (as today).

## 6. Logic API, AI / MCP

- Fields added to `ANN_FIELDS` (validated; unknown keys rejected): dim: `prefix`, `suffix`, `arrow`, `size`, `textAt`; slope: `format` (new values), `decimals`, `size`, `at`; note: `at` as `{ x, y }`, `leader` as `{ x, y }`, `size`, `arrow`. `addNote` accepts the floating forms; `addDim` / `addSlopeLabel` accept the new optional fields. Kinds Angle / Radius / Level in M4 (`addAngle`, `addRadius`, `addLevel` or `addDim` with `kind`; M0 picks the cleanest shape).
- `sa_catalog`, `sa_guide`, `sa_describe`, `sa_get_spec` list the new fields; an AI proposal may add / change annotations; the proposal preview draws them (as today).
- **The generated C# is identical** before and after this round for any file (annotations are web-only); a test asserts it.

## 7. Tests

- **JS (node):** `Display.slopeText` all formats incl. `∞`, vertical, zero rise, decimals; free-dimension kind from the mouse offset (Shift lock h / v, no Shift = aligned); dimension value / text with prefix / suffix; floating Text and Leader coordinates and Side = Left mirroring with upright text; leader attached to a point follows it; floating leader tip stays; `visible` / `refs` for the new shapes (never throws); Logic API ops accept / reject every new field, one undo step each, ids stable; old file with old notes / dims / slopes loads and renders unchanged; the cascade (delete point / link) still removes bound annotations; `grips.js` list per annotation kind (offset, text, tip, size, hints), the drag maths (offset sign convention unchanged, fraction clamp, size clamp, snap to whole px), Esc order unchanged; project-level dimension unchanged; `t()` keys in EN and TH (round-14 lint green).
- **C# (`SA.Tests`):** generated code for a file with annotations is byte-identical to a file without; raw spec JSON round trip keeps all annotation fields (also unknown future keys).
- All existing suites keep passing (`test-all.bat`; close the viewer first). Fixtures only.
- **Manual checklist** `tests-manual/round18-checklist.md` (the user runs it, ~20 min): Annotate tab shows one Annotation panel; Dimension on two points, Shift locks h / v; Slope label formats (ratio, n:1, %, degrees) per label and the Format default; Text anywhere and on a point; Leader with a free tip and with a tip on a point (move that point: the tip follows); Select mode: click each annotation, drag every grip, double-click edit, Properties edit, Delete, Undo / Redo; Side = Left; a project-level dimension; Show off hides; old project opens unchanged; desktop app after `build-desktop.bat`; (M4) Angle, Radius, Level.
- No Civil 3D check (nothing reaches the `.cs`).

## 8. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Inventory: annotation data and code paths, where the typing box and the drag (`annDrag`) live, how `gripsui.js` plugs in, what `visible` / `refs` do with unknown shapes, the style file keys, existing keys for Annotate, ribbon layout code (panels with large / small buttons). Write `docs/prompts/prompt-18-design.md` (data shapes, Format keys and their home, grip table, Shift rule, Angle / Radius / Level shape). Questions (8) | Read the design doc; answer |
| 1 | Data model + Logic API + pure rules (slope formats, floating text / leader, new dim fields, textAt, size, arrow, style keys), JS + C# tests incl. identity of generated code | Tests green (no UI yet) |
| 2 | Ribbon: one Annotation panel, Format panel, Show panel; free Dimension tool with Shift; Text and Leader tools; Slope formats; EN + TH text. **Stop after M2 and report** (first UI) | Draw dimensions, text, leaders, slope labels |
| 3 | Select state: annotation grips, drag loop, double-click edit, Properties fields, Delete, hover | Edit everything with the Select tool |
| 4 | Angle, Radius, Level annotations (data, tools, grips, tests). May be moved to round 18b if M0 judges the round too large | Draw each kind |
| 5 | AI / MCP parity (`sa_catalog`, `sa_guide`, `sa_describe`), docs (`display.md`, `drawing-tools.md` pointer, `logic-api.md`, `screen.md`, `i18n.md`), checklist, `CLAUDE.md` status, version bump, ask permission to commit (do not commit) | Run the checklist; `build-desktop.bat` |

Restart notes: JS-only changes need Ctrl+F5; C# changes need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 9. Questions for the user in M0 (proposed default — "as proposed" is fine)

1. Format defaults (`dim.decimals`, `dim.arrow`, `slope.format`) live in the **style file** next to `text.size`.
2. A floating Text / Leader tip is stored as `{ x, y }` in the item's Side = Right frame (an accepted exception to "ids not coordinates", because nothing exists to bind to); an old build hides them instead of crashing.
3. Text typing: Enter = OK, Shift+Enter = new line.
4. A dimension has **no text override** (value is always measured; use `label`, prefix, suffix).
5. Arrow styles: **Tick**, **Arrow**, **Dot**; default Tick (as today's look).
6. Slope decimals: ratio 2, percent 1, degrees 1 unless overridden.
7. Angle (3 points, the angle at the middle point), Radius (a click on an arc link, shows `R 1.25`), Level (a click on a point, shows its Y with prefix `EL ` optional) — M4 shapes.
8. M4 stays in this round unless the design doc finds it too large.

## 10. Not in this round

Printing or exporting annotated drawings (PNG / SVG / PDF), annotations that are created automatically from codes, text with fonts / bold / colours per annotation (colour stays by style), annotations that appear in Civil 3D, multi-line leaders with several tips, dimension chains / baselines, dimension text override, annotations on underlay images, scale of annotations by drawing scale (text stays screen-constant), grips for shapes / arcs (not annotations).

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, spec changes through the Logic API, no fake API in the shim, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

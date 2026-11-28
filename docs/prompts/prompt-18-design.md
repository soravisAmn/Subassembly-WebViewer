# Round 18 design: Annotate rework

Prompt: `prompt-18.md` (moves to `docs/prompts/` at the end of the round). Run: M0 + M1 + M2 unattended (questions answered "as proposed", one deviation in Q5, see §2). Log: `report-prompt-18.log`.

## 1. Inventory (M0)

| Item | Where / what was found |
|---|---|
| Annotation data | `spec.display.dims / slopes / notes` + `display.seq`; project file `display.dims` with `{ item, point }` refs. C# carries `display` as a raw `JsonElement` (`DrawingSpec.Display`): any new field rides along untouched; the generated body ignores it (`DisplayTests.cs`). |
| Pure rules | `js/display.js`: `dimValue`, `dimText`, `dimGeom`, `offsetAt`, `slopeText`, `noteText`, `noteGeom`, `noteOffsetAt`, `visible`, `refs`, project helpers. |
| Logic API | `js/logicops.js` ~1120-1240: `checkDim` (decimals required today), `checkSlope` (`auto / ratio / percent`), `checkNote` (`at` must be `{ point, dx, dy }`, `leader` a point id), `ANN_FIELDS`, `updateAnnotation` (merges `at`), `removeAnnotation`. `describe` lists annotations (~543). |
| Cascades | `Spec.pruneDisplay` (spec.js ~1188): drops notes without `at.point`, sets a leader whose id is not a point to `null`. |
| Page | `js/annot.js`: tool `note / noteL / h / v / aligned / slope`, stages `a → b → place → text`, typing box `#dyn` (one-line `<input>`), `annDrag` for dimension offset and note text, Properties `propsAnnot` / `propsProjAnnot`, one SVG marker `#ann-arr` (filled arrow). Pointer events from `workspace.js` (`annClick`, `annMove`, `annPointerDown`), keys from `main.js` (`annKey`). |
| Grips | `js/grips.js` `gripsFor(sel, o)` handles `dpt`, `dlink`, `ul` only; `isSelectState` excludes `annTool`. Annotation selections are `dann` / `pann`. |
| Style file | `js/style.js` `parse` keeps unknown top-level keys (so new keys survive older builds), validates `text.size` (6-48). Style edits are drafts (`WS().styleDraft`, Save style), not Undo steps. |
| Ribbon | `js/commands.js` `RIBBON` table; items `"id"` (large), `["id", "s"]` (small), `{ widget }`; widgets are built in `ribbon.js` `ribbonWidget` and refreshed in `updateRibbon`. Annotate has no keys. |
| Old builds and new shapes | `Display.visible(note)` with `at: { x, y }` → `pt(res, undefined)` → hidden, no exception. `refs` returns the object in its list but no caller indexes with it. **But** the old `pruneDisplay` drops a floating note (no `at.point`) and nulls an object leader when any point / link is removed. That is data loss in an older build, not a crash; accepted (prompt §4 asks for "hidden, never an exception"). |

## 2. Answers to the questions (as proposed)

1. Format defaults live in the **style file**, next to `text.size`: `dim: { decimals, arrow, prefix, suffix }`, `slope: { format }`. Changes are style edits (draft `*`, Save style), like the Style palette: **no Undo step** (documented).
2. Floating Text / Leader tip = `{ x, y }` in the item's Side = Right frame (drawn at `(F·x, y)`); an exception to "ids not coordinates" because nothing exists to bind to. Older builds hide them.
3. Typing box for Text / Leader: a `<textarea>`; **Enter = OK, Shift+Enter = new line**, Esc = cancel.
4. **No dimension text override**: the value is always measured; `label`, `prefix`, `suffix` change the text.
5. Arrow styles Tick / Arrow / Dot. **Deviation:** the proposed default was "Tick (as today's look)", but today's dimensions and leaders are drawn with a filled **arrow** (`#ann-arr`). Keeping today's look is the intent, so the default is **`arrow`**; Tick is one click away in Format › Arrow. Confirmed by the user after M2 ("Keep Arrow").
6. Slope decimals: ratio (both kinds) 2, percent 1, degrees 1, unless the label has `decimals`.
7. M4 shapes: §6.
8. M4 stays in this round (judged small enough: three kinds re-using the same drawing and grip code).

## 3. Data shapes (all optional new fields; old files unchanged, no migration)

```
dims:   { id, kind: h|v|aligned, a, b, offset, label, decimals?, prefix?, suffix?, arrow?, size?, textAt? }
slopes: { id, link, format: auto|ratio|ratioHV|percent|degrees, decimals?, size?, at? }
notes:  { id, text, at: { point, dx, dy } | { x, y }, leader: null | <point id> | { x, y }, size?, arrow? }
```

- `decimals` of a dimension becomes optional: missing = Format default (`dim.decimals`, else 2). New dimensions from the page do not store it; old ones keep their stored `2` (they are overrides then; Properties › Decimals "Default" clears it).
- `prefix` / `suffix`: strings ≤ 20 characters (the text is `prefix + value + suffix + " (label)"`). Missing = Format default (`dim.prefix` / `dim.suffix`, else empty).
- `arrow`: `tick | arrow | dot`; missing = Format default (`dim.arrow`, else `arrow`). Dimensions use it at both ends, leaders at the tip.
- `size`: whole px 6-48; missing = style `text.size`.
- `textAt` (dimension) / `at` (slope): fraction 0-1 along the dimension line / the link; missing = 0.5.
- Patch rule in `updateAnnotation`: `null` for an optional field removes it (back to the default). `label: null` and `leader: null` keep their old meaning (none).
- Note `at` patch: `{ x, y }` replaces `at` (becomes floating); `{ point, ... }` makes it anchored (merged with the current `dx / dy` only when it was anchored already); `{ dx }` / `{ dy }` alone merges into an anchored `at`, `{ x }` / `{ y }` alone into a floating one.
- `leader: true` = to the anchor point (anchored notes only); a floating note needs `{ x, y }` or a point id.
- `Spec.pruneDisplay`: a floating note stays; an anchored note goes with its point; a leader point that is gone becomes `null` (as today); a free leader tip stays.
- Slope `format` default in the Logic API becomes **`ratio`** (decision 4); the page passes the Format default.

## 4. Format panel, Show panel, ribbon

- Annotate tab panels: **Annotation** (Select `sel.tool`, Dimension `annot.dim`, Text `annot.text`, Leader `annot.leader`, Slope `annot.slope`; M4 adds Angle / Radius / Level small buttons) · **Format** (widgets: Text size px, Decimals, Arrow, Slope format) · **Show** (`view.annot`, `annot.deleteAll`, Style palette, `style.fromColours`, `style.open`).
- Old ids `annot.note`, `annot.noteL`, `annot.dimH`, `annot.dimV`, `annot.dimA` stay as commands (aliases for scripts / AI / Quick Access) but leave the ribbon. `note` = Text, `noteL` = Leader; `dimH / dimV / dimA` start the Dimension tool locked to that kind.
- Format widgets show the style values (or the built-in defaults); a change writes the style draft (`Style.setAnn`), redraws, and updates every annotation that has no override of that field.
- Delete all annotations: confirm (count), one Undo step (`History.batch` over every item's `removeAnnotation` + the project display).

## 5. Tools (M2) and the Shift rule

- **Dimension** (`ann.tool = "dim"`): point 1 → point 2 → place → click (Tab / digit = typed offset). Kind while placing: `Display.dimKindFor(A, B, M, shift)`: no Shift = `aligned`; Shift = by the mouse offset from the middle of the two points: `|Δy| ≥ |Δx|` → `h` (line moved up / down), else `v`. Locked tools (`dimH / V / A` aliases) keep their kind. The preview and the banner show the current kind.
- **Text** (`ann.tool = "text"`): click: on a real point (snap) = anchored (`dx = dy = 8 px` in drawing units, so the text does not sit on the point), elsewhere = floating `{ x, y }` → typing box → Enter.
- **Leader** (`ann.tool = "leader"`): tip (a real point = attached: the note is anchored to that point and its leader is that point, as the round 10 "Note with leader"; elsewhere = free tip `{ x, y }` and a floating text) → text position → type.
- **Slope**: click a straight link; new labels take Format › Slope format.
- One annotation per run (decision 7): the tool ends after placing one and selects it.

## 6. Angle / Radius / Level (M4 shapes)

- `display.angles = [{ id: "A1", a, v, b, r?, decimals?, size? }]`: the angle at point `v` between `v→a` and `v→b`, 0-180°, arc radius `r` in px (default 24); text `33.7°`.
- `display.radii = [{ id: "R1", link, decimals?, prefix? ("R "), size?, at? }]`: an arc link; text `R 1.25`.
- `display.levels = [{ id: "E1", point, dx, dy, decimals?, prefix? ("EL "), size? }]`: the point's Y (Side frame independent) with a small triangle marker.
- Logic API: `addAngle`, `addRadius`, `addLevel` (+ `updateAnnotation` / `removeAnnotation` as for the others); ids prefixes `A`, `R`, `E` in `display.seq`. Older builds drop nothing (unknown display lists are kept by `cleanDisplay`) and draw nothing.

## 7. Grips (M3)

| Annotation | Grips (key) | Drag |
|---|---|---|
| Dimension | `ann:D1:off` (middle of the line), `ann:D1:text` (on the text), `ann:D1:a` / `:b` (not draggable, hint) | offset via `Display.offsetAt` (sign convention unchanged, Tab = typed); `textAt` = projection on the line, clamped 0-1 |
| Slope label | `ann:G1:text` | `at` = projection on the link, clamped 0-1 |
| Text | `ann:N1:move`, `ann:N1:size` (corner of the text box) | move = `at` (floating x, y or anchored dx, dy); size = whole px 6-48 from the vertical drag |
| Leader | `ann:N1:tip`, `ann:N1:move` | tip: snaps to a real point (becomes attached) else free `{ x, y }` |

Pure functions in `grips.js` (`annGrips`, `annTextAtFrom`, `annSizeFrom`), page part in `gripsui.js`; Esc order unchanged (`gripDrag` first).

## 8. Tests

JS: `SA.Tests/js/annot18.test.js` (new suite: pure rules + Logic API of M1; commands / ribbon of M2), updated `display.test.js` (slope default), `commands.test.js` (Annotate panels). C#: `DisplayTests.cs` adds a round 18 display (floating note, free leader, prefixes, new slope formats, unknown future keys): generated body identical, sa-spec round trip keeps it.

## 9. Outcome (after M5)

- M3: the offset grips sit at the two ends of the dimension line (not in the middle), so they never sit on the text grip; the size grip uses 2 × the vertical screen distance from the text's middle line; a double press within 450 ms on a Text / Leader (or its move grip) opens the edit box, because the first click redraws the annotation with grips and the browser's dblclick can miss it.
- M4 (Angle, Radius, Level) moved to round 18b: about the size of M2 + M3 together. Section 6 stays the plan for it.
- Slope labels store their format when created, so Format › Slope changes new labels only; dimensions store no decimals, so Format › Decimals changes every dimension without its own value (old round 10 dimensions keep their stored 2).

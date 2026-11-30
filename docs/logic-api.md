# Logic API: `js/logicops.js`

One set of pure functions for editing the logic / objects of a drawn part (no page access; works in the web and in node). Every part of the web calls this set (Properties "เกิดเมื่อ", Logic tab, Daylight Cut/Fill, Intersect, Offset, Extend to Surface, Clipped Surface Link, Array, Parameter table, draw into branch `B`). prompt-6 wraps it as MCP tools.

- Result: `{ ok: true, …result, warnings? }` or `{ ok: false, error: "Thai message" }`. **On error the spec does not change at all** (works on a copy first, then replaces · same `spec` object).
- In the web, call through `specEdit(sp => Logic.xxx(sp, …), item, "action name")` = 1 Undo · an error = a message in the banner and no Undo step.
- The last `opts` argument (optional) = `{ codeParams }`: parameters of existing code (imported files) that expressions may use.
- Names (conditions, etc.): English letters / digits / `_`, not starting with a digit · must not duplicate parameters / conditions / points · must not be names the code uses (`Logic.RESERVED`, forms like `P1` `L2` `D3` `B4` `C5` …) / words used in expressions.

The table below is generated from `Logic.META` in `logicops.js`, the same source as `Logic.catalog()`. After adding a function, add its META row and run `node SA.Tests/gen-logic-doc.js`; `logicbatch.test.js` fails if the two differ.

Functions added in round 6 report errors in English because the AI reads them. Older functions still report in Thai.

## applyBatch

```js
Logic.applyBatch(spec, [
  { as: "a", fn: "addPoint", args: [{ type: "delta", from: "P1", dx: "Width", dy: "0" }, ["Top"]] },
  { fn: "addLink", args: ["P1", "${a.result}", { codes: ["Top"] }] }
]);   // { ok, results: [...], warnings: [...] } or { ok: false, error: "op 1 (addLink): ...", failedOp: 1 }
```

- Runs in order, all or nothing: on failure the spec is unchanged.
- `as` names an op's result. `${name.path}` in any string reads it, including inside expressions (`"${a.result}.y - H"`). A string that is exactly one reference keeps the value's type (lists, objects).
- `fn` must be a batch function in `Logic.META`. Nothing is evaluated as code.

## Functions

<!-- BEGIN generated from Logic.META by SA.Tests/gen-logic-doc.js. Do not edit by hand. -->

### Conditions

| Function | Does | Possible errors |
|---|---|---|
| `addCondition({ name?, expr, note?, parentBranch?, decision?, label?, yes?, no? })` | Condition + if decision + yes / no branches (names start at Cond1). parentBranch = the "no" branch of another decision = elif. decision: false = condition only. | Duplicate / reserved name, not true/false, missing point, missing branch |
| `editCondition(name, { expr?, note? })` | Edit expression / note. | Wrong type, circular reference |
| `renameCondition(old, name)` | Tests / expressions / labels using the old name follow. | Duplicate name |
| `removeCondition(name, { how })` | Decisions using it are deleted too (how). | Still used by another expression (lists them) |

### Decisions

| Function | Does | Possible errors |
|---|---|---|
| `addDecision({ parentBranch?, kind, test, label?, cases?, elseLabel? })` | if (true/false expression) or switch (numeric expression + cases: [{ value, label }] + else always last). | Test type, duplicate / non-numeric case |
| `editDecision(id, { test?, label?, kind? })` | Change if / switch (yes = case 1, no = else). | A switch with several cases cannot become if |
| `removeDecision(id, { how })` | how: parent (default) \| always \| remove (deletes objects too). Nested decisions go too. |  |
| `moveDecision(id, parentBranch \| null)` | Moves the whole block to nest in another branch (make / undo elif). | Moving into its own branch |
| `addCase(decisionId, { value, label? })` | Add a switch case (inserted before else). | Duplicate value |
| `editCase(branchId, { value?, label? })` | Edit a switch case. | Duplicate value, editing else |
| `removeCase(branchId, { how })` | Delete a switch case. | Deleting else |
| `moveCase(branchId, index)` | Reorder a switch case. | Moving else |
| `renameBranch(id, label)` | Branch name. | Empty |
| `setBranch(ids, branchId \| null)` | Moves points / links / shapes. R# rotation group / A# Array = the whole group. null = always occurs. Returns warnings (branchRisks). | Missing id / branch |

### Variables

| Function | Does | Possible errors |
|---|---|---|
| `addVariable({ name, kind?, unit?, expr, rules?: [{ when, value, warn?, error? }], note?, index? })` | Variable (rules = if / elif, first true wins). kind: "bool" = condition only. | Duplicate / reserved name, expression type, cycles, unknown {name} in text, missing CorridorError |
| `editVariable(name, { … })` | Edit a variable (same fields). | As addVariable |
| `renameVariable(old, name)` | Expressions and warning text follow. | Duplicate name |
| `removeVariable(name)` | Delete a variable. | Still in use |
| `moveVariable(name, index)` | Reorder a variable. |  |
| `variableUses(name)` | Where a variable is used. |  |

### Parameters

| Function | Does | Possible errors |
|---|---|---|
| `addParam({ name, kind?, default, displayName?, unit?, positive?, min?, max? })` | Add a parameter. kind: double (default) \| long. unit: number \| slope \| length \| percent. | Bad / duplicate name, non-numeric default, min > max, unknown unit |
| `editParam(name, { name?, kind?, default?, displayName?, unit?, positive?, min?, max? })` | Edit a parameter. Renaming updates every expression. | As addParam |
| `removeParam(name)` | Delete a parameter. | Still used by expressions (lists them), Side parameter |
| `setParamBounds(name, { positive, min, max })` | Parameter limits. |  |
| `setParamInfo(name, { description?, options?: [{ value, label }] })` | Description and options (a list in Civil 3D, long parameters only) for the .atc. Empty description / null options remove them. Warns when the default is not an option. | Missing parameter, options on a double, duplicate value / label |
| `setParamUnit(name, unit)` | Parameter value type. |  |

### Objects

| Function | Does | Possible errors |
|---|---|---|
| `addPoint(def, codes?, { aux?, branch? })` | Add a point. def.type: delta, polar, slopeLength, slopeToSurface, onSurface, between, intersect, offset, alongLine, extendToGround, firstOf, external (fields: catalog pointTypes). Returns the id in result. | Unknown type, missing field / point, bad expression |
| `editPoint(id, patch)` | Merge fields into a point definition (a different type replaces it). | As addPoint, circular reference, origin / tangent / lastOf |
| `setCodes(ids, codes)` | Replace the codes of points / links / shapes. | Missing id |
| `setAuxiliary(ids, on, { cascade? })` | Make points / links auxiliary or real. cascade accepts the side effects the UI asks about. | Side effects without cascade, shape id |
| `removeObjects(ids)` | Delete objects and what depends on them (listed in warnings). | Missing id, origin |
| `addLink(a, b, { type?, codes?, aux?, optional?, branch?, target?, via?, radius?, sweep?, large?, seg? })` | Add a link. type: straight (default) \| followSurface \| arc3 (via) \| arcR (radius, sweep cw \| ccw, large). | Same point twice, missing point, real link on an auxiliary point |
| `editLink(id, patch)` | Edit link fields: codes, codesGround, codesLine, optional, target, radius, sweep, large, seg, side, refLink, refLevel. | Other fields, bad expression |
| `addFillet(link1, link2, radius, { aux? })` | Fillet at the corner of 2 straight links. | Not straight / not joined |
| `addShape(linkIds, codes?, { branch? })` | Add a shape from links in order around it. | Fewer than 3 links, auxiliary link |
| `addPolygon(pointIds, { codes?, linkCodes? })` | Free polygon: links around the points + a shape. Returns links, shape. | Fewer than 3 points, auxiliary point |
| `addRegularPolygon({ center, n, radius, angle?, mode?, aux?, codes? })` | Regular polygon, n 3–24. mode: inscribed \| to edge midpoint. | Bad n, missing centre |
| `addRotateGroup(ids, pivot, angle)` | Rotation group (angle may be an expression). Points that cannot rotate are listed in warnings. | Nothing can rotate |
| `moveObjects(ids, { dx, dy, convert? })` | Move by dx, dy (right +, up +, Side = Right frame), keeping point meanings. | Blocked points without convert |
| `copyObjects(ids, { dx, dy, convert? })` | Copy, then move the copy. Returns the new points, links, shapes, map. | Blocked points without convert |

### Display

| Function | Does | Possible errors |
|---|---|---|
| `setOverride(id, { link \| shape \| point: { field: value } })` | Web-only style of one point / link / shape, merged field by field over the style of its code (like an object not using ByLayer). link: color, linetype solid \| dashed \| center \| hidden, weight mm. shape: fill, alpha, hatch (SOLID, ANSI31, ANSI37, AR-CONC, EARTH, GRAVEL, NONE or { pattern, scale, angle, color }). point: marker square \| circle \| cross \| triangle \| none, color, size. null removes one field. Never reaches the generated C#. | Missing id, field of another kind, bad value |
| `clearOverride(id, kind?)` | Back to ByCode: removes the override of the object (or only its kind). | Missing id, wrong kind |
| `addDim({ kind, a, b, offset?, label?, decimals?, prefix?, suffix?, arrow?, size?, textAt? })` | Web-only dimension between two points (ids, never coordinates). kind: h \| v \| aligned. offset = distance of the dimension line from the middle of the two points (Side = Right frame: h up +, v outward +, aligned left of a -> b). The value is always measured from the two points. label: "auto" (default: shows the parameter when one delta / slopeLength / polar definition joins the two points with exactly that name) \| a parameter name \| null (number only). Optional (missing = the Format default of the style file): decimals 0-6, prefix / suffix (text before / after the value, at most 20 characters), arrow tick \| arrow \| dot, size (text px 6-48), textAt (text position along the line, 0-1, default 0.5). Returns the id (D1 …, never reused: display.seq). Never reaches the generated C#. | Bad kind, missing point, same point twice, bad offset / label / decimals / prefix / suffix / arrow / size / textAt |
| `addSlopeLabel({ link, format?, decimals?, size?, at? })` | Web-only slope label on a straight link, computed from the link. format: ratio (default, 1:2.00 = V:H) \| ratioHV (0.50:1 = H:V) \| percent (5.0%) \| degrees (26.6°) \| auto (1:x when steeper than 5 %, else %). Optional: decimals 0-6 (default ratio 2, percent 1, degrees 1), size (text px 6-48), at (position along the link 0-1, default 0.5). Returns the id (G1 …, never reused). | Missing / not straight link, bad format / decimals / size / at |
| `addNote({ text, at: { point, dx?, dy? } \| { x, y }, leader?, size?, arrow? })` | Web-only Text / Leader: anchored at point + (dx, dy), or floating at { x, y } (drawing units from the origin; both in the Side = Right frame; Side Left mirrors the position, never the text; a floating text follows nothing). Text may hold {expression} (same as number fields: {Hcrest}, {Wcrest*2}), shown with its current value; an unknown name or bad expression shows {?}; a line break in text = a new line. leader: true = an arrow to the anchor point (anchored only), a point id = to that point (follows it), { x, y } = a free tip that stays, false / null (default) = none. Optional: size (text px 6-48), arrow tick \| arrow \| dot (missing = Format default). Returns the id (N1 …, never reused). Never reaches the generated C#. | Empty text, missing point, bad at / dx / dy / leader / size / arrow |
| `addAngle({ a, v, b, r?, decimals?, size? })` | Web-only angle at the vertex v between v -> a and v -> b (three different point ids), 0-180 degrees (the smaller side), shown as an arc with the text 33.7°. Optional: r (arc radius, screen px 8-200, default 24), decimals 0-6 (default 1), size (text px 6-48). Returns the id (A1 …, never reused). Never reaches the generated C#. | Missing point, same point twice, bad r / decimals / size |
| `addRadius({ link, decimals?, prefix?, size?, at? })` | Web-only radius label on an arc link (arc3, arcR, fillet): text prefix + radius, e.g. R 1.25. Optional: decimals 0-6 (missing = the Format default), prefix (default "R ", "" = none, at most 20 characters), size (text px 6-48), at (position along the arc 0-1, default 0.5). Hidden while the link is not an arc (bad radius). Returns the id (R1 …, never reused). | Missing / not an arc link, bad decimals / prefix / size / at |
| `addLevel({ point, dx?, dy?, decimals?, prefix?, size? })` | Web-only level label of a point: its Y (subassembly frame, the same for both sides) with a level triangle, e.g. EL -1.25. Text at point + (dx, dy) (drawing units, Side = Right frame, default 0, 0). Optional: decimals 0-6 (missing = the Format default), prefix (default "EL ", "" = none, at most 20 characters), size (text px 6-48). Returns the id (E1 …, never reused). | Missing point, bad dx / dy / decimals / prefix / size |
| `updateAnnotation(id, { … })` | Change fields of a dimension (kind, a, b, offset, label, decimals, prefix, suffix, arrow, size, textAt), a slope label (link, format, decimals, size, at), a note (text, at, leader, size, arrow), an angle (a, v, b, r, decimals, size), a radius label (link, decimals, prefix, size, at) or a level (point, dx, dy, decimals, prefix, size). null for an optional field removes it (back to the Format default). Note at: { x, y } = floating, { point, … } = anchored, { dx } / { dy } / { x } / { y } alone are merged (moves the text only). Dragging a dimension line changes offset only. | Missing id, field of another kind, bad value |
| `removeAnnotation(ids)` | Delete dimensions / slope labels / notes / angles / radius labels / levels. Deleting a point / link (removeObjects) also deletes the annotations bound to it (listed in warnings); a note whose leader point goes keeps its text without the leader. | Missing id |

### Tools

| Function | Does | Possible errors |
|---|---|---|
| `addCutFill({ hinge, cut, fill, params, dir, … })` | Daylight Cut/Fill. cut / fill = number x of 1:x, or text like a slope field: 1:1.5, 0.667, 2%, parameter name, expression. | As the tool |
| `addIntersect(link1, link2, { trim, keep1, keep2, aux })` | Intersect two straight links. | Parallel, not straight |
| `addOffset(linkId, dist, side, { aux })` | Parallel line: 2 points + link. | Not straight, bad expression |
| `addOffsetSet(links, { distance, side?, inside?, join?, linkCode?, pointCode?, aux? })` | Offset Edges: parallel lines along the chosen straight links, kept associative (they follow the sources and the distance). Links joined end to end form chains (open, or closed = no free ends); side 1 = left / -1 = right of each chain's direction (Side = Right frame); inside: true / false for closed chains (stored counter-clockwise, so inside = left). join: miter (default; parallel corners or a miter farther than 10 x distance fall back to none + warning) \| none. No codes by default (a dashed look needs a link code: Style by code). Returns the set id O1 ..., points, links, skipped. | Branching selection, nothing straight, distance 0, bad expression |
| `updateOffsetSet(id, { distance?, side?, join?, linkCode?, pointCode?, aux?, free?: [corner keys], edges?: [{ link, distance?, extStart?, extEnd? }] })` | Change a set; the ids of its lines stay. Per edge: distance (empty = the set's), extStart / extEnd = extend (+) or shorten (-) a free end (chain ends, freed corners, or every end with join none) along the line. free = the whole list of corners that are not joined although join is miter (keys "L2>L3" = end of L2 / start of L3; a closed loop opens there). | Missing set / edge / corner, distance 0, bad expression |
| `setOffsetCorner(id, corner, "joined" \| "free")` | One corner of an Offset Set: joined (miter) or free. A free corner gives both neighbouring line ends their own extStart / extEnd; freeing every corner = join none. | Missing set / corner |
| `detachOffsetSet(id)` | Remove the set record; its points and links stay as ordinary offset / intersect / alongLine objects. | Missing set |
| `removeOffsetSet(id)` | Delete the set and its lines. | Missing set |
| `addExtendToGround(linkId, end, { codes, pointCodes, maxDistance, rewire, target })` | Extend to Surface. Returns tip (real end), link. | Not straight |
| `addFollowClipped(from, to, { refLink \| refLevel, side, codes, codesGround, codesLine, target, aux })` | Clipped Surface Link. Returns link. | Missing reference |

### Arrays

| Function | Does | Possible errors |
|---|---|---|
| `addArray(sel, { n, dx, dy, join, loop? })` | Array or Loop (loop: { n, nMax, nRound }). Returns id. | See array-loop.md |
| `updateArray(id, { dx, dy, n, nMax, nRound })` | Edit an Array / Loop; n or nMax may rebuild. | Members referenced from outside |
| `rebuildArray(id, { n, join })` | Rebuild an Array. | Members referenced from outside |
| `setArrayLoop(id, loop \| null)` | Loop on / off. | Invalid N / max / rounding |
| `removeArray(id)` | Dissolve an Array (objects stay). | Missing Array |
| `addLastOf(arrayId, pointId, opts?)` | Create a "last set" point. Returns the id in result. | Point not in the original set, missing Array |

### Batch

| Function | Does | Possible errors |
|---|---|---|
| `applyBatch(ops)` | Run [{ fn, args, as? }] in order, all or nothing. "${name.path}" in a string reads an earlier op's result. Failure returns failedOp and the reason. | Any op's error, unknown fn or reference |
| `setClassName({ className?, namespace? })` | Rename the C# class and / or namespace (default namespace TestSubassembly). Save (.cs) from the Build dialog renames them in the file too. | Invalid name, reserved SaDrawing_ prefix |
| `newSubassembly(name, { namespace?, sideParam?, targets? })` | New spec. Takes no spec argument; the result is the spec. | Invalid class name |

### Reading

| Function | Does | Possible errors |
|---|---|---|
| `catalog()` | Functions, point types, link types and key rules. |  |
| `describe(evalResult?)` | Short JSON: parameters, conditions (+ current values), decision → branch → object (+ occurs?), always-occurring objects, arrays, risks. |  |
| `toText(evalResult?)` | Text view (variables / conditions / arrays / always occurs / if · elif · switch, any depth). With results, appends "← now" (in the page language). |  |
| `diffText(before, after)` | What changed between two specs, as lines (+ added, - removed, ~ edited). |  |
| `nameError(name)` | Check a name. |  |
| `freeCondName()` | Next free condition name. |  |
| `guessError(when)` | Guess the CorridorError for a rule condition. |  |

<!-- END generated -->

Example (node; see `SA.Tests/js/logicops.test.js`):

```js
const r = Logic.addCondition(spec, { name: "IsCut", expr: "ground(P2) > P2.y" });      // { ok, cond: "C1", decision: "D1", yes: "B1", no: "B2" }
Logic.setBranch(spec, ["P3", "L2"], r.yes);                                            // the cut slope occurs only in the yes branch
Logic.addCondition(spec, { name: "HighFill", expr: "P2.y - ground(P2) > 3", parentBranch: r.no });   // elif
const w = Logic.addDecision(spec, { kind: "switch", test: "ProtectionType", cases: [{ value: 1, label: "หินเรียง" }, { value: 2, label: "คอนกรีต" }] });
Logic.addCase(spec, w.decision, { value: 1 });   // { ok: false, error: "ค่า case 1 ซ้ำ" }; the spec does not change
```

## Offset Edges sets (round 17)

`addOffsetSet(links, { distance, inside | side, join, linkCode, pointCode, aux }, { ctx? })` groups the chosen straight links into chains and makes one line per edge; the record `spec.offsetSets[]` keeps the meaning (`id`, `side`, `join`, `distance`, codes, `aux`, `chains: [{ closed, edges: [{ link, rev, distance?, extStart?, extEnd? }] }]`, `made: { key: id }`). The lines are ordinary `offset` / `intersect` / `alongLine` points and straight links with **stable ids per key** (`L2.a`, `L2.b`, `L2>L3`, `L2.s`, `L2.e`, `L2.l`), so `updateOffsetSet` keeps them and only adds / removes what the change needs. `opts.ctx` = the evaluation context used to decide Miter fallbacks (the web passes the item's values; default = Layout with default values). `detachOffsetSet` drops the record, `removeOffsetSet` drops the record and the lines. `editPoint` refuses a set's point. `removeObjects` rebuilds a set whose source edge goes and detaches a set whose own line goes, with a warning. `describe` lists `offsetSets`, `toText` an "Offset Sets:" block. Codes: the set's `linkCode` / `pointCode` win when given; when empty, codes put on a line by hand stay through rebuilds. Spec core: `Spec.offsetChains`, `offsetChainsOriented`, `buildOffsetSet`, `offsetSetOf` in `js/spec.js`; tests `SA.Tests/js/offsetedges.test.js`.

**Free corners (round 17b).** `offsetSets[].free` lists corner keys (`"L2>L3"` = end of L2 / start of L3 in the chain's travel order) that are not joined although `join` is `"miter"`; absent = none, ignored with `join: "none"`. `setOffsetCorner(id, corner, "joined" | "free")` changes one corner, `updateOffsetSet(id, { free: [...] })` sets the whole list (unknown keys are refused). A free corner's two line ends take the edges' `extEnd` / `extStart`; a closed loop opens there; no warning for a user-chosen free corner (also when it would have fallen back anyway). Keys that stop being corners (an edge deleted, a chain split) are dropped on rebuild. `describe` / `toText` show the list. Core: `Spec.osetCorners`, `offsetCornerState`, `setOffsetCorner`; tests in `SA.Tests/js/offsetedges.test.js`.

**Between, Mode dl (round 17b).** `addPoint` / `editPoint` take `{ type: "between", a, b, mode: "dl", dl }` (distance from a toward b; no `mode` = ratio `t`). `editPoint(id, { mode })` without the new value converts plain numbers (`dl = t × length` with Layout positions) and keeps anything else as typed with a warning. Core `Spec.betweenMode`; tests `SA.Tests/js/between.test.js`.

## Display overrides (round 10)

`setOverride(spec, id, { link | shape | point: { field: value } })` stores a per-object style in `spec.display.overrides[id]` (like an object that does not use ByLayer). Fields merge one at a time over the style of the object's code (`js/style.js`, `docs/display.md`); `null` removes one field; a hatch object merges into the existing hatch. `clearOverride(spec, id, kind?)` goes back to ByCode. Values are checked by `Style.checkField` (colours `#rrggbb`, linetype `solid | dashed | center | hidden`, weight in mm, alpha 0-1, hatch `SOLID | ANSI31 | ANSI37 | AR-CONC | EARTH | GRAVEL | NONE`, marker `square | circle | cross | triangle | none`). Errors are in English.

- `display` is web only: the generator ignores it, and it is written only when it holds something (`Spec.cleanDisplay`), so a spec with no overrides stays byte-identical to before.
- Cascades: `removeObjects` (and everything that removes objects through `Spec.removeCascade`) removes the overrides of removed ids and lists them in `warnings`; `copyObjects` copies the overrides of copied points / links / shapes to the copies.
- In the web: Properties › Display (`propsDisplay` in `js/stylepal.js`) calls them through `specEdit` (one Undo step).

## Dimensions and slope labels (round 10 M2)

`addDim(spec, { kind, a, b, offset?, label?, decimals? })` adds `{ id: "D1", kind, a, b, offset, label, decimals }` to `spec.display.dims`; `addSlopeLabel(spec, { link, format? })` adds `{ id: "G1", link, format }` to `spec.display.slopes`. Both return the new id in `result`. Ids are never reused within a spec: `display.seq = { D, G, N }` keeps the highest number handed out (written by the add ops, so Undo restores it). `updateAnnotation(spec, id, patch)` changes fields of one kind only (a dimension: `kind, a, b, offset, label, decimals`; a slope label: `link, format`) and checks the result; `removeAnnotation(spec, ids)` is all or nothing. Errors are in English and leave the spec unchanged.

- `kind`: `h | v | aligned`. `a`, `b`: two different point ids. `offset`: distance of the dimension line from the middle of the two points, in drawing units, in the Side = Right frame (h: up +, v: outward +, aligned: left of a -> b); Side Left mirrors it.
- `label`: `"auto"` (default) shows `(name)` after the value when one `delta` (`dx` for h, `dy` for v, the non-zero one for aligned), `slopeLength` (`length` measured `dx` / `dy` / along) or `polar` (`length`, aligned) definition joins the two points and that field is exactly one parameter name (a leading minus is allowed); an expression such as `Wcrest/2` gives no label. A parameter name = always that name. `null` = number only. `decimals` 0-6, default 2.
- `format`: `auto` (default; `1:x` when steeper than 5 %, else `%`), `ratio` (`1:2.00`), `percent` (`5.0%`). Straight links only.
- Cascades: `removeObjects` (via `Spec.removeCascade`) removes dimensions on removed points and slope labels on removed links, listed in `warnings` ("Annotations removed with them"); `removeDecision`, `removeCase` and `removeCondition` with `how: remove` give the same warning; `removeParam` sets a dimension label naming it back to `"auto"`; renaming a parameter (`editParam` name) renames the label; `copyObjects` does not copy annotations.
- Pure helpers in `js/display.js` (`Display`, no DOM): `dimValue`, `dimText`, `autoLabel`, `labelOf`, `slopeText`, `dimGeom`, `offsetAt`, `visible`, `upright`. The page code is `js/annot.js` (Annotate tab, drawing, drag, Properties).
- Auto label and rotate groups (M3): no auto label when either point is in a rotate group (`addRotateGroup`), because the rotation can change the measured component. An explicit parameter label stays.

## Notes and cross-item dimensions (round 10 M3)

`addNote(spec, { text, at: { point, dx?, dy? }, leader? })` adds `{ id: "N1", text, at: { point, dx, dy }, leader }` to `spec.display.notes` and returns the id. `dx` / `dy` (default 0) place the text from the point in drawing units, in the Side = Right frame (Side Left mirrors the position; the text is never mirrored). `leader`: `true` = a line to the anchor point, a point id = to that point, `false` / `null` (default) = none. `updateAnnotation` on a note takes `text`, `at` (merged: `{ at: { dx, dy } }` moves the text and keeps the point; dragging the text does this) and `leader` (same values).

- `text` (1-500 characters) may hold `{expression}`: the same `Expr` as number fields (parameters, variables, `P2.x`, `if(…)`, …). `Display.noteText(spec, result, note)` shows the current value (up to 3 decimals); an unknown name, a bad expression or a non-number shows `{?}`.
- Renaming a parameter, variable or condition renames it inside `{…}` only (`Spec.renameInNotes`); other text is untouched. `removeParam` is not blocked by a note: the note shows `{?}`.
- Cascades: removing the anchor point removes the note (warning as for dimensions); removing the leader point only turns the leader off. Array / Loop with fewer sets (`updateArray` n / nMax, `setArrayLoop`, `rebuildArray`): annotations and overrides bound to members that no longer exist are removed (`Spec.pruneDisplay`) with the same warning, instead of being left as dead data (member ids are handed out again on every rebuild, so they could not come back reliably).

**Project-level (cross-item) dimensions.** A dimension whose two points are in different subassemblies lives in the project file (`display` of the `.assembly.json`). The same `addDim` / `updateAnnotation` / `removeAnnotation` work on a **project doc** built by `Display.projDoc(projectDisplay, items)`: `{ display, items: { <item id>: { points: [ids] | null } } }`. There `a` / `b` are `{ item, point }`; both items must exist and have drawn points (`null` = file missing / hand-written), the two items must differ (a dimension inside one item belongs in its `.cs`), and `label` must be `"auto"` or `null` (no parameter label; `"auto"` shows the value only). `addNote` and `addSlopeLabel` refuse a project doc (they belong to one item). Ids `D1…` come from the project's own `display.seq`. In the web, `projEdit(fn, label)` (`js/annot.js`) runs the function on a project doc and writes `WS().display` back = one Undo step (History snapshots `projDisplay`). `Display.projPrune(display, items)` removes project dimensions bound to a removed item or to a point gone from a loaded spec (an item whose file is missing keeps them, hidden); the page calls it after `specEdit`, `removeItem` and `removeAsm` in the same Undo step and lists the removed ids in Messages.

## Lower-level functions from round 4c

In `spec.js` (`Spec.*`), usable in the web and in node:

`setParamBounds(spec, name, { positive, min, max })` · `paramBoundsIssue(param)` · `addCutFill(spec, o)` · `addIntersect(spec, l1, l2, { trim, keep1, keep2, aux })` · `addOffset(spec, linkId, dist, side, { aux })` · `addExtendToGround(spec, linkId, end, { codes, pointCodes, maxDistance, rewire, target })` · `addFollowClipped(spec, from, to, { refLink | refLevel, side, codes, codesGround, codesLine, target, aux })` · `clipPath(...)` · `addArray(spec, sel, { n, dx, dy, join })` / `updateArray(spec, g, { dx, dy })` / `rebuildArray(spec, g, { n, join })` / `arrayOf(spec, kind, id)` · `isAlias(spec, id)` / `auxEnd(spec, id)` (real end).

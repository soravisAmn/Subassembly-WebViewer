# Round 17b design: free corners for Offset Edges + Select tool with grips

Prompt: `prompt-17b.md`. Log of the unattended run: `report-prompt-17b.log`.

## 1. Inventory (M0, after round 17, commit 44f73b5)

| Topic | Where | Finding |
|---|---|---|
| Corner decision | `js/spec.js` `buildOffsetSet` (~1807) | `off` = Set of corner keys `A>B` that are not joined; filled only for parallel / sharp (> 10 × distance) Miter corners, each with a warning. `osetPlan` (~1740) asks `joined(i, j)`: `g.join === "miter"` and the key is not in `off`. |
| Free ends | `osetPlan` | a not-joined end uses `Lk.a` / `Lk.b` (always planned) or `Lk.s` / `Lk.e` (`alongLine`, only when `extStart` / `extEnd` is non-zero). A closed chain with a not-joined corner is already "open" there: nothing else is needed. |
| Logic API | `js/logicops.js` `updateOffsetSet` (META row in `sa_catalog`) → `Spec.updateOffsetSet(spec, id, patch, ctx)` | patch fields `distance, side, join, linkCode, pointCode, aux, edges[]`. |
| Dialog | `js/offsetedges.js` (Edit Offset Set…, ~165–200) | Start ± / End ± cells are `disabled` "joined" when the end is a Miter corner. |
| C# | `CodeGenerator.cs` | `offsetSets` is never read by C# (JsonElement); derived objects are ordinary `offset` / `intersect` / `alongLine` points. A free corner changes only which ordinary points exist. |
| Point "On the line between 2 points" | type `between { a, b, t }`: `spec.js` evaluator ~491, `EXPR_FIELDS between: ["t"]`, `ui.js` ~847 Properties, `logicops.js` ~716, C# `Between(cs, id, a, b, t)` | no mode today. `AlongLine(cs, id, from, toward, d, clamp)` (round 17) is emitted only when a point uses it. |
| Picking | `js/workspace.js` pointerdown / move / `endDrag` (~515–660), `js/select.js` (pure window / crossing), `pickAdd`, `setSel`, `setSelList` | The "no tool" state already picks (click, Shift, window / crossing). Kinds `dpt` / `dlink` / `dshape` inside Edit. No grips (grep `grip`: nothing). |
| Move | `js/cmd.js` `applyDrawn` → `Ops.plan` / `Ops.apply` (`js/ops.js`), `specEdit(fn, it, label)` = one Undo step | derived points are `blocked` with a reason (`ops.why.*`); `polar` / `slopeLength` are converted to `delta` (same as Move). |
| Delete | `sel.delete` (Delete / Backspace) → `deleteSelection` (`ui.js` 47) → `deleteDrawnSet` / `deleteAnnots` / `removeItems` | the round 17 set rules (detach / rebuild) are inside `removeCascade`. No canvas selection of underlays. |
| Underlay | `js/underlay.js` (`UnderlayMath`: `apply`, `compose`, `scaleAbout`, `corners`, `centre`, `hitHandle`; `UnderlayModel.move / scale / remove`, `geo()` sets `stale` when the image has calibration points), `js/underlaypal.js` (palette selection `state.ulSel`, Move / Scale / Rotate commands with typing, `Underlay.key(e)` first in `main.js`) | `stale` is already the "calibration became manual" state with a palette note (`ul.stale`). |
| Esc | `main.js` keydown | modal / menus → Underlay command → Annotate → Tracking points → `cmd` (Move / Copy / Rotate) → intersect pick → Offset Edges side stage → draw chain → draw tool → add-surface mode → box → clear selection. |
| Keys | `commands.js` `keys:` | single letters in use: a, b, c, f, m, r, x, z + draw tools p, l, s, i, o (+ in-command t, e, n, k, c). **V is free** (Annotate "v" is a tool name, not a key). |

## 2. Answers to the M0 questions (run instruction: "as proposed")

| # | Answer |
|---|---|
| 1 | `free` list on the set, corner keys exactly as in `made` (`L2>L3` = end of L2 / start of L3 in travel order). |
| 2 | A closed loop opens at its free corners; all other corners stay joined. Nothing in `chains` is re-ordered (the ring is opened in the geometry only), so ids stay stable. |
| 3 | Select key **V** (free). |
| 4 | Underlay corner grips keep the aspect by default; Shift releases it only when the underlay's mode is "free" (calibrated free affine; `normEntry` gives every other image mode "aspect", and `UnderlayModel.scale` already forces one factor for them). |
| 5 | Dragging a free point uses the Move op (`Ops.plan` / `Ops.apply`): meanings kept, dependants follow, blocked points get the Move reason. |
| 6 | The Offset Edges end grip snaps the value to the grid snap step and accepts a typed value (Tab / digits) while dragging. |

## 3. Part A — free corners

Spec (`spec.offsetSets[]`):

```
free?: ["L22>L21", …]   // corners that are not joined although join = "miter"; absent / [] = none; ignored when join = "none"
```

- Valid keys = the corners of the set: consecutive edges of a chain `E[i].link>E[i+1].link`, plus `last>first` for a closed chain. `updateOffsetSet` / `setOffsetCorner` reject other keys (`spec.oset.noCorner`). Stored in chain order, no duplicates; empty list = key deleted (old files and files without free corners stay byte-identical).
- `buildOffsetSet`: when `join = "miter"`, every key of `free` is put into `off` first. The parallel / sharp test then skips keys already in `off`, so a fallback corner that the user also freed gives **no warning**.
- `osetPlan` is unchanged: a key in `off` is a not-joined corner, its two ends become free ends (`A.b` / `A.e`, `B.a` / `B.s`) and take the edge's End ± / Start ±. Extension values kept on a joined end stay stored and apply as soon as the corner is freed.
- Toggling a corner only adds / removes the `A>B` intersect point and the `A.e` / `B.s` points (when the edge has a ± value), all through the normal rebuild = one Undo step.
- All corners free = the same derived objects as `join = "none"` (test).
- Switching `join` to `none` and back to `miter` keeps `free`.
- Logic API: `updateOffsetSet(id, { free: [...] })` (whole list) and `setOffsetCorner(id, key, "joined" | "free")` (one corner). Both in `sa_catalog`.
- C#: nothing new (the derived objects are ordinary points). JS = C# checked through `drawing-cases.json` (Right + Left).

## 4. Part C — "On the line between 2 points": Mode Ratio t / Distance dl

Spec: `{ type: "between", a, b, t }` (unchanged, mode absent = ratio) or `{ type: "between", a, b, mode: "dl", dl }`.

- `dl` = distance from a toward b: + toward b (may pass b), − beyond a. Zero-length a–b = the same error as `alongLine`.
- Evaluator: `a + (b − a) · dl / |b − a|`, with the same zero-length message as `alongLine`.
- C#: `AlongLine(cs, Q, a, b, -(dl), false)` (the round 17 helper; `AlongLine` counts "+ beyond from"), so Civil 3D behaviour is that of an existing helper and old files (mode absent) are byte-identical. The helper is emitted when an `alongLine` **or** a `between` with mode `dl` exists. `PointDef` gets `Mode` and `Dl`.
- `EXPR_FIELDS.between = ["t", "dl"]` (rename / parameter references see both).
- Mode switch (Properties and `Logic.editPoint` with `{ mode }`): plain numbers + both ends evaluated → converted (`dl = t · length`, `t = dl / length`); otherwise the text is kept and a one-line note says it was not converted.

## 5. Part B — Select tool with grips

### 5.1 Select state

- Select = no draw tool, no command (`cmd.name`), no Annotate tool, no Underlay command, no add-surface mode. It is the state the app already falls back to; round 17b names it: ribbon button **Select** (`sel.tool`, arrow icon, key **V**), first item of Home and of Draw › Draw; `active` when the state is Select. The button / V end whatever runs (as Esc would, without clearing the selection).
- Cursor: arrow (default) in Select; draw tools keep their crosshair.
- Banner hint when Select starts after a tool: nothing (AutoCAD-like quiet state).

### 5.2 Esc order (unchanged chain, now documented)

1. dialog / menu → 2. Underlay command step → 3. Annotate tool → 4. tracking points → 5. Move / Copy / Rotate → 6. grip drag (cancel, restore) → 7. Intersect pick / Offset Edges side stage / draw chain → 8. draw tool (back to Select) → 9. add-surface mode → 10. box → 11. clear the selection.

### 5.3 Grips (`js/grips.js` pure + page part in `workspace.js`)

Shown only for the selection (at most 60 grips; more = none, hint), drawn in the overlay as 8 px squares (screen-size constant); hot grip filled. A drag < 3 px is a click. One Undo step per drag (`specEdit` / underlay `apply`). Esc during a drag cancels.

| Object (selection) | Grips | Drag result |
|---|---|---|
| Image underlay (`{ type: "ul", id }`) | 4 corners + centre; none when locked (hint "locked") | corner = scale about the opposite corner in the image's own axes, aspect kept (Shift = free when the mode is "free", §2 Q4); centre = move. Calibrated image → `stale` (existing palette note). Delete removes it (`UnderlayModel.remove`). |
| Free point (`delta`, `polar`, `slopeLength`, origin-free types Move can edit) | the point | Move op by the dragged vector (snap / Ortho / grid as Move) |
| Derived point (offset, intersect, alongLine, between, tangent, extendToGround, onSurface, …) | the point, grey | no drag; hint "edit its parameters in Properties" / "in Edit Offset Set…" for set objects |
| Straight link | 2 end grips + mid grip | end = drag that point (rules as a point); mid = Move both ends when Move can move them, else hint |
| Offset Edges line (derived link of a set) | end grips at free ends only | drag along the line; value → that edge's Start ± / End ± (`updateOffsetSet`), rounded to the grid step, typed value with Tab / digits; tooltip `+0.100`; joined end: no grip, hint "free the corner in Edit Offset Set…" |
| Whole set | none | double-click / right-click → Edit Offset Set… |

Sign of the end grip value = round 17 `alongLine`: + extends the line beyond that end.

### 5.4 Milestones of this run

M1 Part A core + tests · M2 Part A UI + Part C · M3 Select state, button, Esc, Delete, `grips.js` core (all pure functions of the table) + page grip drawing and drag loop for points / link ends · M4 the other grip kinds (underlay, Offset Edges ends, link mid) · M5 docs, checklists, version.

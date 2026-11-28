# Round 17 design: Offset Edges

Milestone 0 output for `prompt-17.md`. The user's M0 answers: **"as proposed"** for all 8 questions (section 9 of the prompt), given in the run instruction ("answer its questions with the proposed defaults").

## 1. Inventory (after round 16b)

| Item | Where / what |
|---|---|
| Offset tool | `js/draw.js` `offsetPreview()` / `offsetClick()` (≈ line 840): the side is taken on screen, then multiplied by `r.flip` (= F) so it is stored in the Side = Right frame. Creates via `Logic.addOffset` → `Spec.addOffset` (2 `offset` points + 1 link). Mate edit of single Offset points: `js/ui.js` Properties. Unchanged this round. |
| Point model | `spec.points[] = { id, codes, def, auxiliary?, branch? }`; refs through `REF_KEYS` (`from, a, b, a1, a2, b1, b2, corner, toward, other, along`); expression fields per type in `Spec.EXPR_FIELDS`. Evaluator `calcPoint()` in `js/spec.js`; C# `PointLine()` + helpers in `CodeGenerator.cs` (`Helpers()`); C# `PointDef` in `DrawingSpec.cs`. |
| Group records | Same pattern already used by `spec.arrays` (Array: source + members, rebuilt by `Spec.rebuildArray`), `spec.polygons`, `spec.rotations`. An offset set is a fourth such record. |
| Removal | `Spec.removeCascade` prunes polygons / arrays / rotations whose parts are gone. Offset sets hook in there. |
| Spec in the `.cs` | `CodeGenerator.SpecLine(rawJson)` writes the **raw** JSON of the page, so unknown keys (`offsetSets`) survive in the `.cs` without C# knowing them. `DrawingSpec` ignores unknown keys when it parses. |
| Logic API | `js/logicops.js` (`txn` copy-then-replace, `META` → catalog + `docs/logic-api.md`); MCP `sa_apply` runs the same functions. |
| Modify panel | `js/commands.js` `RIBBON` → Modify tab. |
| Tree | `js/ui.js` lists points / links flat in drawing order with tags (aux, branch). |
| Style Linetype | `js/stylepal.js` has a Linetype select per code (`set("link", { linetype })`); `linkLook()` writes `stroke-dasharray` in the `style` attribute. To verify live in M4 (user said "cannot be set"). |
| No-code links | Every generated link is `cs.Links.Add(points, "")` then codes are added (`AddLink` helper), so a link without codes is already the normal case in generated code and in the shim. No change needed; the Civil 3D checklist still asks the user to look at an uncoded set. |
| Parity check | `SA.Tests/js/drawing-cases.json` → `DrawingTests.cs` compares JS (`eval-cli.js`) vs generated C# on the shim: coordinates, link paths, **count of non-info issues**. So set-level notes that C# cannot know are issued at level `"i"` (web only, like Loop notes of round 5b). |

## 2. Spec shape

```js
spec.offsetSets = [{
  id: "O1",                       // O1, O2 … never reused while the set exists
  side: 1,                        // 1 = left of each chain's travel direction, -1 = right (Side = Right frame, like the offset point type)
  join: "miter",                  // "miter" | "none"
  distance: "Cover",              // expression, default for every edge
  linkCode: "",  pointCode: "",   // optional, "" = no code
  aux: false,                     // the whole set is auxiliary
  chains: [{
    closed: false,
    edges: [{ link: "L2", rev: false, distance?: "<expr>", extStart?: "<expr>", extEnd?: "<expr>" }]
  }],
  made: { "<key>": "<id>" }       // derived objects (stable ids, see 3)
}]
```

- One run of the tool = one set, which may hold several chains (the pile: two separate one-edge chains in one set, edited in one table).
- `rev: true` = the chain travels the link from `points[1]` to `points[0]`.
- A closed chain built from a shape / loop is oriented counter-clockwise (Side = Right frame) when created, so `side: 1` = **Inside** for every closed chain.
- Old files: no `offsetSets` = nothing changes. An older app that does not know the key keeps it (raw JSON) and sees ordinary points / links.

## 3. Derived objects (ordinary points / links)

Keys in `made` (edge = its source link id `Lk`):

| Key | Object | Type |
|---|---|---|
| `Lk.a`, `Lk.b` | offset of the edge start / end (travel order) | existing `offset` (a = travel start, b = travel end, `dist` = edge distance or set distance, `side` = set side) |
| `Lk>Lm` | miter corner between consecutive edges | existing `intersect` of the two offset lines |
| `Lk.s`, `Lk.e` | extended / shortened free end | **new `alongLine`** (only when the extension text is not empty / `0`) |
| `Lk.l` | the offset line of the edge | straight link between the edge's start node and end node |

- Start node of an edge = the miter corner with the previous edge, else `Lk.s` when extended, else `Lk.a` (end node likewise).
- Offset points that are not nodes are made **auxiliary** (construction only, never `Points.Add`), so Civil 3D gets exactly the visible line ends.
- Node points get `pointCode`, links get `linkCode`; `aux: true` makes every derived object auxiliary.
- Ids are reused per key on every update (`Logic.updateOffsetSet`); keys that disappear are removed, new keys get new ids.
- Branch: when every source link is in the same branch, the derived objects go into it.

## 4. "Along a line (distance)" point type

`{ type: "alongLine", from, toward, dist, clamp? }`: the point at signed distance `dist` from `from` on the line `toward → from`:

`P = from + dist · (from − toward) / |from − toward|`

- **Positive = beyond `from`, away from `toward`** (extends the line past its end); negative = back towards `toward` (shortens).
- `clamp: true` (sets use it): a shortening longer than the line stops at `toward` (zero length) + warning. Zero-length line = warning, not computed. Frame independent (uses the evaluated, already mirrored points), so Side = Left needs nothing extra.
- C# helper `AlongLine(cs, id, from, toward, dist, clamp)` next to `Offset`, same warnings as the JS evaluator (counted by `DrawingTests`).

## 5. Corners and fallbacks

- **Miter** (default): the corner is an `intersect` of the two offset lines. Decided when the set is built / updated, from the current evaluation (item's values, Layout):
  - parallel / collinear neighbours → that corner becomes **None** + warning in the op result (shown in Messages).
  - miter point farther than 10 × distance from the source corner → **None** + warning.
  - The decision is kept until the next update of the set; at evaluation time the web adds an info note (`"i"`) when a miter corner has become sharper than 10 × distance after a parameter change (C# keeps the intersection; same geometry, no count mismatch).
- **None**: every edge keeps its own two ends; extensions allowed at both ends of every edge.
- Extensions are used only at free ends (open-chain ends, None corners); on miter corners they are ignored and the table disables them.
- Closed chain + Miter: every corner joined, no free ends.
- Edge cases: zero-length source edge → skipped + warning; literal distance `0` → refused; distance evaluating to 0 → info note; inset passing the opposite edge (closed chain whose offset polygon flips orientation) → info note; shortening past the other end → clamped by `alongLine` + warning.

## 6. Follow / delete / detach

- Parameters and moved source points: nothing to do, the derived points are ordinary dependent points.
- Deleting a **source link** (or a source point, which removes its links): the edge's derived objects go, the rest of the set is rebuilt from the remaining edges (chains split where needed); Messages note through `removeObjects` warnings. No edge left = set removed.
- Deleting a **derived** object while its sources still exist: the set is detached (record removed, the other derived objects stay) + warning.
- **Detach** (`Logic.detachOffsetSet`): removes the record; points / links stay as ordinary `offset` / `intersect` / `alongLine` objects.
- **Delete set** (`Logic.removeOffsetSet`): removes the record and its derived objects.
- All are Logic API ops = one undo step each in the web.

## 7. UI

- Tool `offset.edges` ("Offset Edges", Modify panel next to Offset, no default key). Select links (click, Shift / Ctrl add, box), a click inside a shape takes all its edges; Enter → distance (Tab / typing like Offset, `+` makes a parameter) → mouse side ghost → click = create (one undo step). Options keys while the tool runs: `M` Miter / None, `X` Auxiliary, `K` link / point codes (small prompt). Closed chains show "Inside / Outside".
- **Edit Offset Set…**: right-click a derived point / link, a button in Properties, double-click a derived link. M0 pick: the app's **dialog** (`openDialog`), not a new palette: set-wide fields + one row per edge (Distance, Start ±, End ±, resulting length), Apply / Detach / Delete set; the drawing behind shows a live ghost of the edited set while typing.
- Properties of a derived point: "Part of Offset Set O1", fields read-only, button to the dialog. Selecting a derived link highlights the source edges.
- Tree: flat in drawing order with a small `O1` tag (question 8, first option).

## 8. AI / MCP

New Logic functions (`META` group "Tools"): `addOffsetSet(links, { distance, side, join, linkCode, pointCode, aux, inside })`, `updateOffsetSet(id, patch)`, `detachOffsetSet(id)`, `removeOffsetSet(id)`; point type `alongLine` in `catalog().pointTypes`. `describe` / `toText` list sets; `sa_guide.md` gets one paragraph + the pile example.

## 9. Answers to the 8 questions (all "as proposed")

1. Offset Edges, `offset.edges`, Modify panel, no default key.
2. `offsetSets` in `sa-spec`, derived objects ordinary with stable ids.
3. One new point type: `alongLine` ("Along a line (distance)").
4. Miter default, 10 × distance fallback to None.
5. Set-wide + per-edge dialog; Properties read-only with a link to it.
6. Side relative to each chain's direction; whole shape = Inside / Outside.
7. Straight links only this round.
8. Tree flat with an `O1` tag.

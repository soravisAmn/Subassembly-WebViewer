# Round 17b: Free corners for Offset Edges + Select tool with grips

> How to use: tell Claude Code "Read CLAUDE.md and prompt-17b.md, then do Milestone 0".
> One milestone at a time unless the user's message says otherwise; report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). After this round the user runs `build-desktop.bat` for the desktop app.

## 0. Context

Round 17 (Offset Edges) is done and pushed (commit 44f73b5). The user tried it on a closed rectangle (edges L19–L22, Cover 0.10, Miter) and found two gaps:

- **A. Line length is not adjustable** where the user wants it. In "Edit Offset Set O1" every Start ± / End ± cell shows "joined" and is disabled, because with Miter on a closed loop every corner is joined. The user wants, for example, the inner line P32 → P39 (edge L24) to be shorter or longer than the miter result, i.e. **free ends in a set that is otherwise joined**. Today the only way is the set-wide Corners = None, which frees all corners and is not discoverable. → **Part A: per-corner Joined / Free.**
- **B. No basic Select tool.** The user wants an arrow tool (AutoCAD-like): click an object and edit it — scale an image, delete, drag ends. → **Part B: Select tool with grips**, which also gives the **on-canvas way to change a line length** (drag the end grip of an Offset Edges line).

Read first: `CLAUDE.md`, `docs/prompts/prompt-17-design.md`, `docs/drawing-tools.md` ("Offset Edges (round 17)"), `docs/underlay.md`, `docs/logic-api.md`, skills `sa-spec-change`, `sa-civil3d-parity`, `sa-add-command`. Code: `js/offsetedges.js` (dialog ~line 165–200, Properties ~236), `js/spec.js` (offset set code ~1625–1950: `g.made` keys `L2>L3` = corner, `L2.s` / `L2.e` = extended ends; `buildOffsetSet` already keeps an `off` set of corners that fall back to None), `js/logicops.js` (~430–450 `updateOffsetSet`), `js/select.js` (pure window / crossing picking), `js/draw.js` (click / move handlers, tools), `js/main.js` (Esc ~line 82–91, single keys ~107), `js/underlay.js` + `js/underlaypal.js` (placement, Move / Scale / Rotate), `js/ops.js` (Move / Copy / Rotate code to reuse for dragging), `js/commands.js`.

Rules from earlier rounds apply: Logic API first, no fake API in the shim, Side Left handled, C# must compile, no commit / push without permission, CRLF, localhost only, tests never touch the user's project files, new UI text English through `t()` in **both** tables, docs / comments English.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | Offset Edges: each **corner** of a set can be **Joined** (Miter) or **Free** independently of the set-wide default; a free corner gives both adjacent line ends their own Start ± / End ± |
| 2 | Freeing a corner of a **closed** loop opens the loop at that corner (the lines stop being a closed ring there). Freeing all corners = the same result as set-wide None |
| 3 | Round scope for the Select tool: **image underlay + Delete + drag points / link ends**, plus the end grips of Offset Edges lines (they edit Start ± / End ±). Grips for dimension / note objects come with round 18 (Annotate) |
| 4 | **Select is the default tool**: Esc ends any tool and returns to Select (AutoCAD-like). A ribbon button "Select" (arrow icon) is also provided |
| 6 | "On the line between 2 points" gets a **Mode: Ratio t / Distance dl**; "Along a line (distance)" stays untouched (Part C) |
| 5 | Dragging a derived point (offset, intersection, along-line, …) is **not** done silently: warn and skip, or edit the meaning when that is obvious (the Offset Edges end grip), as in the rules for Move / Rotate |

### Current state (checked in code, after round 17)

| Item | What |
|---|---|
| Edit Offset Set dialog | `js/offsetedges.js`: set-wide Distance, Corners (Miter / None), Side, codes, Aux; table per edge: Distance, Start ±, End ± (`disabled` when the end is a Miter corner), Length readout |
| Set data | `spec.offsetSets[]`: `join` miter / none, `chains[].edges[]` with `distance?`, `extStart?`, `extEnd?`; `made` stable ids; corners keyed `A>B` |
| Fallback corners | `buildOffsetSet` (spec.js ~1804–1830) already treats a corner as "off" (not joined) when parallel or sharper than 10 × distance, with a warning — the same mechanism a user-chosen Free corner can use |
| Selection | `js/select.js` window / crossing picking; click selects points, links, shapes, Offset-set objects; no on-canvas grips exist today (grep `grip` finds nothing) |
| Move of objects | M / C / R commands (`js/ops.js`) with base point; points that depend on others warn and skip |
| Underlay | per-project placement in `underlays` (world coordinates, calibration by points, Move / Scale / Rotate commands in the Underlays palette, Lock) |
| Esc | `main.js` ~82–91 ends a command, then the draw tool; nothing "falls back" to a named Select tool |

## Part A — Free corners

### A1. Spec and Logic API
- Add `g.free: ["L22>L21", …]` (corner keys exactly as in `made`; empty / absent = none) to `offsetSets`. Meaning: these corners are **not joined** even if `join` is `"miter"`. With `join: "none"` the list is ignored (all corners free). Old files without it behave as before.
- `updateOffsetSet` accepts `free` (array of keys; unknown keys → error). Add `setOffsetCorner(setId, key, "joined" | "free")` as a thin op over it if that reads better in `sa_catalog`.
- `buildOffsetSet` / `osetPlan`: a corner in `g.free` is added to the existing `off` set **without a warning** (the user asked for it). For a closed chain the chain is opened at the first free corner for the purposes of ends (the freed corner's two line ends get ids `L2.e` / `L3.s` as for any free end, and the Start ± / End ± values apply there).
- Keys of derived objects stay stable when a corner is toggled where possible; if a toggle must create / remove points, that is done by the rebuild like any other change (one undo step).
- Fallback corners (parallel / sharp) still fall back automatically with the warning; if the user also lists them in `free`, no warning.

### A2. UI
- In the Edit Offset Set dialog the disabled "joined" cell becomes a **clear control**: a small toggle (button / chip) "joined ⇄ free" in the Start ± / End ± cells of corner ends; clicking it toggles that corner (both neighbouring ends change together, since they are the same corner). When the corner is Free the cell turns into the normal input (empty = 0). The row readout `Length` updates live (ghost preview as today).
- A short caption under the table: "Joined corners follow the miter. Click joined to free the corner and set Start ± / End ±." (English through `t()`, plus TH).
- Set-wide **Corners = None** stays; switching it from None back to Miter keeps the per-corner list.
- Properties of a derived link / point shows the same corner state read-only with a link to the dialog.
- Ghost / Messages: no warning for user-chosen free corners.

### A3. Tests
- JS: closed rectangle, Miter, `free: ["L21>L20"]` (one corner) → chain opens at that corner, the two adjacent ends accept ±, others still joined; all corners free = same geometry as `join: "none"`; `free` + extension values: pile case with the two long sides shortened by `Cover` at both ends; toggle back to joined restores the original geometry; undo / redo; old file without `free`; unknown key rejected; fallback corner listed in `free` → no warning.
- JS vs generated C# through the shim (Right and Left) for the same cases; the existing 17 suites stay green.

## Part B — Select tool with grips

### B1. Behaviour
- **Select tool** = the default state when no draw tool / command is active. Click picks (existing picking), window / crossing as today (`select.js`), Shift adds / removes. Cursor is an arrow. Ribbon button **Select** (arrow icon) in the first group; **no key unless M0 finds a free one** (propose V; check collisions with `main.js` ~107 and `commands.js`).
- **Esc order:** cancels the current command → ends the draw tool and returns to Select → clears the selection. (Keep the existing Offset Edges Esc stage behaviour.)
- **Delete** key deletes the selection through the existing delete ops (derived objects follow the round 17 rules: deleting a line of a set detaches; deleting a source edge rebuilds). Confirm with the same rule as today (no new dialog).
- **Grips** (small squares, drawn in the overlay layer, screen-size constant, snapped like the draw tools, Ortho / snap work while dragging): shown for the **selection** only, one undo step per drag.

| Object | Grips | Drag result |
|---|---|---|
| Image underlay | 4 corners + centre | corner = **scale** about the opposite corner, aspect locked (Shift = free if the underlay mode allows); centre = move; Delete removes the underlay. Locked underlays show no grips and say why. If the underlay was calibrated by points, a scale / move grip makes the calibration "manual" (note in the palette), no silent loss |
| Point (free: plain coordinates, dist + angle, slope + length, …) | the point | moves it through the same op Move uses (meaning kept, not raw coordinates); dependants follow |
| Point (derived: offset, intersection, extend to ground, tangent, along-line, …) | the point, greyed | no drag; hint "edit its parameters in Properties" (or the set dialog for Offset Edges objects) |
| Link (straight) | two end grips + mid grip | end grip = drag that point (rules as for a point; shared points move both links); mid grip = move the link (both points) when both are free, else hint |
| **Offset Edges line** (derived link of a set) | end grips at **free ends** only | drag **along the line direction** only; the value is written to that edge's **Start ±** / **End ±** (typed value or the dragged distance rounded to the grid snap; shown live as a tooltip `+0.100`); a joined corner shows no grip (hint "free the corner in Edit Offset Set…"); a second grip type is not needed |
| Offset set (whole) | none | double-click (or the context menu) opens Edit Offset Set |

- Dragging uses a **live preview** (ghost) and commits on release; Esc during a drag cancels. A drag shorter than 3 px is a click.
- Selecting a derived link still highlights its source edges (round 17).

### B2. Tests
- JS (pure functions in a new `js/grips.js`, node tests): grip list per selection (underlay locked / unlocked, free vs derived point, straight link, set line with free / joined ends); scale about the opposite corner with aspect lock; drag along a line → the ± value (sign convention equals the round 17 along-line type: positive extends); snap rounding; drag cancel; Esc order; Delete of an underlay; a calibrated underlay marked manual after scaling; derived point refuses with the hint; undo / redo for each.
- No change to generated C# in Part B (no new spec data except Part A's `free` and the existing `extStart` / `extEnd` / underlay placement); a test asserts the generated code of a file is identical before / after a grip edit that changes nothing.
- All existing suites keep passing (`test-all.bat`; close the viewer first). Fixtures only.

### B3. Manual checklist `tests-manual/round17b-checklist.md` (the user runs it, ~15 min)
On the line between 2 points: switch Mode to Distance dl, 0.1 from a toward b, and a negative value beyond a; Offset Edges on a rectangle → open Edit Offset Set → click joined on one corner → set End ± −0.10 → the line shortens; set-wide None; Select tool button and Esc returns to Select; click an underlay → corners scale, centre moves, Delete; click a free point → drag; click a derived point → hint; click an Offset Edges line → drag its free end → Start / End ± updates; Undo / Redo; Side = Left; desktop app after `build-desktop.bat`.

No Civil 3D check is needed for Part B; Part A changes derived geometry only through existing point types, so add one line to `tests-civil3d/round17-checklist.md`: "a set with one free corner and a shortened end builds and draws like the web".

## Part C — Mode on "On the line between 2 points": Ratio t / Distance dl (small)

The user wants to choose, for a point on a line between 2 points, between a ratio `t` and a distance `dl`. **"Along a line (distance)" is left exactly as it is** (still in the menu, no rename, no hiding, no removal; the user thinks it overlaps and accepts that for now).

- Properties of "On the line between 2 points" gets **Mode: Ratio t | Distance dl** (default Ratio t; old files = Ratio t, unchanged). Distance dl: Point a, Point b, `dl` = distance **from a toward b: positive = toward b (inside the line), negative = beyond a, may exceed the line length**; expressions and parameters allowed, the "+" create-parameter button works; caption under the field "0 = at a, + toward b, − beyond a" (EN + TH through `t()`).
- Storage: a `mode` field on the existing point type (absent = `t`); M0 decides the exact spec shape and documents it. Generated C# for dl reuses the existing `AlongLine` helper or the ratio code with `dl / length` — whichever keeps Civil 3D behaviour identical; no behaviour change for existing files; the generated code of old files stays byte-identical.
- Switching Mode converts the value when a and b are plain numbers (`t = dl / length`, `dl = t * length`); otherwise it keeps the typed text and shows a one-line note that it was not converted.
- Logic API: the point op accepts `mode: "t" | "dl"` (`sa_catalog`, `sa_guide`, `docs/logic-api.md` updated).
- Tests: Mode switch keeps points a / b; dl positive / negative / beyond b; expression `Length - Cover`; conversion both ways; old file unchanged; JS vs C# through the shim (Right and Left); generated-code identity test for an old file.

## Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Inventory: where `off` / fallback corners are decided, dialog code, `updateOffsetSet`; how clicking selects today, how Move / Delete work, what hit-testing and overlay drawing exist for grips, underlay transform storage and calibration, key collisions, Esc flow. Write `docs/prompts/prompt-17b-design.md` (spec shape of `free`, closed-loop opening rule, grip table, Esc order, key). Questions (6) | Read the design doc; answer |
| 1 | Part A: `free` in the spec + Logic API + build, JS and C# tests incl. shim Right / Left | Tests green |
| 2 | Part A UI: joined ⇄ free control, caption, Properties, EN + TH. Part C (Mode ratio t / distance dl, caption, conversion, tests) | Free one corner and shorten the line; the point type has a Mode ratio t / distance dl |
| 3 | Part B: Select tool state, ribbon button, Esc order, Delete, `grips.js` core + tests, grip drawing and drag loop | Select button; Esc; Delete |
| 4 | Grips: underlay, free points, links, Offset Edges line ends, hints for derived objects | Scale an image; drag an Offset Edges end |
| 5 | Docs (`drawing-tools.md`, `logic-api.md`, `screen.md`, `underlay.md`, `i18n.md`, `sa_guide` mention of `free`), checklists, `CLAUDE.md` status, version bump, ask permission to commit (do not commit) | Run the checklist; `build-desktop.bat` |

Restart notes: JS-only changes need Ctrl+F5; C# changes need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## Questions for the user in M0 (proposed default — "as proposed" is fine)

1. `free` list on the set, corner keys as in `made` (`L2>L3`).
2. Closed loop: the first free corner is where the ring opens; all other joined corners stay joined.
3. Select key: **V** if free, otherwise no key.
4. Aspect lock on underlay corner grips by default; Shift releases only when free affine is allowed for that underlay.
5. Free (plain) point drag uses the existing Move op, so dependants and codes follow as in Move.
6. Offset Edges end grip snaps to the grid snap distance and also accepts a typed value (Tab) while dragging, like the draw tools.

## Not in this round

Grips for dimensions / notes (round 18), rotate grip for underlays (the palette command stays), arc grips, shape grips, multi-object scale, grips on follow-ground links, a cursor-position "Properties on click" panel redesign, several parallel lines per edge.

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, spec changes through the Logic API, no fake API in the shim, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

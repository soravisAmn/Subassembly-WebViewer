# Round 17: Offset Edges (parallel lines for chosen edges, edited per edge) — used for rebar

> How to use: tell Claude Code "Read CLAUDE.md and prompt-17.md, then do Milestone 0".
> One milestone at a time unless the user's message says otherwise; report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). After this round the user runs `build-desktop.bat` for the desktop app.

## 0. Context

- Read `CLAUDE.md` first, then `docs/drawing-tools.md` (sections "Intersect / Offset", point types, Auxiliary), `docs/logic-api.md`, `docs/code-generation.md`, `docs/display.md` (Style by code), and the skills `.claude/skills/sa-spec-change`, `sa-civil3d-parity`, `sa-add-command`.
- **Goal:** a new drawing / modify tool **"Offset Edges"**: the user selects some edges (links) of a drawn outline, gives a distance (a parameter such as `Cover`), clicks the side, and gets **parallel lines** along those edges, joined at the corners or not, ends adjustable. Typical use: **reinforcement bars inside a concrete section** drawn as dashed lines (two lines parallel to the long sides of a pile, inset by the concrete cover, ends open), but the tool is **generic**: it is not called "rebar" and it does not assume a code.
- **Reference the user supplied (Civil 3D section view):** a rectangular pile (yellow outline) with **two dashed lines inside**, parallel to the two long sides, inset by the cover, no lines closing the top / bottom, ends almost flush with the outline. Also a dashed line parallel to the slope inside a rock layer. This is the main test case (section 8).
- **The result is real geometry**: points and links in the subassembly with an optional code (they reach Civil 3D; the dash comes from the Civil 3D Code Set Style, which the user sets there; on the web it comes from **Style by code** `linetype`, already available: `style.js` `LINETYPES`, `stylepal.js`).
- **The result stays connected to its source (associative):** change the source edges or the `Cover` parameter and the lines follow. A **Detach** command turns them into ordinary points and links.
- Rules from earlier rounds still apply: spec changes go through the **Logic API first** (`js/logicops.js`, `docs/logic-api.md`), no fake API in the shim and the shim never more lenient than real Civil 3D, Side = Left handled like every other tool, generated C# must compile in Civil 3D, no commit / push without permission, CRLF, localhost only, never touch the user's project files in tests, new UI text English through `t()` in **both** tables (EN and TH), docs / comments English.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | Name: **Offset Edges** (command id `offset.edges`, in the Modify panel next to the existing Offset). The existing **Offset** (`O`, one link) stays as it is |
| 2 | **Associative** (the lines follow the source and the distance parameter) with a **Detach** command |
| 3 | **Select only the edges wanted** (several, any order); the result is **open chains**, no closing lines are added. Selecting a whole **shape** (or a closed loop) offers **Inside / Outside** and closes the chain |
| 4 | **Ends:** by default each offset line is as long as its source edge (shifted perpendicular). Each end can then be adjusted **per edge**: `+δ` extends along the same direction, `−δ` shortens (for example a cover from the end) |
| 5 | **One line per edge** for now (several parallel lines at a spacing = a later step using Array) |
| 6 | **No code by default** (points and links are created without a code; the user sets the code afterwards, or fills the optional code fields in the dialog). Note for the user: **a dash needs a code**, because both Style by code and the Civil 3D Code Set Style work by code |
| 7 | Per-edge adjustments: **distance**, **extend / shorten at the start**, **extend / shorten at the end** |
| 8 | Corners between two selected neighbouring edges: **Miter** (default: the two offset lines are joined at their intersection) or **None** (each edge separate, ends adjustable) |

### Current state (checked in code, after round 16)

| Item | What |
|---|---|
| Offset tool (`O`) | `docs/drawing-tools.md` § Intersect / Offset: set distance (expression / parameter allowed, `+` creates a parameter) → click a straight link → click a side → **2 Offset points + a new link**; the tool stays on; Esc finishes; editing distance / side in Properties of either point edits its mate (stays parallel); generated C#: `Offset(cs, "P3", P1, P2, P1, F * -1.0 * RockThickness)` |
| Point types | Offset (parallel line), Intersection of 2 lines, Distance + angle, Slope + length, On a line between 2 points (ratio `t`), Extend to ground, Tangent, … (`docs/drawing-tools.md` ~line 150); **no "distance along a line beyond its end" type** (the ratio type cannot express a fixed δ when the line length is a parameter) |
| Intersection | point type "Intersection of 2 lines" and the Intersect tool (trim / no trim); parallel lines = no intersection + warning, in both web and C# |
| Links | straight, follow-ground, arc links; Auxiliary flag; optional flag; the Offset tool only takes **straight** links |
| Style | `Style by code`: `linetype` solid / dashed / center / hidden per link code (`docs/display.md`); the user reported that dashed "cannot be set" in Style — **M0 verifies** the Linetype control in the Style palette really works on a coded link and fixes a bug if there is one |
| Spec / Logic API | spec stored in the `.cs` (`sa-spec`); edits through `js/logicops.js`; MCP `sa_apply` uses the same ops; `sa_catalog` lists the functions; the AI guide `sa_guide` describes them |
| Other | Side = Left mirrors the frame; Array exists (`docs/array-loop.md`) for repeats; the generated code has helper functions (`Offset`, `Intersect`, …) in the template (`SubassemblyTemplate.cs`) |

Files to read by topic: `js/draw.js` (the Offset tool), `js/ops.js`, `js/logicops.js`, `js/spec.js` (point / link model, evaluation), `SA.Engine/Drawing/CodeGenerator.cs` + `SubassemblyTemplate.cs` (helpers), `SA.Engine/Drawing/DrawingSpec.cs`, `js/ui.js` (Properties), `js/stylepal.js` + `js/style.js`, `js/commands.js` (Modify panel), `js/select.js`, `SA.Tests/js/offset.test.js`, `docs/logic-api.md`, the MCP tool list (`SA.Server/Mcp`).

## 1. Behaviour of the tool

1. **Start:** the **Offset Edges** button (Modify panel) or select edges first and press the button. Banner: "Offset Edges: select edges, then press Enter".
2. **Select edges:** click links (Shift / Ctrl adds, box select works like elsewhere); a click on a **shape** selects all its edges. Only straight links are accepted; arcs, follow-ground links and auxiliary-only links are skipped with a one-line reason shown at the end.
3. **Chains:** the selected links are grouped into chains by shared end points (a chain = links joined end to end). Several separate chains in one run are allowed; a branching selection (3 links at one point) is refused with a reason.
4. **Distance:** typed (`Tab` / digits) like the Offset tool: a number, an expression, or a parameter name (`Cover`); `+` creates a parameter. Default = last used.
5. **Side:** the mouse shows the ghost on one side; click to confirm. The side is **relative to the first chain's direction** (left or right of its travel direction); all chains in the run use the same left / right rule relative to **their own** direction, so a rectangle selected as a whole goes **Inside** with one click (a shape selection shows "Inside / Outside" as the two choices).
6. **Options row** (banner or small dialog before the click; keys shown): Corners **Miter / None**; optional **Link code**, **Point code** (empty by default); **Auxiliary** (X), like other tools.
7. **Create:** Enter or the side click creates the set (one undo step "Offset Edges"). The tool stays active for the next set; Esc leaves.

## 2. What is created and how it stays connected

- A **set record** in the spec (name it with the Logic API; suggested: `offsetSets: [{ id, sources: [link ids in chain order, with direction], side: "left"|"right", join: "miter"|"none", distance: "<expr>", edges: [{ distance?: "<expr>", extStart?: "<expr>", extEnd?: "<expr>" }], closed: bool, linkCode?, pointCode? }]`). The set stores the **meaning**; the lines are derived.
- **Derived objects** are ordinary points and links (so generated C#, Civil 3D, Move / Copy, Properties, Style, snapping all work as for any drawn object), with **stable ids** while the set exists: for each edge two **Offset** points (existing type) and, with **Miter**, one **Intersection** point at each interior corner (existing type); the links run between them; chain ends use the end offset point (shifted by the end extension when one is set).
- **Extension / shortening at a free end** needs one new point type: **"Along a line (distance)"** — the point at signed distance `d` from point `from`, measured along the direction of line `from → to` (positive = beyond `from` away from `to`, or define it clearly; M0 fixes the sign convention and writes it in `docs/drawing-tools.md`). It is a normal point type in the Logic API, the evaluator, the generator and the shim, with tests (rule: `sa-spec-change`, `sa-civil3d-parity`). The set uses it only where an extension is non-zero.
- **Corner rules:**
  - **Miter:** neighbouring offset lines meet at their intersection. Interior corners have no extension. Parallel / collinear neighbours → no intersection: fall back to **None** for that corner with a warning in Messages (never a crash, same as Intersect).
  - **Very sharp corners:** if the miter point is farther than 10 × distance from the corner, fall back to **None** for that corner and warn.
  - **None:** every edge keeps its own two offset points; extensions apply at both ends of every edge.
  - **Closed outline:** with Miter every corner is joined and the loop closes (no free ends, no extensions).
- **Edge cases:** zero-length source edge → skipped + warning; an inset larger than the shape (the offset line crosses to the other side) → drawn as computed, with a warning "offset passes the opposite edge"; a negative extension longer than the edge (the line would flip) → that end is clamped at zero length and warned; source edges **moved or deleted** → the set follows moves; deleting a source link removes that edge's derived objects and keeps the rest (Messages note); a distance that evaluates to 0 → warning, no line.
- **Follows the model:** changing `Cover` (or any parameter used) or moving source points re-evaluates the lines like every other dependent point.
- **Detach:** removes the set record and keeps the points and links as they are (ordinary Offset / Intersection points and links). Delete set: removes the derived objects too. Both undoable.
- **Side = Left:** mirrored exactly as the existing Offset points do (the frame rule is already in the point type).

## 3. Editing a set (per edge)

- **Right-click any derived link or point → "Edit Offset Set…"** (also in Properties of a derived link: a button, and double-click if free). A **non-modal table dialog / palette section** (M0 picks) with:
  - Set-wide: **Distance** (expression; default for every edge), **Corners** (Miter / None), **Side** (left / right swap), **Link code**, **Point code** (optional), Auxiliary.
  - One row per edge: edge name (source link), **Distance** (empty = use the set's), **Start ±** and **End ±** (extend positive / shorten negative; expressions allowed; enabled only for free ends or for corners set to None), and a readout of the resulting length.
  - Buttons: Apply (one undo step), Detach, Delete set. Live preview while typing (ghost).
- Properties of a derived **point** shows "Part of Offset Set O1" and its fields as read-only with a link to the dialog (editing the generated points by hand would break the set; the existing mate-edit behaviour of single Offset points stays for single Offset points).
- Selecting a derived link highlights the set's source edges (a lighter style) so the user sees what it follows.
- Set name: `O1`, `O2`, … shown in the tree (grouped under their source or flat; M0 decides what fits the tree best) and in Messages.

## 4. Code generation and Civil 3D

- The derived points and links generate exactly like any other points and links (`Offset(...)`, `Intersect(...)`, the new along-line helper; links with or without codes). The **set record is spec data only**: it is stored in `sa-spec`, does not change the generated geometry beyond the derived objects, and an older build of the app that does not know it must still open the file (unknown keys are kept; the derived objects are present as ordinary points / links in the spec).
- New helper for the along-line point in `SubassemblyTemplate.cs` (and the matching evaluator code + shim behaviour), same style as `Offset` / `Intersect`; no behaviour change of existing helpers.
- **Links with no code:** the generated code must compile and run when a link has no code; if Civil 3D requires a code, M0 finds out from `docs/civil3d-testing.md` / the shim and, if uncertain, the Civil 3D checklist asks the user to confirm (Claude Code never opens Civil 3D).
- Compare JS evaluation vs generated C# through the shim (Right and Left) for: the pile case, a closed rectangle inside, an L-shape with Miter, a None set with extensions.

## 5. Display (dashed lines)

- Verify that **Style by code → Linetype = dashed** works on a coded link in the web (Style palette) and that dashes show on the derived links; if the control is missing, hidden or broken, fix it (report as a pre-existing bug in the log) — the user reported it as "not possible" and the code suggests it is.
- Dash pattern scale stays as is (`DASH` in `style.js`); no per-link dash overrides (display is by code, like Civil 3D).
- Auxiliary sets show as grey dashes like other auxiliary objects.

## 6. AI / MCP parity

- The set operations are Logic API ops (create, update, detach, delete); `sa_apply` proposals can create and edit sets; `sa_catalog` and `sa_guide` document them (one short paragraph + an example: "inset the two long sides of a rectangle by Cover"); `sa_describe` / `sa_get_spec` show sets (so the AI can read and change them). Proposal preview draws the set.

## 7. Tests

- **JS (`SA.Tests/js/offsetedges.test.js`, node):**
  - chain building from selected links (open chain, closed loop, two chains, branching refused, arc / follow-ground skipped, direction independence);
  - geometry: **pile rectangle, two long sides selected, Cover 0.05, Inside** → two parallel lines with the right coordinates, same length as the sides; Left frame mirrored; closed rectangle Inside + Miter → inner rectangle; L-shape Miter; **None with +0.1 / −0.05 extensions**; per-edge distance override; distance as parameter and as expression; `Cover` changed → lines follow; source point moved → lines follow;
  - corner cases: parallel neighbours fall back with warning, sharp corner fallback, zero-length edge, inset larger than shape warning, negative extension clamp, distance 0;
  - the new **Along line** point type: sign convention, zero length line, expression distance;
  - Logic API ops: create / update / detach / delete, ids stable across update, undo / redo, an old file without sets, a file with sets opened by code that ignores them (derived objects still valid);
  - Detach leaves valid Offset / Intersection points and links that evaluate to the same geometry;
  - `t()` keys in EN and TH (round-14 lint stays green).
- **C# (`SA.Tests`):** generator output for the cases above compiles through the existing compile test and matches JS through the shim (Right and Left); no-code links; the new helper; spec round trip.
- All existing suites keep passing (`test-all.bat`; close the viewer first). Fixtures only.
- **Manual checklist** `tests-manual/round17-checklist.md` (the user runs it, ~15 min): draw a pile rectangle, Offset Edges on the two long sides with `Cover` 0.05 → two lines; give the lines a code, set Style linetype dashed → dashes; change `Cover` → lines follow; extend one end by 0.1; Edit Offset Set table; Miter vs None on an L-shape; select a whole shape → Inside; Detach; Undo / Redo; Side = Left; ask the AI chat to inset the sides of a rectangle (proposal shows the set).
- **Civil 3D check** `tests-civil3d/round17-checklist.md` (the user runs it; Claude Code never opens Civil 3D): Build a project with the pile + a set with a code, load the DLL, draw the section: two lines inside the pile at the right offset; set the link style linetype in Code Set Style → dashed; a set with **no code** (builds and loads; note what Civil 3D shows); Side Left; a set with an extension.

## 8. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Inventory: the Offset tool's code and its mate-edit logic, the spec model for points / links and where a set record fits, Logic API op list, how Properties / tree show groups, the Modify panel, what Style palette Linetype does today (verify dashed on a coded link), no-code link behaviour in the generator and shim. Write `docs/prompts/prompt-17-design.md` with the spec shape, the along-line sign convention, the corner fallbacks and the edit dialog form. Questions (8) | Read the design doc; answer the questions |
| 1 | Logic API ops + spec model for sets, geometry core (chains, offsets, miter, extensions, fallbacks), the **Along line** point type (evaluator, generator, template helper, shim), JS and C# tests incl. the pile case | Tests green (no UI yet) |
| 2 | The tool: selection, chain building, distance / side / options, ghost preview, creation, banner and key hints, undo, EN + TH text | Draw the pile and create the two lines; they follow `Cover` |
| 3 | Edit Offset Set dialog (set-wide + per edge), Properties of derived objects, source highlight, Detach / Delete, follow on move / delete, tree display | Adjust one edge by +0.1; Detach |
| 4 | AI / MCP parity (`sa_apply`, `sa_catalog`, `sa_guide`, `sa_describe`), dashed-line check / fix, docs (`drawing-tools.md`, `logic-api.md`, `code-generation.md`, `display.md`, `screen.md`, `i18n.md`) | Ask the chat for an inset; dashes show when styled |
| 5 | Ribbon button and shortcut (check collisions; none required), both checklists, `CLAUDE.md` status, version bump, ask permission to commit (do not commit) | Run the two checklists; `build-desktop.bat` then the desktop app |

Restart notes: JS-only changes need Ctrl+F5; C# changes need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 9. Questions for the user in M0 (proposed default — "as proposed" is fine)

1. Name **Offset Edges** (`offset.edges`) in the Modify panel, no default key.
2. The set record is stored in `sa-spec` as `offsetSets` (a Logic API addition), derived objects are ordinary points / links with stable ids.
3. New point type **"Along a line (distance)"** for end extensions (the only new point type).
4. Corner default **Miter**, with the 10 × distance fallback to None.
5. Set-wide + per-edge dialog as in section 3 (non-modal), plus Properties read-only with a link to the dialog.
6. Side is **left / right relative to each chain's direction**; whole shape = Inside / Outside.
7. Only **straight** links accepted this round (arcs and follow-ground links are skipped with a reason).
8. Tree: derived objects listed flat in drawing order with a small set tag (`O1`) — or grouped under a set node if the tree makes that easy.

## 10. Not in this round

Several parallel lines per edge with a spacing (use Array later), offsetting arcs and follow-ground links, rebar-specific features (hooks, laps, bar counts, quantities, bar marks), automatic cover from a material, dimension / annotation of the new lines (the Annotate rework follows), per-link dash overrides, changes to Build or the `.atc`.

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, spec changes through the Logic API, no fake API in the shim, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

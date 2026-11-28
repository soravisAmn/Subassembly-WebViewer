# Round 17b manual checklist: free corners, Mode dl, Select tool with grips (about 15 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: the feel of the grips, the dialog chips, a real picture. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat). Design: `docs/prompts/prompt-17b-design.md`, docs `docs/drawing-tools.md` "Offset Edges (round 17)" (free corners) and "Select tool and grips (round 17b)".

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` (C# changed this round: `between` Mode dl; restart it, Ctrl+F5 is not enough). Desktop app: `build-desktop.bat`, then `run-drawer.bat`.
3. Make a new project in `D:\test_cad\round17b-test\` and **save it** (Attach needs a saved project).

## 1. On the line between 2 points: Mode

1. New subassembly, Edit. Draw a link from P1 to a point 3 m down. Add a point "On the line between 2 points" (a = top, b = bottom, t 0.25).
2. Properties › **Mode** = Distance dl: the field shows `0.75` (converted) with the caption "0 = at a, + toward b, − beyond a"; the point does not move.
3. dl = `0.1`: 0.1 below a. dl = `-0.2`: 0.2 above a (beyond a). dl = `4`: past b.
4. dl = `Length - Cover` (make the parameters with "+" or in Parameters): follows them. Mode back to Ratio t: the text is kept and a note says it was not converted.
5. Undo / Redo step through each change.

## 2. Free corners in Offset Edges

1. Pile `W` 0.6, `H` 3, `Cover` 0.1 with Polygon. Offset Edges, click inside the pile (all 4 edges), Inside, Miter.
2. Right-click a line → Edit Offset Set…: every Start ± / End ± cell shows a chip `joined ⇄` and the caption under the table.
3. Click `joined ⇄` on one end: it and the matching end of the neighbour row both turn `free`, their inputs open, the ghost shows the ring open at that corner.
4. End ± `-0.10` on that row → the Length column drops by 0.10 → Apply. The line is shorter. Undo / Redo.
5. Corners = None: chips disappear (every end free). Back to Miter: the one free corner is still free.
6. Select that line: Properties says Start ± joined (miter) / End ± free (or the other way round).

## 3. Select tool

1. Draw › Link, then press `V` (or the **Select** arrow, first in Draw and in Home): the Link tool ends, the selection stays, the Select button is lit.
2. Point tool → `Esc` → back to Select (selection kept); `Esc` again clears the selection.
3. Select a point you drew → `Delete` → gone; Ctrl+Z brings it back.

## 4. Grips

1. Click a link whose ends you drew with offsets (delta): two end grips + a middle grip. Drag an end: the ghost follows the snaps (OSNAP / Grid snap / Ortho); release = moved; Properties shows dx like `W + 0.1` (meaning kept); points that depend on it follow. Ctrl+Z.
2. Drag the middle grip: both ends move. On a link from P1 (origin) the middle grip is grey; click it → the banner says why.
3. Click a derived point (e.g. a corner of the Offset Set): grey grip; click it → "made by Offset Set O1: change it in Edit Offset Set…".
4. `Esc` while dragging a grip: nothing changes.
5. Select the Offset Edges line with the free end (section 2): a green grip at the free end only (the joined end has none). Drag it along the line: the tooltip shows `End ± +0.150`; release → the line is longer; with Grid snap (F9) the value steps by the grid. While dragging press `Tab`, type `-Cover`, Enter → the value is `-Cover`.
6. Double-click a line of the set → Edit Offset Set opens.

## 5. Picture (underlay)

1. Reference › Attach… a picture (any PNG / JPG).
2. Select tool, click on the picture where no drawn object is: dashed outline, 4 corner grips + a centre grip (also outside Edit).
3. Drag a corner: the picture scales about the opposite corner, aspect kept. Drag the centre: it moves. Each is one Undo step.
4. Calibrate it (2 points), then drag a corner: the palette says the calibration needs checking (moved after Calibrate), the points are kept.
5. Lock it, click it: outline only + "locked" hint, no grips. Unlock.
6. Click it, press `Delete`: removed; Ctrl+Z restores it.

## 6. Side Left and desktop app

1. Scenario with Side = Left: the free corner and the shortened line mirror; dragging a grip still moves the right point.
2. Desktop app (after `build-desktop.bat`): `V`, grips, the dialog chips and Delete of a picture work the same.

## Results

| # | Check | Result | Notes |
|---|---|---|---|
| 1 | Mode dl, conversion, note | | |
| 2 | Corner chips, free one corner, shorten | | |
| 3 | Select button / V / Esc / Delete | | |
| 4 | Point / link / middle / Offset Edges end grips, typed value | | |
| 5 | Picture grips, stale note, lock, Delete | | |
| 6 | Side Left, desktop app | | |

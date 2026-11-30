# Round 18b manual checklist: Angle, Radius, Level (about 10 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: the feel of the three tools and their grips, the look of the arcs, triangles and text. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat). Design: `docs/prompts/prompt-18-design.md` sections 6 and 10; docs `docs/display.md` "Angle, Radius, Level (round 18b)". No Civil 3D check: annotations never reach the `.cs` code.

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` again (the AI guide `sa_guide.md` and the version changed: they are built into the server). Desktop app: `build-desktop.bat`, then `run-drawer.bat`.
3. Copy a project you know (for example SR03) to `D:\test_cad\round18b-test\` and open the copy. If it has no arc link, add one in Edit (Draw › Arc) to try Radius.

## 1. The Annotate tab

1. Annotate › Annotation shows three small buttons next to Slope label: **Angle**, **Radius**, **Level**, with icons; the tooltips say how each works. Settings › Language = Thai shows the Thai tooltips and banners.
2. Old dimensions, slope labels, texts and leaders of the copy look exactly as before.

## 2. Angle

1. Angle → click point 1 → the vertex → point 2. After the vertex the preview shows the two arms and the arc following the mouse; the third click places it and selects it.
2. The text (e.g. `90.0°`) sits outside the arc on its bisector; the arc has the Format arrow at both ends (try Format › Arrow = Tick / Dot).
3. Clicking a point of another subassembly for the vertex / point 2 is refused with a message; the same point twice is refused.
4. Select state: drag the arc grip (on the bisector): the arc gets bigger / smaller, the tip says `Arc radius … px`; a click on a grey point marker says the angle is bound to that point.
5. Properties: change Point 1 / Vertex / Point 2, Arc radius, Decimals (empty = default 1), Text size. Each change is one Ctrl+Z.

## 3. Radius

1. Radius → click an arc link: `R 1.25` (the arc's radius) with a line from the centre and the arrow on the arc. A straight link is refused ("Click an arc link").
2. Change the radius parameter of the arc (Properties of the item or a scenario): the text follows.
3. Select state: drag the text grip along the arc; it stays on the arc and stops at both ends.
4. Properties: Prefix (empty = no `R `, type `R ` again = default), Decimals (empty = Format › Decimals), Text size, Text position.
5. A large arc whose centre is far off the screen draws a short line only (no long line across the drawing).

## 4. Level

1. Level → click a point: a small triangle on the point and `EL -1.25` (the point's Y) next to it.
2. Drag the text (or its grip in the Select state): it moves, a thin line joins it to the triangle; one Ctrl+Z each.
3. Properties: Point, Prefix (empty = no `EL `), Decimals, dx, dy, Text size.
4. Change a parameter that moves the point up / down: the level text follows.

## 5. Side, cascades, Undo

1. Side = Left: all three mirror with the drawing; texts stay upright and readable; Level and Radius values do not change sign.
2. Delete a point used by an angle / a level, or the arc used by a radius: the annotation goes with it (warning); Ctrl+Z brings both back.
3. Show › Annotations off hides all three; Civil 3D view hides them.
4. Save (.cs), close, reopen the copy: the three annotations are still there; Build / Code panel shows no change in the generated C# (only the `sa-spec` line).

## 6. AI (optional)

1. In the Chat palette ask the AI to "add a level label at P3": it proposes `addLevel`; accept, the label appears.

## Problems found

| # | Step | What happened | Expected |
|---|---|---|---|
| | | | |

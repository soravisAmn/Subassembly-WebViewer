# Round 17 manual checklist: Offset Edges (about 15 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: the feel of the tool, the dialog, the look of dashed lines, the AI chat. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat). Design: `docs/prompts/prompt-17-design.md`, docs `docs/drawing-tools.md` "Offset Edges (round 17)".

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` (C# changed this round: the new `AlongLine` helper; restart it, Ctrl+F5 is not enough). Desktop app: `build-desktop.bat`, then `run-drawer.bat`.
3. Make a new project in `D:\test_cad\round17-test\` (or open a copy of one).

## 1. Pile, two long sides

1. New subassembly, Edit. Parameters: `W` 0.6, `H` 3, `Cover` 0.05. Draw a pile rectangle with **Polygon** (P1 → W to the right → H down → back), so it has a shape.
2. Draw › Construct › **Offset Edges** (next to Offset). Click the two long sides (they glow). `Tab`, type `Cover`, Enter.
3. `Enter`: the banner asks for the side and says *Inside / Outside*. Move the mouse inside the pile: the ghost shows two lines inside. Click.
4. Expected: two lines 0.05 inside the long sides, as long as the sides, open at top and bottom. Tree: their points / links show `O1 ·`.
5. Parameters: `Cover` = 0.1 → both lines move to 0.1. `W` = 1.0 → the right line follows.

## 2. Code and dashes

1. Right-click one of the lines → **Edit Offset Set…** → Link code `Rebar` → Apply.
2. Style palette → row `Rebar` → Link Linetype `dashed`: both lines are dashed.
3. The Style palette note counts drawn links without a code (the pile edges): it says they need a code to be styled.

## 3. Edit Offset Set

1. Edit Offset Set… → row of one edge → End ± `0.1` → the Length column shows +0.1 → Apply. Only that line is longer, at the bottom end.
2. Same row: Start ± `-0.05` → Apply: shortened at the top. Undo / Redo step through each Apply.
3. Distance of one row = `0.15`: only that line moves.
4. Select a line: Properties shows "Part of Offset Set O1" and the source edges are highlighted lightly. Select one of its points: the definition is read-only.

## 4. Miter vs None, whole shape

1. Draw an L (two links meeting at an angle). Offset Edges → click both → Enter → side → click: Miter = the two lines meet at one corner.
2. Edit Offset Set… → Corners None → Apply: two separate lines; Start / End ± are now enabled at the corner too.
3. Offset Edges → click **inside** the pile (all four edges glow) → Enter → Inside → click: an inner rectangle closed at every corner.
4. While the tool runs: `M` switches Miter / None in the banner, `K` opens the codes box, `Esc` goes back from the side step to the edges.

## 5. Delete, Detach, Side Left

1. Delete one source edge of the inner rectangle's set: the banner says the set was rebuilt; the other lines stay.
2. Delete one line of the pile set (not an edge): the banner says the set ended; the other line stays as an ordinary link.
3. Another set: Edit Offset Set… → **Detach**: the lines stay, the `O` tag goes; their points are now editable Offset / Intersection points.
4. Side = Left (Parameters): every set mirrors with the drawing.

## 6. AI chat

1. AI › Chat: *"inset the two long sides of the pile by Cover with link code Rebar"*. The proposal draws two lines inside; Accept. `sa_describe` style answer lists `offsetSets`.

## Results

| Step | OK / problem | Note |
|---|---|---|
| 1 Pile lines | | |
| 1.5 Follow Cover / W | | |
| 2 Dashed | | |
| 3 Edit dialog | | |
| 4 Miter / None / whole shape | | |
| 5 Delete / Detach / Left | | |
| 6 AI chat | | |

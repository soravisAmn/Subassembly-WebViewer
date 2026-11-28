# Round 18 manual checklist: Annotate rework (about 20 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: the feel of the tools and grips, the look of the text and arrows. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat). Design: `docs/prompts/prompt-18-design.md`; docs `docs/display.md` (Annotate tab, "Select state: editing annotations (round 18)"). No Civil 3D check: annotations never reach the `.cs` code.

Angle, Radius and Level annotations were moved to round 18b; they are not in this list.

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` again (the AI guide `sa_guide.md` changed: it is built into the server). Desktop app: `build-desktop.bat`, then `run-drawer.bat`.
3. Copy a project you know (for example SR03) to `D:\test_cad\round18-test\` and open the copy.

## 1. The Annotate tab

1. Annotate shows three panels: **Annotation** (Select, Dimension, Text, Leader, Slope label), **Format** (Text size, Decimals, Arrow, Slope), **Show** (Annotations, Delete all annotations, Style palette, Style from current colours, Open style file…).
2. The old Horizontal / Vertical / Aligned / Note buttons are gone. Old dimensions, slope labels and notes of the copy look **exactly as before** (arrows, numbers, positions).
3. Tooltips of each button say how the tool works; Settings › Language = Thai shows the Thai tooltips and banners.

## 2. Dimension

1. Dimension → click point 1 → point 2 → move the mouse: the preview follows the two points (aligned); the banner says "(aligned)".
2. Hold **Shift**: the preview becomes horizontal when you move up / down, vertical when you move sideways; the banner shows the kind. Click with Shift held: Properties › Direction says horizontal / vertical.
3. Tab while placing → type `-1.5` → Enter: the line is 1.5 m on the other side.
4. Points on two different subassemblies: the dimension goes to the project file (banner says Save project).

## 3. Slope label

1. Slope label → click a straight link: it shows `1:n` (the Format default).
2. Properties › Format: try `n : 1`, `Grade %`, `Degrees °`, Automatic; Decimals 3; empty Decimals = back to the default.
3. Format › Slope = Degrees, then add a new label: it shows degrees; the old label keeps its own format.

## 4. Text and Leader

1. Text → click an empty place → type two lines (Shift+Enter between them) with `{W}` in one → Enter. The text stays when you change `W` (it is floating).
2. Text → click a point → type → Enter: the text sits next to the point and follows it when a parameter moves the point.
3. Leader → click a point (tip) → click where the text goes → type → Enter. Change a parameter: the tip follows the point.
4. Leader → click an empty place (free tip) → text → type: the tip stays where it is when parameters change.
5. Side = Left (Properties › Side): every text and leader is mirrored in place; the letters are never mirrored.

## 5. Select state: grips and editing

1. Select (or `V`), click a dimension: grey squares at its two points (click one: the banner explains), two squares at the ends of the dimension line, one on the text. Drag a line-end square: the line moves (Grid snap on = steps). Drag the text square: the number slides along the line.
2. Slope label: drag its square along the link.
3. Text: drag the move square (follows the mouse, Grid snap), drag the size square up / down (size changes in whole px, 6-48).
4. Leader: drag the tip square onto a point (tooltip "Tip on P… (follows it)"), then to an empty place (free tip).
5. Esc during any drag cancels it. Every drag = one Ctrl+Z / Ctrl+Y step.
6. Double-click a Text or Leader: the edit box opens with the text; change it, Enter. Double-click a dimension: Properties.
7. Properties of a dimension: Prefix `B = `, Suffix ` m`, Decimals 1, Text size 16, Arrow Dot, Text position 0.2. Empty a field: back to the Format default.
8. Properties of a floating Text: Attached to point = a point (it becomes attached); of an attached one: **Make floating** (it stays where it is).
9. Hover over an annotation: it lights up. Delete with an annotation selected removes it; Ctrl+Z brings it back.

## 6. Format and Show

1. Format › Text size 14, Decimals 3, Arrow Tick: every annotation without its own value changes at once; the Style palette shows `*` (Save style keeps it). Arrow back to Arrow.
2. Show › Annotations off: all hidden, no grips; on again.
3. Delete all annotations: asks with the count, removes them all; one Ctrl+Z brings them all back.
4. Edit another subassembly: annotations of the others cannot be picked; Esc out.

## 7. Old project and desktop

1. Close without saving, reopen the copy: everything as at the start of section 1.
2. Desktop app (after `build-desktop.bat`): repeat 2.1, 4.1 and 5.1 quickly.

## Problems found

| # | Section | What happened | Expected |
|---|---|---|---|
| | | | |

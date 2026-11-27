# Round 14 manual checklist: UI language (about 20 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: the look, cut-off text, wording. Work on a **copy** of a project (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat).

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` (C# changed this round: a restart is needed, Ctrl+F5 is not enough).
3. Copy a project (e.g. `SR03`) to `D:\test_cad\round14-test\` and open the copy.

## 1. Thai (compare with the look before round 14)

1. File › Settings… › Language = **ไทย** › Save. The page reloads in Thai.
2. Walk every ribbon tab (Home, View, Annotate, Output, AI; in Edit: Draw, Modify, Logic) and hover a few buttons: labels and tooltips read as before; a disabled button says why (ใช้ไม่ได้ตอนนี้: …).
3. File menu, Quick Access, the `?` table (F1): same text as before.
4. Right-click menus: a subassembly in the tree, a point / link in Edit, a branch in the Logic palette.
5. Dialogs: Settings, New project, Open project (web file dialog), Pack project, Import .cs, Build (check + report), Setup check (desktop), Connect Claude, Daylight Cut/Fill, Array, Extend to Surface, Clipped Surface Link, Variable, + Condition / + Switch.
6. Draw a few objects (Point, Link, Shape, Arc, Fillet, Offset, Intersect): command-line prompts and status texts read as before.
7. The chat palette (desktop): Thai labels; Claude answers in the language you write in.

## 2. English

1. Settings › Language = **English** › Save (reload).
2. Walk the same list as section 1 and look for: **any Thai left**, text cut off (English is longer: ribbon labels, buttons, table columns, the status bar), wrong or unclear wording.
3. A drawing / parameter / branch you made in Thai keeps its Thai labels (they are your data); a new branch made now is called "Yes / No / Else".
4. `?lang=th` in the address bar shows Thai for that load only; a normal reload goes back to the saved language.

## 3. Both languages

1. Keyboard shortcuts and typed commands (`P`, `L`, `S`, `M`, `C`, `R`, `Ctrl+Z`, `F3`, `F8`, `F9`, numbers / Tab in the typing box) work the same.
2. Reload (F5) keeps the language; unsaved work asks as before when the language change reloads the page.
3. Open an old project (saved before round 14): it looks the same, no "edited by hand" warning; after Save (.cs) the begin line of its `.cs` is English and your own code outside the SA-DRAWING block is unchanged (compare with `fc /n`).

## 4. Desktop app

1. Run `..\Subassembly-Drawer\build-desktop.bat`, then `run-drawer.bat`.
2. Settings › Language works there too (the setting is per PC: a second window opens in the same language).

## Results

| Section | OK? | Notes |
|---|---|---|
| 1 Thai | | |
| 2 English | | |
| 3 Both | | |
| 4 Desktop | | |

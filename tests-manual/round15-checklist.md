# Round 15 manual checklist: Browser palette (about 15 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: real mouse drags, the look, wording, a real network share and the desktop app. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself, never your real library while testing). Note problems in the table at the end (or tell Claude Code in chat). Design and decisions: `docs/browser.md`, `docs/prompts/prompt-15-design.md`.

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` (C# changed this round: a restart is needed, Ctrl+F5 is not enough).
3. Make a test library: `D:\test_cad\round15-test\SA-Library\Fence\` with two `.cs` files (copies of `SA.Tests\fixtures\base_rock-pitching-web.cs` and `body_rock-pitching-web.cs`, renamed e.g. `Fence.cs`, `Post.cs`) and one `.png` with the same name as one of them (any small picture).
4. Copy a project (e.g. `SR03`) to `D:\test_cad\round15-test\SR03\` and open the copy.

## 1. Folders

1. Ribbon **Browser** tab: Open Browser shows the palette (tab beside Workspace after View › Palettes › Reset layout).
2. **Add folder…** → `D:\test_cad\round15-test\SA-Library`. It appears with ▣, opened, `.cs` counts on the right.
3. If you have a team share: Add folder… → `\\server\…` (or any UNC path). Unplug / disconnect it later: the row says "not reachable" within about 5 s and the palette still works.
4. Right-click the library root: Rename… (the name changes), Copy path, Refresh. Remove from Browser asks first and the folder stays on disk; add it again.
5. File › Settings… › **Browser folders** lists the same folders; rename / remove / add there and see the palette follow.
6. Close the app and open it again: the folders are still there; the open folders and the selection come back in the same tab after F5.

## 2. Browse and search

1. Click folders: the path line shows `SA-Library\Fence` (tooltip = full path); tiles show the picture or a dashed "No image"; no jumping while pictures load.
2. Keyboard in the tree: arrows, Home / End, Enter, Left / Right.
3. Search `fen`: a flat list with the folder of each hit; Esc clears it.
4. The project root ◆ shows the project's own folders (`lib\` after section 3).

## 3. Use an object (real mouse)

1. **Drag** `Fence.cs` onto the assembly row in the Workspace tree: `lib\Fence.cs` (+ `.png`) appears in the project folder, the subassembly is drawn, a short message says it was copied.
2. Drag the same tile onto the **drawing**: added again, no question (identical file).
3. Double-click a tile, and right-click a tile › Add to <assembly>: same result.
4. Without a saved project (File › New window or a fresh scratch tab): a drop says "Save the project first" and nothing is created.
5. In Edit mode a drop is refused with "Leave Edit first".
6. Save the project, then Build: the build succeeds with the `lib\` file.

## 4. Library round trip

1. Edit `D:\test_cad\round15-test\SA-Library\Fence\Fence.cs` in a text editor (change a comment and a default value), save.
2. Browser tab › **Update from library…**: the diff shows the change (− project's copy, + library, colours), Accept → the drawing follows; `lib\.backup\Fence.<date-time>.cs` holds the old copy.
3. Edit `lib\Fence.cs` in the project, change the library file again, Update: the dialog warns that the project's copy was edited and offers **Replace my changes**; Skip leaves everything as it is.
4. Rename the library root in Settings to another name, Update: "no folder named …" + **Locate…** finds it again.
5. Select a subassembly › **Save to library…**: pick a folder, New folder…, a file name; the file (+ `.png`) appears in the library; saving again asks Replace / Cancel.
6. Pack project: the zip has `lib\` but no `lib\.backup\`.

## 5. Look

1. The palette in a narrow dock (drag its border to the minimum) and floating (Shift + drag the tab): no horizontal scroll, right-click menu and dialogs appear **above** a floating palette.
2. A small window (e.g. 1366 × 768): is the thumbnail grid still usable under the tree? (known concern: Workspace / Browser share the left column with Scenarios.)
3. Settings › Language = ไทย: every Browser text in Thai; English again: no Thai left.
4. Light Windows theme (if you use it): diff colours readable.

## 6. Desktop app

1. Run `build-desktop.bat`, then `run-drawer.bat` (in `D:\test_cad\Subassembly-Drawer\`).
2. Add folder… opens the Windows folder dialog; the rest as in sections 1-4.

## Results

| # | OK / problem | Note |
|---|---|---|
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |
| 6 | | |

# Round 16 manual checklist: Reference tab, image underlays (about 20 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: a real scan, real mouse clicks, the look in your themes, the desktop app. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat). Design: `docs/underlay.md`, `docs/prompts/prompt-16-design.md`.

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` (C# changed this round: restart it, Ctrl+F5 is not enough).
3. Copy a project (e.g. `SR03`) to `D:\test_cad\round16-test\SR03\` and open the copy. Put a real sketch (scan or phone photo of a cross-section with two or more known levels / offsets) in `D:\test_cad\round16-test\photos\`. Also have a big picture (10-20 MB) at hand.

## 1. Attach and look

1. Ribbon **Reference** tab (between Annotate and Output): Add · Pin · Adjust · Display · Manage.
2. **Attach…** → the sketch. It appears in the middle of the view, about 60 % wide, behind the grid; the **Underlays** palette opens beside Properties with the row selected; the project shows `*`.
3. Opacity slider (ribbon and palette): the picture follows while dragging; one Undo step after release.
4. **White transparent** on: the paper of the sketch disappears, the pencil lines stay readable on the dark workspace. Check with Windows in **light** and in **dark** mode (the workspace is dark in both). Off again.
5. Show / Hide (eye in the row and ribbon), Lock (lock icon), ▲ / ▼ with two images.

## 2. Calibrate

1. **Calibrate…**: the banner says "click point X1 on the image". Click a known point; type its Offset and Elev; click X2; type `dx`, `dy` from X1. The result shows the scale and rotation; **Apply**.
2. Draw a point (Edit a subassembly) at a known coordinate of the sketch: it lands on the sketch's mark. The status bar coordinates over sketch marks match the sketch labels.
3. Calibrate again: the saved points are shown. **+ Add point** twice (X3, X4); read the errors and RMS. Mistype one value on purpose: that row turns red and "Check Xn" appears. Fix it.
4. **Pick on drawing** for one row: click a drawing point (OSNAP marker shows); the value is filled in.
5. **Allow different X / Y scale** with a sketch drawn with an exaggerated vertical scale (or type a doubled Elev offset): scale X and Y differ. Cancel / Esc leaves without change.

## 3. Adjust

1. Move: click a base point (image corners / centre snap), click the target. Again with `Tab` → type `dx`, `dy`.
2. Scale: base point, then type `2` → the picture doubles around the base point. Rotate: base point, `Tab`, `30`.
3. Rotate 90° CW / CCW / 180° on a sideways scan.
4. After a tool the details say the calibration is stale. Undo / Redo each step (labels in the banner).
5. Lock: Move / Scale / Rotate / Calibrate say the image is locked.
6. While drawing (Edit, Point / Link tools, window select): nothing ever selects or snaps to the picture.

## 4. Big picture, save, move, pack

1. Attach the 10-20 MB picture; pan and zoom: still smooth (a warning above about 40 megapixels).
2. Save, close the app, open the project again: images, opacity, calibration come back.
3. Close; rename the photos folder; open: a dashed frame with the name, ⚠ and **Locate…** in the row; Locate the file: it is back in the same place.
4. **Pack…**: the tick box "Include reference images (n, size)" is on; unzip: images inside (`underlay\` for the outside ones). Pack again with the box off: no images in the zip.

## 5. Paste and old paste behaviour

1. Copy a screenshot (Win+Shift+S), click the workspace, `Ctrl+V`: saved as `underlay\pasted-….png` and shown. Ribbon **Paste image** does the same (the browser may ask for clipboard permission).
2. In a scratch (unsaved) project: Paste / Attach offer to save the project first.
3. Copy a drawn object (Edit, select, `Ctrl+C`), then `Ctrl+V`: the drawing Paste works as before (no picture).
4. The Chat palette still takes a pasted image as an attachment.

## 6. Desktop app and language

1. `build-desktop.bat` in `..\Subassembly-Drawer`, then `run-drawer.bat`: Attach… uses the Windows file dialog; everything above works.
2. File › Settings › Language → ไทย: the palette, banners and messages are in Thai; tool names stay English.

## Problems found

| # | Section | What happened |
|---|---|---|
| | | |

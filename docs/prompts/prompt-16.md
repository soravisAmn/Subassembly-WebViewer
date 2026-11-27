# Round 16: Reference tab — image underlay (pin an image to the workspace and draw over it)

> How to use: tell Claude Code "Read CLAUDE.md and prompt-16.md, then do Milestone 0".
> One milestone at a time; stop after each so the user can check. Report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). The desktop app needs no code change; after this round the user runs `build-desktop.bat`.

## 0. Context

- Read `CLAUDE.md` first, then `docs/architecture.md` (editions, `sa-edition-flags` skill), `docs/projects.md` (project file, relative paths, Pack, drafts), `docs/screen.md` (view, palettes, shortcuts, bottom bar), `docs/i18n.md` (round 14: every UI string in **both** EN and TH tables).
- **Goal:** the user pastes or attaches a picture (a scanned or photographed sketch, a CAD screenshot) and **pins it behind the drawing** like tracing paper: it can be moved, scaled, rotated, made transparent, locked, hidden; a small **calibrate** window ties the picture to real coordinates with two or more known points; the user then draws on top with the existing tools (point, link, shape, polyline …). **The image is only a drawing aid on the web: it never reaches the generated `.cs`, Build or Civil 3D.**
- Sketch polyline → point / link conversion, tracing by AI, PDF pages, cropping and image processing are **not** in this round (section 9).
- Rules from earlier rounds still apply: no behaviour change of existing features, no commit / push without permission, CRLF, localhost only, never touch the user's project files in tests, new UI text English through `t()` in both tables.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | A **new ribbon tab named "Reference"** (generic name, so later reference features can join it; commands get ids `ref.*` so they can move to another tab by editing the registry). Not inside Annotate |
| 2 | Images belong to the **project / workspace**, in **workspace (world) coordinates**, not to one subassembly. **Several images** per project, each shown / hidden / locked separately |
| 3 | **Stored as a path** in the project file (not embedded). Moving the project to another machine: the missing image shows a placeholder frame and a **Locate…** button |
| 4 | **Calibrate window** (non-modal, does not block clicks on the drawing): point X1 on the image ↔ its real position (x, y); point X2 on the image ↔ its offset from X1 (dx, dy). **More points are allowed**: from 3 points the fit is least-squares with the error of each point shown |
| 5 | Calibration modes: **Keep aspect** (default; one scale + rotation + shift) and **Allow different X / Y scale** (needs 3+ points). A real-world point can be **picked from the drawing with OSNAP** instead of typing |
| 6 | Sources: **PNG / JPG / JPEG / WEBP / BMP** from a file and **paste from the clipboard** (PDF later) |
| 7 | Display aids: **opacity**, **Make white transparent** (so a sketch on white paper does not hide the grid), Show / Hide, Lock, **Rotate 90° / 180°** buttons (sideways scans) |
| 8 | Tools in the tab: Attach, Paste image, Calibrate, Move, Scale, Rotate, Show / Hide, Lock, Opacity, Make white transparent, Rotate 90°, Remove, Locate |
| 9 | Underlay edits go through **Undo / Redo**; the image never takes clicks or snaps while the user draws; Pack can include the images (tick box, default on); available in the desktop app and the localhost web app (feature flag `underlay`) |

### Current state (checked in code, after round 14; round 15 may have added the Browser tab / palette: re-check)

| Item | What |
|---|---|
| Workspace drawing | one `<svg id="view">` (`index.html:75`, `core.js:10`), redrawn imperatively; world → screen `sx(x) = W/2 + (x − state.view.cx) × state.view.scale` (`core.js:278`; `sy` likewise, y up); items are drawn at their assembly origin (`r.ox`, `r.oy`, e.g. `workspace.js:313`, `annot.js:298`) |
| Pointer handling | `pointerdown / move / up / leave`, `contextmenu`, `wheel` on `svg` in `workspace.js:512–676`; zoom limits and wheel factor in `js/view.js` (`ZOOM_MIN 0.5 … ZOOM_MAX 20000` px per metre) |
| Grid / paper | CSS variables `--paper --grid --grid2 --axis`, light / dark / alt themes (`css/*.css`); grid is drawn by the render code (M0 finds where, to place the image **above the paper and below the grid**) |
| Undo | `js/history.js` `makeHistory(snap, apply)`: one snapshot of the "document" (assembly + subassembly + surface + Corridor values) per persist; view, selection and bottom bar are not part of it → **underlays must join the snapshot** |
| Project file | version 3 (`ProjectFile.cs`): `items`, `assemblies`, `scenarios`, drafts, `styleFile`, `chatFile`; unknown top-level keys are copied through (`:76`); relative paths only, absolute ones are rejected (`:189`); a file outside the project folder is allowed, Pack copies it in |
| Pack | `ProjectPack.cs`: project file, referenced `.cs` (+ `.png`), `lib\`, optional `build\`, chat history only if ticked |
| Scratch (no project) | projects can be unsaved ("scratch"); some actions need a saved project |
| File dialog | the web's own dialog `GET /api/fs/list` lists `.assembly.json / .style.json / .cs / .png / .zip` only (needs an image mode); desktop: `window.saHost.openFile / pickFolder` (round 13, native dialogs with web fallback) |
| Paste today | `Ctrl+V` pastes drawn objects / items (`cmd.js:29`); the chat accepts pasted images (`chat.js:185`, `attach.js`) — **do not break either** |
| Snap / select | `snap.js`, `select.js`; the image must never be a snap or selection target |
| Bottom bar | `renderXY` (`ui.js`) shows the cursor X / Y — this is the coordinate frame the Calibrate window uses (see section 3) |

Files to read by topic: `js/core.js` (state, coordinates, view), `js/workspace.js` (render, pointer, grips), `js/ui.js` (`renderAll`, `renderXY`), `js/view.js`, `js/history.js`, `js/commands.js` + `js/ribbon.js` (tab / panel table), `js/dock.js`, `js/project.js`, `js/annot.js` (an example of web-only display data), `SA.Engine/Projects/ProjectFile.cs`, `ProjectPack.cs`, `SA.Server/Projects/ProjectApi.cs`, `SA.Server/Security/ApiGuard.cs`, `docs/security.md`, `.claude/skills/sa-add-command`, `sa-edition-flags`.

## 1. Data model (project file, version 3 stays; one new top-level key)

```
"underlays": [
  { "id": "U1", "name": "section-sketch.jpg",
    "path": "underlay\\section-sketch.jpg",        // relative to the project file, same rule as .cs paths
    "m": [a, b, c, d, e, f],                       // maps image pixel (px, py; origin top-left, y down) to world (x, y; y up): x = a·px + c·py + e, y = b·px + d·py + f
    "points": [ {"px":412,"py":688,"x":0,"y":0}, … ],   // calibration points (kept so the user can edit them later)
    "mode": "aspect" | "free",
    "opacity": 55, "whiteTransparent": true, "visible": true, "locked": false, "order": 0 }
]
```
- No absolute path is ever written (existing rule). An image **outside the project's folder** is stored with a relative path (`..\photos\a.jpg`); if no relative path exists (another drive) the app **copies the image into `<project>\underlay\`** after telling the user (M0 confirms the text).
- Width / height in pixels are read when the image loads (not stored); a changed file on disk keeps the same `m` and shows the new picture (a warning if its size changed).
- Old projects without `underlays` open unchanged; saving a project without underlays does not add the key.
- **Not in the `.cs`**: generated code, Build, Pack of `.cs`, MCP `sa_get_spec` are unchanged (a test compares generated `.cs` with and without underlays).

## 2. Server (image access is never a free-path read)

- The page never asks for an image by path. The server keeps, **per open project handle**, a list of **registered images** (built from `underlays` when the project opens, plus `attach` / `paste` calls) and serves `GET /api/underlay/image?id=<id>` only for those, resolved against the project folder.
- `POST /api/underlay/attach { path }` — the user picked a file in the file dialog (web or native): the server validates (exists, extension in `png jpg jpeg webp bmp`, size ≤ 50 MB, readable), registers it and returns `{ id, relPath, copied }` (copies into `underlay\` when no relative path exists). Scratch project: refused with a clear message (the page offers to save the project first).
- `POST /api/underlay/paste` (body = image bytes, ≤ 50 MB, content type `image/png` or `image/jpeg`) writes `<project>\underlay\pasted-yyyyMMdd-HHmmss[-n].png` (never overwrites) and registers it. Scratch refused.
- `GET /api/fs/list` gets an `images=1` mode (or a sibling endpoint) listing the image extensions for the file dialog; no other behaviour change.
- All endpoints are token-guarded `/api/*` under feature `underlay` (404 when off), follow `ApiGuard` and `docs/security.md` (add an "Underlay" section: registered-only, extension allow-list, size cap, no free path, relative paths only).
- The image endpoint sends `Cache-Control: no-store` and the right content type; it never sends a file that was not registered.

## 3. Calibrate window and the math

- **Opening:** a newly attached image is placed **provisionally** (centred in the current view, about 60 % of the view width, no rotation) so the user sees it at once; **Calibrate…** then opens a **non-modal panel** (a small floating panel over the workspace or a docked palette; M0 picks the one that never covers the drawing area and keeps canvas clicks working). While it is open, clicks on the canvas pick points instead of drawing (a clear banner: "Calibrate: click point X1 on the image"; Esc leaves).
- **Rows:** `X1`, `X2`, `X3`… — each row has: the picked **image point** (shown as pixels; a crosshair marker on the image, labelled X1, X2…), and the **real position**:
  - X1: absolute `x, y`.
  - X2…: **offset from X1** `dx, dy` (default) with a switch to absolute `x, y`.
  - Instead of typing, **Pick on drawing…** takes the position of an existing point (P1, …) or any OSNAP point the user clicks.
  - Add point / remove point; a point can be re-picked (drag its marker or click Re-pick).
- **Coordinate frame:** the same numbers the **status bar** shows in the current mode (workspace → world; while editing a subassembly → the editor's own frame). The window converts to world coordinates when applying. So "X1 is at the assembly origin" is typed as 0, 0 in Edit mode.
- **Fit:**
  - **Keep aspect** (default): similarity (one scale, rotation, shift) by least squares (closed form), from 2 or more points. Two points fit exactly.
  - **Allow different X / Y scale:** affine least squares, **3 or more non-collinear points**; shown as scale X, scale Y, rotation (and shear if not negligible: warn).
  - Show scale (world units per pixel), rotation (°), **error of each point and the RMS error** in world units; highlight a point whose error is much larger than the others ("check X3"). Degenerate input (two identical pixels, two identical positions, collinear points in free mode) gives a message, never NaN.
- **Apply** updates `m`, `points`, `mode` (one undo step); **Cancel** restores the previous state. Re-opening Calibrate on an image shows its saved points.
- **Y flip:** image pixels run downward, the workspace upward; the model above includes the flip; a test with a known image proves a point picked at the top is higher in the world.
- Move / Scale / Rotate (section 4) edit `m` afterwards by pre-multiplying; the saved `points` are then marked "stale" (still shown, with a note) until the user calibrates again.

## 4. Tools, rendering and interaction

- **Layer:** a group in the workspace SVG **above the paper and below the grid**, images in `order`; `pointer-events: none` always, so clicks, selection, snaps, grips and window-select ignore it. Hidden images are not rendered. Redraw on pan / zoom must stay smooth with a 20 MB image (use a transform on one `<image>` element, no re-decoding; M0 measures).
- **Make white transparent:** light theme → `mix-blend-mode: multiply`; dark theme → `filter: invert(1)` + `mix-blend-mode: screen` (so black lines on white paper stay visible on the dark paper). M0 checks both themes (and the alt theme) with a real sketch and may adjust the recipe; the setting is per image.
- **Opacity** 0–100 (slider in the tab; also in the list). Default 55 %.
- **Move / Scale / Rotate:** commands that make the selected image the *only* clickable target while they run; handles at the corners and a rotation handle (grips like the existing ones); typed values accepted like other commands (distance, factor, angle, expressions through the existing parser); **Esc** leaves; Locked images refuse with a message. Scale keeps the aspect unless the image is in Free mode. **Rotate 90° CW / CCW / 180°** are one-click buttons (rotate about the image centre).
- **Lock:** no tool changes a locked image; the list shows a lock icon.
- **Selection of an image:** by the **Underlays list** (palette), by the buttons in the tab (acting on the list's selected image), or by clicking its handles/outline only while a Reference command runs. Never by clicking the picture while drawing.
- **List (palette "Underlays", dockable, `needs: "underlay"`):** one row per image: eye (show / hide), lock, name, opacity, a warning icon + **Locate…** when the file is missing (opens the file dialog, keeps `m`), right-click: Calibrate, Rotate 90°, Remove from project (never deletes the file; text says so). A missing image shows a **dashed frame** at its stored place with its name.
- **Fit to view** for an image (double-click the row) and **Zoom to image** in the tab.
- **Undo / Redo:** every change above is one step with a label ("Move image", "Calibrate image" …); `underlays` joins the history snapshot; opacity slider drags count once on release; show / hide, lock and the list order are undoable like other document changes.
- **Project dirty flag:** any underlay change marks the project modified (`*`).
- **Paste image:** the **Paste image** button (and `Ctrl+V` **only** when the clipboard holds an image and the internal drawing clipboard is empty and no text field has focus; M0 confirms this cannot break the existing paste or the chat's image paste). Uses the `paste` event / async clipboard API; a clear message when the browser refuses. Pasted image → saved by the server into `underlay\` (needs a saved project; otherwise "Save the project first").
- **Remove:** removes the entry and unregisters the image; the file stays on disk.

## 5. Ribbon tab "Reference"

Panels (commands per `sa-add-command`; ids under `ref.`; text through `t()` in EN and TH; `needs: "underlay"`; most need an image selected / a project):

| Panel | Buttons |
|---|---|
| Add | Attach… (file dialog, native when available), Paste image |
| Pin | Calibrate… |
| Adjust | Move, Scale, Rotate, Rotate 90° CW, Rotate 90° CCW, Rotate 180° |
| Display | Show / Hide, Lock, Opacity (slider), Make white transparent, Zoom to image |
| Manage | Locate…, Remove |

A tab-order note in `docs/screen.md`. The tab is hidden when the feature is off. If M0 finds that Annotate or another tab has real free room and fewer tabs would be clearer, **report it**; the default stays a separate tab.

## 6. Edition and settings

- Feature `underlay` in `SaFeatures`, **on by default in both editions** (works wherever the server can read local files: the desktop app and the localhost web app; the public web edition will need another storage layer later — record this in `docs/architecture.md`). Follow `sa-edition-flags`: flag, `needs: "underlay"` on commands and the palette, `/api/info`, tests for "off" (404, tab and palette hidden).
- No new machine settings. (Default opacity 55 % is a constant.)

## 7. Tests

- **JS (`SA.Tests/js/underlay.test.js`):**
  - calibration math: 2 points exact (known scale / rotation / shift, with the Y flip); 3+ points with small noise → least squares, per-point errors and RMS; free mode (X ≠ Y scale) exact on 3 points and least squares on 4; degenerate cases (identical pixels, identical positions, collinear) → message, no NaN; relative-offset entry equals absolute entry; frame conversion (edit mode → world);
  - transforms: apply / inverse, Rotate 90° / 180° about the centre, Scale about a point, hit test of handles;
  - model round trip (`underlays` ↔ project JSON), unknown fields kept, id allocation, `order`;
  - history: each tool is one undo step with the right label; undo / redo restore `m`, opacity, visible, locked;
  - all `ref.*` keys exist in EN and TH (the round-14 lint stays green).
- **C# (`SA.Tests`, temp folders only):** project file with `underlays` round-trips and passes the validator; absolute path rejected; `..\` accepted; other-drive image copied into `underlay\`; image endpoint serves only registered ids, only allowed extensions, refuses > 50 MB, refuses `..`; attach on scratch refused; paste writes a unique PNG, never overwrites, refuses a non-image body; flag off → 404; Pack with / without images (and an image outside the folder); generated `.cs` identical with and without underlays; `/api/fs/list?images=1`.
- All existing suites keep passing (`test-all.bat`).
- **Manual checklist** `tests-manual/round16-checklist.md` (the user runs it, ~20 min; create the folder if it is not there): attach a real sketch; two-point calibrate with X1 absolute and X2 as dx / dy; check by drawing a point at a known coordinate; three or four points and read the errors, mistype one on purpose; Free mode with an exaggerated vertical scale; opacity and Make white transparent in **light, dark and alt theme**; Move / Scale / Rotate with the mouse and with typed values; Rotate 90°; Lock; Hide; Undo / Redo of each; draw over the image (nothing selects or snaps to it); pan / zoom with a big (20 MB) image; Save, close, reopen; move the project folder → Locate…; Pack with and without images; paste a screenshot (saved project and scratch); the chat still takes pasted images and Ctrl+V still pastes drawn objects; the desktop app after `build-desktop.bat`; Thai and English.
- No Civil 3D check is needed (nothing reaches the `.cs`, Build or Civil 3D); the test that the generated `.cs` is identical covers it.

## 8. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Inventory: where the grid and paper are drawn (layer order), how `renderAll` redraws, how the history snapshot is built and where `underlays` joins it, how `persist()` / project save pass unknown top-level keys, the exact coordinate frame of `renderXY` in workspace vs Edit mode, how Esc / banners / command stages work (`cmd.js`) so Calibrate and Move / Scale / Rotate fit them, how `Ctrl+V` is routed, what round 15 added to the ribbon (tab count) and dock. Measure the render cost of a 20 MB image. Write `docs/prompts/prompt-16-design.md`. Questions (12) | Read the design doc; answer the questions |
| 1 | Data model + calibration math (pure JS, tests), project file `underlays`, server registration, image / attach / paste endpoints, `fs/list` image mode, feature flag, C# and JS tests, `docs/security.md` | Tests green (no UI yet) |
| 2 | Render layer, Attach (file dialog) and Paste image, provisional placement, Show / Hide, Opacity, Make white transparent, Underlays list palette, missing-file placeholder + Locate…, history integration, dirty flag, save / load | Attach a sketch, see it behind the grid, save and reopen, undo / redo |
| 3 | Calibrate window (picking, rows, fit modes, errors, Pick on drawing, apply / cancel) and Move / Scale / Rotate / Rotate 90° / Lock / Zoom to image | Calibrate with 2 and 4 points; draw over the picture at the right coordinates |
| 4 | Ribbon tab "Reference" and commands, Pack integration (tick box), `docs/` (new `docs/underlay.md`; `screen.md`, `projects.md`, `architecture.md`, `security.md`, `i18n.md`), `CLAUDE.md` status and the round table, `tests-manual/round16-checklist.md`, version bump, ask permission to commit (do not commit) | Run the checklist; `build-desktop.bat` then open the desktop app |

Restart notes: JS-only changes need Ctrl+F5; C# changes need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 9. Questions for the user in M0 (proposed default — "ตามที่เสนอ" is fine)

1. Tab name **Reference** with the five panels in section 5 (separate from Annotate).
2. Underlays list as a **dockable palette** tabbed with Properties (open from the tab and View › Palettes).
3. Calibrate coordinates use **what the status bar shows in the current mode**; converted to world on Apply.
4. Image on **another drive** than the project: the app **copies it into `<project>\underlay\`** (with a one-line notice).
5. Paste: the **Paste image** button always; `Ctrl+V` only when the clipboard holds an image, the drawing clipboard is empty and no text field has focus.
6. Formats **png jpg jpeg webp bmp**; no gif, svg or pdf this round.
7. **Make white transparent:** multiply (light) / invert + screen (dark); per image; default off.
8. Limits: **50 MB** per image; a warning above about 40 megapixels (slow); nothing is resized or modified on disk.
9. **Pack includes images by default** (tick box, with the total size shown); an image outside the project folder is packed under `underlay\`.
10. Feature flag **`underlay` on in both editions**.
11. Layer order **above paper, below grid**; images never take pointer events; handles only while a Reference command runs.
12. Default opacity **55 %**; Rotate buttons rotate about the image centre.

## 10. Not in this round

Sketch polyline → point / link conversion (next idea in the queue), AI tracing an image through MCP or the chat, PDF pages, crop / clip, brightness / contrast / colour tools, non-affine warping (QGIS polynomial / thin-plate), world files, GIS coordinate systems, the public-web storage layer (File System Access API), anything that writes image data into `.cs`, Build, `.atc` or Civil 3D, installer (next round).

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, spec changes through the Logic API, no fake API in the shim, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

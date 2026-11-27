# Round 16 design: Reference tab, image underlay

Written in M0 (unattended run, 2026-11-28). Prompt: `prompt-16.md` (moves to `docs/prompts/` in M4).
The user did not answer the M0 questions in this run: every question takes the proposed default (section 1).
Choices made without asking are in section 3; differences from the prompt are marked **(changed)**.

## 1. M0 questions: decisions (all = proposed default)

| # | Decision |
|---|---|
| 1 | Ribbon tab **Reference**, five panels Add / Pin / Adjust / Display / Manage, separate from Annotate |
| 2 | **Underlays** palette, dockable, home = right (tabbed with Properties); open from the tab and View › Palettes |
| 3 | Calibrate coordinates = **what the status bar shows** (see 2.4: Offset / Elev), converted to world on Apply |
| 4 | Image on another drive: copied into `<project>\underlay\` with a one-line notice (no question) |
| 5 | **Paste image** button always; `Ctrl+V` pastes an image only when the clipboard holds an image, the drawing clipboard is empty and no text field has focus |
| 6 | Formats png jpg jpeg webp bmp; no gif / svg / pdf |
| 7 | Make white transparent: multiply (light paper) / invert + screen (dark paper); per image; default off |
| 8 | 50 MB per image; a warning above 40 megapixels; nothing is resized or written over on disk |
| 9 | Pack includes the images by default (tick box with count and total size); an image outside the project folder is packed under `underlay\` |
| 10 | Feature flag `underlay` on in both editions |
| 11 | Layer above the paper, below the grid; images never take pointer events; outline / corner marks only while a Reference command runs |
| 12 | Default opacity 55 %; Rotate 90° / 180° about the image centre |

## 2. Inventory (code after round 15)

### 2.1 Layer order and redraw
- Paper = the CSS background of `#center` (`css/app.css:283`, `--paper`). `svg#view` has no background.
- `render()` (`workspace.js:72`) empties the whole SVG (`svg.innerHTML = ""`) and draws, in order: grid lines + labels, ground fill, baselines, items, annotation / label / selection layers, overlays. It runs on every pan / zoom / pointer move that changes something.
- Consequence: an `<image>` inside `#view` would be re-created on every frame. **Choice:** a second SVG `svg#underlay` in `#main`, absolutely positioned under `#view` (`#main` gets `isolation: isolate`, the underlay SVG `z-index: -1` and its own paper rectangle so blend modes have the paper as backdrop). The image elements are created once (blob URL, decoded once) and on pan / zoom only their `transform` attribute changes (`Underlay.place()`, called at the end of `render()`).
- `#view` keeps everything else; grid, ground and drawing stay above the images.

### 2.2 Undo / history
- `history.js`: `docOf()` → JSON snapshot `{ assemblies, surface, surfaceOn, layout, originElevation, extendEnds, projDisplay }`; `persist()` calls `History.track()`; labels via `History.act(label)` / `History.batch(label, fn)`.
- `underlays` joins as `docOf().underlays = state.ws.underlays` (undefined when there are none, so old snapshots compare equal) and `applyDoc` restores it. Every underlay change = `History.act(label)` + `persist()`; the opacity slider persists on `change` (release) only.

### 2.3 Project file round trip
- Page: `ProjectV3.content()` writes known keys only; unknown keys of the loaded file are **not** carried by the page (they survive only server-side in `ProjectFile.Open`). So `underlays` is written by `content()` (only when non-empty) and read by `loadOpened()`; `toScratch(clear)` drops it.
- Server: `ProjectFile.Open` copies unknown top-level keys through; `Validate` gets an `underlays` check (relative paths of image files only, ids unique); `Rebase` (Save as) rebases underlay paths like `.cs` paths; `Referenced()` includes underlay files (so a relative path outside the folder that the project names can be served).
- Dirty flag: `projDirty()` hashes `projContentV3()`, so any underlay change shows `*` automatically.

### 2.4 Coordinate frame of the status bar **(changed)**
- `renderXY` (`ui.js:1930`) shows `Offset = x − baseline.x` of the current assembly and `Elev = originElevation + y`, **the same in the workspace and in Edit mode** (the prompt expected a different frame in Edit mode). Move / Copy typed values use another frame (Edit origin), but the status bar does not.
- **Choice:** Calibrate offers two frames: **Offset / Elev** (default, the status bar; natural for a cross-section sketch with level labels) and, while editing, **Edit origin (x, y)** (the frame of Move / Copy typing, so "X1 at the origin" = 0, 0). Both are converted to world on Apply (`UnderlayMath.toWorld`). Vertical exaggeration does not change world coordinates (the image stretches with VE like the drawing).

### 2.5 Commands, Esc, banners
- `cmd.js`: Move / Copy / Paste / Rotate with `cmd.stage` select → base → dest, `cmdBanner()`, `endCmd()`, typed values by `openCmdTyping`. Keys are routed in `main.js` keydown in a fixed order; `Esc` ends a running command.
- Reference commands (Move / Scale / Rotate image, Calibrate picking) are a small separate state `Underlay.tool` in `js/underlaypal.js` (they act on the image, not on the spec, so they do not reuse `cmd`). While one runs, pointer events on `#main` are taken in the capture phase (the drawing never sees them), `Esc` ends it (checked in `main.js` before the other Esc uses), typed values open a one-line input in the banner. Starting a Reference tool ends a draw tool / `cmd` first, and starting `cmd` / a draw tool ends a Reference tool.
- **(changed)** Handles: while a Reference command runs the image shows its outline and corner marks; the user clicks base / reference / target points (AutoCAD style) instead of dragging handles. Dragging corner handles is left out (less code, same result, typed values work).

### 2.6 Ctrl+V
- `main.js` keydown runs `clip.paste` with `preventDefault()` whenever no text field has focus, so no `paste` event reaches the page; the chat's image paste listens on its own textarea (`chat.js`), which keydown leaves alone.
- **Choice:** when the drawing clipboard is empty (`!clip`) and the feature is on, keydown does **not** prevent the default for `Ctrl+V`; a document `paste` listener (ignoring inputs, textareas, `#ed`, the chat) takes an image file from `clipboardData` → Paste image; with no image it shows the old "clipboard is empty" banner. With a drawing clipboard, `Ctrl+V` works exactly as before.

### 2.7 Ribbon and dock after round 15
- Tabs: Home, View, Annotate, Output, Browser, AI (+ contextual Draw, Modify, Logic). Reference goes **after Annotate** (7 tabs). Annotate has 4 panels / 9 buttons; the 13 Reference tools would double it, so the separate tab stays (prompt default).
- Ribbon widgets exist (`scenario`, `aistatus`): the opacity slider is a new widget `refopacity`.
- Dock palettes (`DockLayout.PALETTES`): new `underlay` palette, home right, `on: false` (the default layout of existing users is unchanged), `needs: "underlay"`; it opens by itself on the first Attach / Paste / Calibrate.

### 2.8 Image access
- Every `/api` request needs the `X-SA-Token` header, so an `<image href="/api/...">` cannot load it. As the Browser thumbnails do, the page fetches the image with `fetch` and shows a blob URL (decoded once).

### 2.9 Render cost of a 20 MB image
- The layer does not exist before M2, so the measurement is done in M2 on the real layer (result in `report-prompt-16.log` M2 and `docs/underlay.md`). The design avoids per-frame cost: one `<image>` per underlay, created once, `transform` changed on pan / zoom, no re-decode.

## 3. Choices made without asking

| Topic | Choice |
|---|---|
| Server registry | per project handle `ctx.Underlays` = id → full path. Filled from `underlays` of the project file on open and on save (merged: ids from this session stay, so Undo of Remove still shows its image), and by attach / paste / register. `GET /api/underlay/image?id=` serves only these |
| Ids | `U1`, `U2` … allocated by the server (attach / paste), never reusing an id that the page or the registry holds (`taken` list from the page). Open normalises missing / duplicate ids |
| After a server restart | the page re-opens the project by path (existing rule); unsaved images inside the project folder are re-registered by `POST /api/underlay/register { id, path }` (relative path resolved like a `.cs`: inside the folder, or a file the project references) |
| Remove | removes the entry on the page (undoable); the server entry is dropped at the next open / save. The file is never deleted |
| Locate… | file dialog → `attach { path, id }` with the existing id: the path changes, `m` stays |
| Missing image | `image` answers 404 → dashed frame at its stored place (size from the last known width / height, else 1000 × 750 px) with its name, warning icon + Locate… in the list. Not added to the "missing files" dialog of round 8 |
| Stored size | `w`, `h` (pixels) are stored too (optional, refreshed when the image loads) so the placeholder has the right size on another machine; a different size on disk gives a warning |
| Calibrate UI | a section of the Underlays palette (docked beside the workspace, never over it); while it is open, canvas clicks pick points (banner), Esc leaves = Cancel |
| Pick on drawing | uses the existing OSNAP candidates (`refreshSnap` / snap points) of the workspace; no snap = the cursor position (Grid snap applies) |
| Free mode | needs 3+ non-collinear points; shear above 0.5° → warning line |
| "Much larger" error | a point whose error is > 3 × the median error of the others and > 1e-6 is marked "check Xn" |
| Pack | `includeUnderlays` (default true); unticked = entries stay in the zipped project file (calibration survives; images show as missing there, Locate… fixes it) |
| Theme of Make white transparent | light / dark decided by the luminance of `--paper` (light < 0.5 = dark recipe), so light, dark and alt themes need no table |
| Save as to another drive | refused for underlays like for `.cs` files (existing rule, same message) |
| Version | 0.16.0 |

## 4. API (feature `underlay`, all token-guarded, 404 when off)

| Endpoint | Body / query | Answer |
|---|---|---|
| `POST /api/underlay/attach` | `{ path, id?, taken? }` full path from the file dialog | `{ ok, id, path (relative), copied, w?, h? }`; scratch → `{ ok:false, needProject:true }` |
| `POST /api/underlay/paste` | raw bytes, `Content-Type: image/png | image/jpeg`, `?taken=` | `{ ok, id, path }` (`underlay\pasted-yyyyMMdd-HHmmss[-n].png/.jpg`) |
| `POST /api/underlay/register` | `{ id, path }` relative | `{ ok }` |
| `GET /api/underlay/image?id=` | | the file (content type by extension, `no-store`, `nosniff`) or 404 |
| `GET /api/fs/list?path=&images=1` | | folders + `*.png *.jpg *.jpeg *.webp *.bmp` only |
| `POST /api/project/pack` | + `includeUnderlays` | + `underlays`, `underlayBytes`, `underlaysLeftOut` |

Checks: extension allow-list, size ≤ 50 MB, magic bytes (png / jpeg / webp / bmp) on attach and paste, never `..` outside what the project references, no absolute path written.

## 5. Files

- `js/underlay.js` (pure, node-tested): `UnderlayMath` (fit similarity / affine, errors, RMS, frames, apply / inverse, rotate / scale / move about a point, bounds, handle hit test) and `UnderlayModel` (normalise, ids, ops that return a new list + undo label).
- `js/underlaypal.js` (page): layer, blob cache, Underlays palette, Calibrate section, Reference tools, paste, Attach / Locate, ribbon widget.
- `SA.Engine/Projects/Underlay.cs` (paths, checks, copy, paste file name), `SA.Server/Projects/UnderlayApi.cs` (endpoints).
- Tests: `SA.Tests/js/underlay.test.js`, `SA.Tests/UnderlayTests.cs`, `EditionTests` (off = 404).

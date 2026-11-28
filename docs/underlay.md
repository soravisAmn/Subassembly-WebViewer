# Reference images (underlays), round 16

Pin a picture (a scanned or photographed sketch, a CAD screenshot) **behind the drawing** like tracing paper, tie it to real coordinates with two or more known points, then draw over it with the usual tools. **The image is a drawing aid on the web only: it never reaches the generated `.cs`, Build, `.atc` or Civil 3D.**

Design and decisions: `docs/prompts/prompt-16-design.md`. Security: [security.md](security.md) "Underlay". Feature flag `underlay` (on in both editions, [architecture.md](architecture.md)).

## Using it

| Step | How |
|---|---|
| Attach | Reference › **Attach…** (PNG / JPG / JPEG / WEBP / BMP, up to 50 MB; native dialog in the desktop app). The project must be saved (the app offers Save as…). The picture is placed provisionally: centred, 60 % of the view width, no rotation |
| Paste | Reference › **Paste image**, or `Ctrl+V` on the workspace **when nothing drawn was copied** (the drawing clipboard is empty and no text field has focus). Saved as `<project>\underlay\pasted-yyyyMMdd-HHmmss.png` |
| Calibrate | Reference › **Calibrate…** opens a section in the **Underlays** palette. Click X1 on the image, type its real position, click X2, type its offset from X1 (`dx`, `dy`; untick "offset from X1" for absolute). **Pick on drawing** takes a position from a drawing point (OSNAP). **+ Add point** for 3, 4 … points; each shows its error, the RMS error is shown and a point much worse than the others says "Check Xn". **Keep aspect** (default, 2+ points) or **Allow different X / Y scale** (3+ points not in a line; e.g. a sketch with an exaggerated vertical scale). **Apply** = one undo step; **Cancel** / `Esc` / right-click = nothing changes. Re-opening shows the saved points |
| Coordinates | The numbers of the **status bar**: Offset (from the current assembly's baseline) and Elev. While editing a subassembly you may switch to "x, y from the origin of the subassembly in Edit" (the frame Move / Copy typing uses) |
| Adjust | **Move**, **Scale**, **Rotate**: click a base point, then (Scale / Rotate) a reference point, then the target; image corners and centre snap first, then the drawing's OSNAP points. `Tab` or a digit = type `dx, dy` / factor / angle (° counter-clockwise; expressions allowed). **Rotate 90° CW / CCW / 180°** about the image centre. After a tool the saved calibration points are marked stale ("Calibrate again to check") |
| Display | **Show / Hide**, **Lock** (no tool may move / scale / rotate / calibrate it), **Opacity** (ribbon slider or the palette; default 55 %), **White transparent**, **Zoom to image** (also: double-click the row) |
| Manage | **Locate…** (a missing file: pick it again, the position stays), **Remove** (from the project; the file stays on disk), ▲ / ▼ draw order |

- The image is drawn **above the paper and below the grid**; it never takes pointer events and never snaps. Only while a Reference command runs do clicks on the workspace go to it.
- **Select tool (round 17b):** in the Select state a click on the workspace where no drawn object is picks the top visible picture under it (also selected in the palette): dashed outline, 4 corner grips + a centre grip. Corner = scale about the opposite corner in the picture's own axes with the aspect kept (`Shift` = separate X / Y only for a picture calibrated "free"); centre = move; Grid snap applies; one undo step each; a calibrated picture gets the same "stale" note as after the Move / Scale tools. Locked: outline + hint, no grips. `Delete` = Remove. `Esc` / a click elsewhere drops the pick. No rotate grip (use Rotate). Code `js/gripsui.js`, pure part `Grips.underlayAt` / `underlayGripMatrix` in `js/grips.js`.
- A missing file shows a **dashed frame** with its name at its stored place and ⚠ + **Locate…** in the list.
- Every change is one Undo / Redo step with a label and marks the project modified (`*`).
- **Make white transparent:** the workspace paper is dark: the picture is inverted and blended with *screen* (black pencil lines become light, the white paper vanishes). On a light paper it uses *multiply*. A small brightness / contrast lift first makes off-white scanned paper pure white.

## Project file

`"underlays": [{ "id": "U1", "name": "section-sketch.png", "path": "..\\photos\\section-sketch.png", "m": [a, b, c, d, e, f], "points": [{ "px", "py", "x", "y", "rel"? }], "mode": "aspect" | "free", "opacity": 55, "whiteTransparent": false, "visible": true, "locked": false, "order": 0, "w": 2000, "h": 1500, "stale"? }]`

- `m` maps an image pixel (origin top-left, y down) to world (y up): `x = a·px + c·py + e`, `y = b·px + d·py + f` (the y flip is inside `m`). `w`, `h` = pixel size when it was attached (placeholder size; a different size on disk gives a warning).
- `path` is relative to the project file like a `.cs` path; an image on another drive is copied into `<project>\underlay\` on Attach (one-line notice). Save as rebases the paths (another drive is refused, as for `.cs`).
- Written only when there is an image; old projects open unchanged. Unknown fields of an entry are kept.

## Pack

Pack includes the images by default (tick box "Include reference images (n, size)"). Inside the project folder they keep their path; an image outside is packed as `underlay\<name>` and its path is rewritten in the zip only. Unticked: the entries stay (the other machine shows them missing; Locate… fixes it).

## Code

| Part | File |
|---|---|
| Fits, frames, transforms, model operations (pure, node tests) | `SA.Server/wwwroot/js/underlay.js` (`UnderlayMath`, `UnderlayModel`), `SA.Tests/js/underlay.test.js` |
| Layer, palette, Calibrate, tools, paste | `SA.Server/wwwroot/js/underlaypal.js` (`Underlay`) |
| Ribbon tab Reference (`ref.*`), widget `refopacity` | `js/commands.js`, `js/ribbon.js` |
| Server: paths, checks, attach / paste / register / image, registry per project handle, Pack | `SA.Engine/Projects/Underlay.cs`, `SA.Server/Projects/UnderlayApi.cs`, `ProjectFile.cs`, `ProjectPack.cs`; tests `SA.Tests/UnderlayTests.cs` |

- Fit **Keep aspect**: closed-form least-squares similarity with the y flip. **Free**: least-squares affine (shear above 0.5° is reported). Degenerate input (same pixel twice, same position twice, points in a line) gives a message, never NaN. "Check Xn": leaving that point out makes the others fit 3 × better (needs one spare point: 4+ points in Keep aspect, 5+ in Free).
- Rendering: `svg#underlay` under `svg#view` in `#main` (`isolation: isolate`, own paper rectangle); one `<image>` per underlay from a blob URL (fetched with the page token), created once; pan / zoom only change its `transform`. Measured with a 20 MB PNG (2600 × 2600): `render()` + layer 0.47 ms per frame, 60 fps while panning (headless Chrome, round 16 M2).

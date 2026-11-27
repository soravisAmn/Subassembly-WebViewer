# Round 15 design: Browser palette

Prompt: `prompt-15.md` (moves to `docs/prompts/` at the end of the round). Decided idea: `docs/ideas/IDEA#1.md` item 2.
This run (27 Nov 2026) is unattended for M0-M2: the user said to take every proposed default and record it here. Report: `report-prompt-15.log`.

## 1. M0 answers (all proposed defaults taken)

| # | Question | Decision |
|---|---|---|
| 1 | Ribbon tab | **Browser** tab with three panels (Palette, Folders, Library), as in IDEA#1; the palette is also in View › Palettes. The tab comes in M5; M2 adds only the View › Palettes toggle `pal.browser` |
| 2 | Default library root | **None.** Empty state with "Add folder…" |
| 3 | Thumbnails | **No generation** this round. A tile shows an existing `.png` or a dashed "No image" tile |
| 4 | Copy collision | Identical (SHA-256) → reuse silently; different → Use existing / Replace / Cancel; never rename |
| 5 | Update from library | Unified diff, per-file Accept / Skip, previous version kept in `lib\.backup\` |
| 6 | Origin | On the project item: `origin { root (display name), path (relative), sha }`; no absolute path |
| 7 | Palette writes | Read-only apart from the two copy actions (no delete / rename / move of library files) |
| 8 | Search | File-name substring, case-insensitive, recursive over all roots, cap 500, skips `bin obj .git node_modules .backup` |
| 9 | Unreachable folder | Error row after 5 s; the palette stays usable |
| 10 | Feature flag | `browser`, **on in both editions** (public web later needs another storage layer; `docs/architecture.md`) |

## 2. Inventory (M0, code after round 14)

### Import and assembly
- `cs.import` (`js/ui.js` `openImport`) lists the `.cs` files of the project folder (`files`, from `/api/files`) and adds the chosen one with `loadSpecFromFile(addItem({ file: name }, asm))`. "Open from this PC" adds a **draft** item (`source` text, no file).
- `asm.add` (`addDrawn`) adds a new **drawn** subassembly (no file); it is not the path for a library file.
- **No drop handler for `.cs` files exists today** on the workspace tree or the drawing (only the Chat palette takes dropped files; the condition tree drags its own rows). M3 adds a drop target for Browser tiles only (a custom drag type, not OS files) on the tree and the drawing; the drop calls the same `addItem({ file: "lib\\Fence.cs" }, asm)` + `loadSpecFromFile` as Import. The target assembly = the assembly under the drop point on the tree, else the current assembly (`curAsm()`).

### `lib\`
- Nothing copies into `lib\` yet (confirmed: no writer in `SA.Engine` / `SA.Server`). `docs/projects.md` still calls it "reserved for round 12"; M5 updates the text.
- `ProjectPack.cs:124` packs the **whole** `lib\` folder (all sub-folders) → M4 must leave `lib\.backup\` out.
- Build compiles only the files the project references (`ProjectFile.Files`), so `lib\.backup\*.cs` is never built (M4 adds a test anyway).

### Project item shape and `origin`
- Items (v3): `id, file, name, className, params, attach, draft`. **`ProjectFile.Migrate` removes every other key on open** (`KeepItem`, `ProjectFile.cs:32/143`). M3 must add `origin` to `KeepItem` (and keep it in the page model / save path), otherwise the origin disappears on the next open.
- `file` is relative to the project file; `ProjectPaths.Resolve` refuses rooted paths, `:` and names starting with `.`; absolute paths are never written. `origin.path` is relative to the root, `origin.root` is the root's display name (no machine path).

### Palettes
- `DockLayout.PALETTES` in `js/dock.js` (`id, title, home, on, needs`), content element `.pal[data-pal]` + tab label `.pal-tab[data-tab]` in `#pal-src` (`index.html`), `refresh(id)` redraws a palette when it becomes visible, `palShown(id)` skips drawing while hidden, toggles `pal.<id>` in `js/commands.js` (+ View › Palettes panel), minimum group size 190 × 90.

### Thumbnails vs Build icons
- The prompt says a `.png` beside a `.cs` becomes the Civil 3D tool icon. **That is not what the code does:** `BuildEngine` renders every tool icon itself (`IconRenderer.Render` of a simulator run, `BuildEngine.cs:329-351`, generic picture as fallback) into `build\…\icons\<DLL>\`; lines 288-290 only copy those rendered icons to the Copy-to folder. A `.png` beside a `.cs` is used only by Pack (`ProjectPack.cs:70`, carried along) and from now on by the Browser. So a thumbnail can never break Build; there is no size or name rule to respect. The Civil 3D checklist item "the `.png` becomes the tool icon only if present" is changed to "the tool icon is the one Build draws, whatever `.png` is beside the `.cs`".

### Machine settings, security, host
- `MachineSettings` (camelCase JSON, `Update` under a lock). New field `BrowserRoots` (list).
- `/api/*` needs the page token header (`ApiGuard`), so an `<img src="/api/…">` cannot load. Thumbnails are fetched with `fetch()` (token + project header added by `core.js`) and shown through a blob URL.
- `window.saHost.pickFolder` (desktop shell) exists; the web `fileDialog` has modes `open`, `save`, `folder` (folder **+ new name**, for New project). M2 adds a mode `dir` (pick an existing folder, no name field); `SaHost.fileDialog` maps `dir` to `pickFolder`.

## 3. Choices made by Claude Code (not asked)

1. **Root ids:** stored roots get `"r" + 8 hex` (random, stable in settings). The project root has the id `project` and is never stored.
2. **Kind** is set by the server when a root is added: a UNC path (`\\server\share\…`) = `shared`, anything else = `library`. The page cannot set it (it only changes the icon).
3. **Root path rules:** fully-qualified, an existing folder at the time it is added, not a drive root (`C:\`; IDEA#1: never a whole drive), not already in the list (case-insensitive, trailing separators ignored), max 20. Display name: 1-60 chars, default = the folder name; duplicate names are allowed but the server makes them unique with " (2)" because `origin.root` finds a root by name.
4. **Invalid stored roots** (hand-edited `settings.json`: not fully-qualified, empty, duplicates, more than 20, bad kind) are dropped when settings are read through the Browser API; nothing else in the settings file changes.
5. **Request path rules** (one helper, `BrowserPaths.Resolve`): relative only; refused: empty segments, `..`, `.`, any segment starting with `.`, `:` anywhere (drive letters and NTFS streams), leading `\` or `/`, invalid file-name chars. After `Path.GetFullPath`, the result must be inside the root, **and** every existing directory on the way is checked for a reparse point (symlink / junction): its link target must also resolve inside the root, else refused. Files: only `.cs` (max 5 MB) and `.png` (max 5 MB, must start with the PNG signature).
6. **Timeouts:** each file-system call of a request runs on a worker task with a 5 s limit (`BrowserFs.Timed`); a timeout gives `{ ok: false, timeout: true, message }`. Folder counts (number of `.cs` below a sub-folder) have a total budget of 2 s per request and a cap of 10 000 files per sub-folder; when a count runs out of budget the count is `null` and the page shows `…`.
7. **List:** hidden / system entries and names starting with `.` are skipped; the skipped folder names of the search (`bin obj .git node_modules .backup`) are also left out of the tree and the counts.
8. **Search:** `q` must be 2-100 chars; `root=` limits the search to one root (optional); the whole search has a 10 s budget, after which the result is `truncated` with `timeout: true`.
9. **Palette place:** `home: "left"`, `on: true` (inactive tab beside Workspace) in the **default** layout; a saved layout keeps what it has and the palette is opened from View › Palettes (and the Browser tab in M5).
10. **Remembered per tab** (`tabStore` `sa.browser`): selected root / folder and expanded nodes. The roots themselves are the machine setting.
11. **Remove root:** a `confirm()` that says files are not deleted. Rename: `prompt()`. Both are small dialogs already used in the app.
12. **Thumbnails:** loaded only when the tile scrolls into view (IntersectionObserver; no observer = load at once), blob URLs freed when the grid is redrawn. Tiles have a fixed aspect box, so nothing moves while images arrive.
13. **Project root content:** the project folder as it is (its sub-folders including `lib\`, `build\`), with the same skipped folders. A scratch tab (no project file) has no project root.

14. **Floating palettes vs menus (found in M2, pre-existing):** dockview draws floating groups at z-index 999+ (`--dv-overlay-z-index`), above the app's right-click menu (30), tooltips / dialogs (40). A floated Browser (or any floated palette) hid its own right-click menu and the Add folder dialog. Fixed in `css/app.css` by lifting `.ctx` / `.dropdown` / `.osmenu` / `.rb-tip` / `.modal` / `.chat-view` above 2000 with the same order.
15. **Right-click on folders** (not only roots): Refresh and Copy path (no Rename / Remove: the palette never changes library files). `openCtx` of `js/ui.js` got a helper `openCtxList(e, list)` that the Browser uses.

## 4. API (M1)

All under `/api/browser/*`, mapped only when `Features.Browser` (404 otherwise), token-guarded like every `/api`.

| Request | Answer |
|---|---|
| `GET /api/browser/roots` | `{ ok, roots: [{ id, name, kind, path, exists, error? }], max: 20 }`; the project root first (`id: "project"`, `kind: "project"`) when the tab has a project file. `exists` is checked with the 5 s timeout |
| `POST /api/browser/roots` `{ op: "add", path, name? }` / `{ op: "rename", id, name }` / `{ op: "remove", id }` | `{ ok, roots, root? }` or `{ ok: false, message }`. Never touches files |
| `GET /api/browser/list?root=&dir=` | `{ ok, root, dir, folders: [{ name, dir, count }], files: [{ name, file, size, mtime, hasPng }] }` (`dir` / `file` relative to the root, `\` separators) |
| `GET /api/browser/thumb?root=&file=` | `image/png` (nosniff, no-store) or 404 |
| `GET /api/browser/search?q=&root=` | `{ ok, results: [{ root, rootName, file, dir, name, hasPng }], truncated, timeout? }` |

`copy-in`, `save-to` and `update` come in M3 / M4.

## 5. Palette (M2)

- `index.html`: `.pal[data-pal="browser"]` with `#br-pane`, tab label `Browser`.
- `js/browser.js`: pure part `BrowserModel` (node tests: tree nodes, expand / collapse, counts, selection, path line, tile list, search flattening, keyboard moves) + page part (`Browser`: fetch, render, toolbar, context menu, thumbnails). `null` page part when `Edition.on("browser")` is false.
- `js/dock.js`: palette `browser` (`needs: "browser"`), `refresh("browser")` → `Browser.render()`.
- `js/commands.js`: `pal.browser` toggle in View › Palettes (`needs: "browser"`).
- `js/project.js`: web `fileDialog` mode `dir`; `js/host.js`: `SaHost.fileDialog` mode `dir` → `pickFolder`.
- Strings: `browser.*` keys and `cmd.pal.browser*` in EN and TH.
- No copy, drag-in or double-click action in M2 (tiles can be selected only; dragging starts in M3).

## 6. Copy actions (M3, M4)

| Request | Answer |
|---|---|
| `POST /api/browser/copy-in` `{ root, file, mode: ask \| use \| replace }` | `{ ok, status: copied \| same \| kept \| replaced \| inProject, file: "lib\Fence.cs", origin, png }`, `{ ok, conflict: true }`, or `{ ok: false, needProject }` (no project file) / 409 read-only |
| `POST /api/browser/save-to` `{ file, root, dir, name, mode: ask \| replace }` | `{ ok, status: saved, file, origin }` or `{ ok, conflict: true, status: same \| different }` |
| `POST /api/browser/update` `{ op: check, file, origin, root? }` | `{ ok, state: upToDate \| changed \| missing \| noRoot \| noLib, source, lib, sourceSha, libEdited, root, rootName }` |
| `POST /api/browser/update` `{ op: accept, file, origin, root?, expectSha, force }` | `{ ok, status: updated, origin }` (previous copy in `lib\.backup\`) |

Choices (unattended run, M3-M5):

16. Tile menu = Add to <assembly>, Copy path. "Show in folder" dropped (no such desktop-bridge operation; it would need a change in the desktop repo) and "Open as project item only" dropped (Import .cs lists only the project folder, so a lib-only copy would be hard to use).
17. Drop targets: the Workspace tree (assembly of the row under the pointer) and the drawing (current assembly). The drag carries its own type `application/x-sa-browser`, so OS file drops never trigger it.
18. "Use the existing copy" records `origin.sha` = the existing copy's SHA (Update then shows the library as changed). "Replace it" keeps a backup like Update does. All items on one `lib\` file share one origin.
19. Objects picked from the project root are used where they are (no copy, no origin).
20. Save to library: refused for an item without a `.cs` or with a drawing not yet saved in its `.cs`; the Replace question is a `confirm()` over the save dialog.
21. Update: Accept checks the library file is still the one shown (`expectSha`); long lines cut at 400 characters in the view; a change larger than 4 million line pairs shows as removed + added.
22. Ribbon tab Browser placed between Output and AI. Remove folder works on the root selected in the palette. Update from library = the selected item when it has an origin, else every item with one.
23. Settings › Browser folders applies each change at once (not on the dialog's Save), like the palette.
24. Version 0.15.0. `prompt-15.md` moved to `docs/prompts/`.

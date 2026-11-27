# Round 15: Browser palette (library of reusable subassemblies)

> How to use: tell Claude Code "Read CLAUDE.md and prompt-15.md, then do Milestone 0".
> One milestone at a time; stop after each so the user can check. Report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). The desktop app needs no code change; after this round the user runs `build-desktop.bat` to pick up the new palette.

## 0. Context

- Read `CLAUDE.md` first, then **`docs/ideas/IDEA#1.md` item 2 ("Browser") — it is decided; do not redesign it** — and `docs/architecture.md` (editions, UI static assets, `sa-edition-flags` skill), `docs/projects.md` (project folder, relative paths, Pack), `docs/screen.md` (palettes, dock).
- **Goal:** a dockable **Browser** palette that shows the folders the user chose (the open project, a personal library, a shared team folder) and lists the subassembly `.cs` files (+ thumbnail `.png` when one exists) in them. The user drags a file into the workspace; the app **copies** the `.cs` (+ `.png`) into the project's `lib\` and adds it to the assembly as if imported. The Browser only **lists** files; it never runs, imports or caches library code.
- **UI wireframe:** the Design canvas "SA Drawing Studio — UI wireframe" (claude.ai artifact `VnbRb3SGtinvM3HkKBzYNL`), artboard `Library.dc.html` ("Palette Browser", 320 × 820, dark). The user shares a screenshot if you need it; the layout is described in section 2.
- Rules from earlier rounds still apply: no behaviour change of existing features, no commit / push without permission, CRLF, localhost only, never touch the user's project files in tests, new UI text English through `t()` **in both tables (EN and TH)** (round 14 rule, `docs/i18n.md`).

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | Name: **Browser** (palette and ribbon tab). Looks like Civil 3D's Content Browser / QGIS Browser (IDEA#1 item 2) |
| 2 | **Several roots, added by the user** (like QGIS Favorites), never the whole drive. The open project is a root automatically (it already contains `lib\`). Personal library and shared (UNC) folders are added in the app |
| 3 | An object = a **`.cs` file with its own class**, not merged into another `.cs`. A thumbnail is a `.png` with the same name beside it |
| 4 | Dragging into the project = **copy** `.cs` (+ `.png`) into `<project>\lib\` (the project then works without the library). **"Update from library"** shows the difference first; the user accepts |
| 5 | Roots are a **machine setting** (not in the project) |
| 6 | The Browser lists names and thumbnails only: no import, no running code, no cache of library data |
| 7 | Palette in the dock like the others (open / close from ribbon and View › Palettes) |

Defaults taken by the writer for things the user did not decide (M0 may ask; "as proposed" = accept): no default library root (empty state offers "Add folder…"); no thumbnail generation this round; the palette is read-only except the two copy actions; the same feature flag policy as the other palettes. See section 8.

### Current state (checked in code, after round 14)

| Item | What |
|---|---|
| `SA.Server/wwwroot/js/dock.js` | `PALETTES` list (`tree`, `scenarios`, `props`, `style`, `chat` (`needs: "ai"`), `code`, `msg`, `log`, `pts`, `logic`, `ai` (`needs: "mcp"`)); each palette's content lives in `#pal-src` in `index.html`; `palShown(id)` skips rendering while hidden; layout remembered per machine (`sa.layout`) |
| Ribbon | `js/commands.js` registry (`cs.import`, `asm.add`, `proj.*`, `settings`, …) + tab / panel table (~line 257); text through `t()` since round 14 (`cmd.<id>`, `cmd.<id>.tip`) |
| Features | `SaFeatures(Build, Ai, Mcp)` in `SA.Server/SaStudio.cs`; `needs` on commands and palettes; `js/edition.js`; skill `sa-edition-flags` |
| Server file listing | `GET /api/fs/list?path=` (`ProjectApi.cs:217`): drives + recent folders, or one folder's sub-folders and `*.assembly.json / *.style.json / *.cs / *.png / *.zip`. **Not suitable for the Browser as is** (any path on the machine; no counts; no root concept) |
| Machine settings | `SA.Engine/Build/MachineSettings.cs`: `CopyTo`, `C3dInstall`, `Recent`, `StartFolder`, `ClaudePath`, `SetupSeen`, `UiLang`; `GET/POST /api/settings` |
| `lib\` | `docs/projects.md`: "reserved for round 12 (objects copied from the library)"; `ProjectPack.cs:124` already packs `lib\`; **nothing copies into it yet** (M0 confirms) |
| Project file | items reference `.cs` by **relative path** (`ProjectFile.cs`: absolute paths are rejected); `cs.import` / `asm.add` add a file to the project / assembly |
| Thumbnails | `BuildEngine.cs:288-290` copies every `.png` beside a `.cs` as the Civil 3D tool icon, and `ProjectPack.cs:70` packs it. **A `.png` beside a `.cs` therefore is the tool icon**; its generation is round 17 / 18 (icon generator), **not this round** |
| Desktop bridge | `js/host.js` / `window.saHost.pickFolder(...)` exists (round 13); use it for "Add folder…" with the web folder dialog as fallback |

Files to read by topic: `js/dock.js`, `js/ribbon.js`, `js/commands.js`, `js/project.js` (open / import / add), `js/workspace.js` (drop targets, tree), `SA.Server/Projects/ProjectApi.cs`, `SA.Engine/Projects/ProjectFile.cs`, `SA.Engine/Build/MachineSettings.cs`, `SA.Server/Security/ApiGuard.cs`, `docs/security.md`, `docs/i18n.md`, `.claude/skills/sa-add-command`, `sa-edition-flags`.

## 1. Roots and server API

- **Roots** = `{ id, name, path, kind }` where `kind` is `project` (automatic, the open project's folder; not stored), `library` or `shared` (stored in machine settings `browserRoots`, max 20). Display name defaults to the folder name, editable. A root may be a UNC path. Removing a root **never deletes files** (confirm text says so).
- **Server API (all token-guarded `/api/*`, under feature `browser`):**
  - `GET /api/browser/roots` → stored roots + the project root of the calling tab; each with `exists` / `error`.
  - `POST /api/browser/roots` (add / rename / remove) → updates machine settings.
  - `GET /api/browser/list?root=<id>&dir=<relative>` → sub-folders (name, number of `.cs` files below it, cached for the request only) and the `.cs` files of that folder (name, size, mtime, `hasPng`).
  - `GET /api/browser/thumb?root=<id>&file=<relative .cs>` → the `.png` beside it, or 404. Served with the same security rules as images elsewhere.
  - `GET /api/browser/search?q=…` → file-name search over all roots (case-insensitive substring; recursive; skips `bin`, `obj`, `.git`, `node_modules`, `.backup`; cap 500 results; `truncated` flag).
  - `POST /api/browser/copy-in` (section 3), `POST /api/browser/save-to` and `POST /api/browser/update` (section 4).
- **The server never accepts a free path from the page for the Browser.** Every request names a root **id** and a path **relative to it**; the server resolves it, follows no link outside the root (resolve the real path and check it is still under the root), allows only the extensions `.cs` and `.png`, refuses `..`, drive letters, `:` and leading separators, and caps `.cs` at 5 MB. A root that is unreachable (offline share) returns an error row within **5 s** (timeout) and never blocks the page.
- Listing is lazy (one folder at a time); the page never loads a whole tree.
- Add to `docs/security.md` (Browser section): allow-list of roots, extensions, relative paths, UNC, timeouts.

## 2. The palette (UI)

Layout from the wireframe, top to bottom (all text via `t()`, EN + TH):

1. **Title bar** "Browser" (the dock's own tab / title; no extra close button needed).
2. **Toolbar:** Add folder (＋), Refresh (⟳), Collapse all (⊟), search box ("Search…"). Add folder uses `saHost.pickFolder` when present, else the existing web folder dialog.
3. **Tree** (about 40 % of the height, own scroll): roots as bold top-level nodes (`◆` project, `▣` library / shared), sub-folders below with the number of `.cs` files at the right; expand / collapse; selected row highlighted; root right-click menu: Rename, Refresh, Remove from Browser. The **project root** shows the project's own folders (including `lib\`).
4. **Path line** of the selected folder (relative path with the root name, e.g. `SA-Library\Fence`; full path as tooltip).
5. **Thumbnail grid** (2 columns, own scroll): for each `.cs` in the selected folder a tile: the `.png` when it exists (lazy-loaded), otherwise a dashed "No image" tile; the file name below. Empty folder: "No .cs files in this folder — choose a sub-folder above." Search results replace the grid with a flat list (name + folder).
6. **Footer hint:** "Drag into the workspace = copy .cs + .png into <project>\lib\" (project folder name from the open project; without a project: "Save the project first").

Behaviour: keyboard (arrows in the tree, Enter opens a folder, Esc clears search); the selection and expanded nodes are remembered per tab (like the tree palette); the palette follows the app's dark / light colours (no hard-coded colours; use the existing CSS variables); no layout shift while thumbnails load; works in a narrow palette (min width as other palettes, `DockLayout` minimum sizes).

## 3. Using an object (drag, double-click, menu) and the copy rule

- **Drop targets:** the workspace tree and the drawing area (same drop handling as an `.cs` import; M0 finds the exact target of `cs.import` / `asm.add`). **Double-click** a tile and the right-click menu **Add to assembly** do the same without dragging; the menu also has **Copy path**, **Show in folder** (desktop only via `saHost`; hidden elsewhere) and **Open as project item only** (copy into `lib\` without adding to an assembly) — M0 may drop the last two if the existing commands make them awkward.
- **No project open (scratch):** the copy has no `lib\` yet → a clear message "Save the project first" (never create files next to a scratch project).
- **Copy rule** (server, `copy-in`): copy `<root>\x\Fence.cs` and `Fence.png` (if any) into `<project>\lib\`.
  - Same file name, **identical content** (SHA-256) → reuse the existing copy, no write, no message.
  - Same file name, **different content** → ask once: Use the existing copy / Replace it / Cancel. Never overwrite silently; never rename the file or the class (class names must stay unique in the DLL; a clash is reported by the existing Build check).
  - Same **class name** already used by another project file → show the same warning the import flow gives today (reuse it).
  - Write atomically (temp file + move), CRLF as the source file has it; never touch the source.
- **Record the origin** so "Update from library" can work: on the project item add `origin: { root: "<root display name>", path: "<relative path>", sha: "<sha256 of the copied .cs>" }`. **No absolute path is ever written to the project file** (existing rule); roots are found again by name on another machine, or the user is asked to pick (the existing relink style). Old projects without `origin` keep working.
- The added subassembly joins the assembly the same way `asm.add` does today (point codes attach as usual).

## 4. Save to library and Update from library

- **Save to library…** (ribbon / right-click on an item with a file): the user picks a library or shared root and a sub-folder (a small tree picker, can create a sub-folder), and a file name (default = the `.cs` name); if the target exists: Replace / Cancel (with a compare hint: same / different content). Copies the `.cs` and the `.png` beside it. The open project's own copy gets `origin` pointing at the new library file.
- **Update from library…** (ribbon / right-click on an item with `origin`): for the selected item (or "all items with an origin"), compare the source's SHA-256 with `origin.sha` and with the current `lib\` copy:
  - source unchanged → "Already up to date".
  - source changed, `lib\` copy untouched → show a **diff** (unified text diff, read-only, scrollable, added / removed lines coloured, English text) with **Accept** / **Skip** per file.
  - **`lib\` copy was edited locally** (its hash differs from `origin.sha`) → the dialog says so and requires an explicit "Replace my changes" choice.
  - Accept = replace the `lib\` file (and `.png`), update `origin.sha`, **keep the previous version** in `lib\.backup\<name>.<yyyyMMdd-HHmmss>.cs` (never packed, never built; the Browser skips `.backup`).
  - Source missing / root not found → a clear message with a Locate… button (pick the root again).
- Nothing is changed in the library by "Update"; the library is only written by "Save to library".

## 5. Ribbon tab, settings, edition

- **Ribbon tab "Browser"** (IDEA#1: tab and palette share the name). Panels: **Palette** (Open Browser = toggles the palette), **Folders** (Add folder…, Remove folder, Refresh), **Library** (Save to library…, Update from library…). Commands follow `sa-add-command` (ids `browser.open`, `browser.addRoot`, `browser.removeRoot`, `browser.refresh`, `browser.saveTo`, `browser.update`; `needs`: the project for Save / Update). Also View › Palettes lists the Browser.
- **Settings dialog:** a "Browser folders" list (name, path, remove, add) that edits the same machine setting.
- **Edition:** add feature `browser` to `SaFeatures` (default **on** in both editions: it lists local folders through the server, which works in the desktop app and the localhost web app; the public web edition will need another storage layer later — write this in `docs/architecture.md`). Follow `sa-edition-flags` (flag, `needs: "browser"`, `/api/info`, tests for off). `Features` override in tests only.

## 6. Tests

- **C# (`SA.Tests`, temp folders only):** root allow-list: `..`, absolute path, `C:\`, UNC trick, `:` stream names, extension other than `.cs` / `.png`, a link that points outside the root (skip if the OS refuses to create it), a root that disappears; list counts; search cap and skipped folders; copy-in: identical → no write, different → conflict result, atomic write, `.png` copied, source untouched, `origin` recorded and **relative**, scratch project refused; update: unchanged / changed / locally edited / source missing; `lib\.backup` created and ignored by the Browser, Pack and Build; settings roots saved / invalid ones ignored; feature off → 404.
- **JS (`SA.Tests/js/browser.test.js`):** tree model (expand, counts, select), tile list, search flattening, drop → command mapping, conflict flow, diff rendering helper, `t()` keys exist in EN and TH (the round-14 lint must stay green).
- All existing suites keep passing (`test-all.bat`).
- **Manual checklist** `tests-manual/round15-checklist.md` (the user runs it, ~15 min; create the folder if it is not there): add a personal library and a shared folder; browse; search; drag an object into a saved project and see `lib\`; drag the same again (no prompt); change the library file and "Update" (diff, backup); edit the `lib\` copy and update again (warning); remove a root; close and reopen the app (roots remembered); the palette in a narrow dock and floating; Thai and English; desktop app after `build-desktop.bat`.
- **Civil 3D check** `tests-civil3d/round15-checklist.md` (the user runs it; short): Build a project that contains an object from `lib\`; the DLL loads and the object draws; the `.png` becomes the tool icon only if present. Claude Code never opens Civil 3D.

## 7. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Inventory: what `cs.import` / `asm.add` do exactly (and what a drop onto the workspace does today); whether anything already copies into `lib\` (the round-8 note); the project item shape and where `origin` fits (check `Items`, `ProjectFile.cs`, the relative-path validator); how dock palettes are registered; thumbnails vs Build icon behaviour (size, name rules) so a thumbnail never breaks Build. Write `docs/prompts/prompt-15-design.md`. Questions (10) | Read the design doc; answer the questions |
| 1 | Server: roots in machine settings, `/api/browser/roots|list|thumb|search`, feature flag `browser`, security rules, C# tests, `docs/security.md` | Tests green; (no UI yet) |
| 2 | Palette UI: dock registration, toolbar, tree, path line, thumbnail grid, search, empty states, EN + TH strings, JS tests | Add a folder, browse, search; nothing is copied yet |
| 3 | Using an object: drag / double-click / menu, `copy-in` with the collision rule, `origin`, scratch-project message, tests | Drag an object into a saved project: `lib\` has the files, the assembly has the subassembly, Build works |
| 4 | Save to library, Update from library (diff dialog, backup), tests | The full round trip with a changed library file |
| 5 | Ribbon tab and commands, Settings list, `docs/` (screen, projects, i18n, architecture, security, a short `docs/browser.md`), `CLAUDE.md` status, both checklists, version bump, ask permission to commit (do not commit) | Run the two checklists; `build-desktop.bat` then open the desktop app |

Restart notes: JS-only changes need Ctrl+F5; C# changes need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 8. Questions for the user in M0 (proposed default — "ตามที่เสนอ" is fine)

1. A ribbon tab **Browser** with three panels, as in IDEA#1 (the palette is also in View › Palettes).
2. **No default library root**; an empty state with "Add folder…". (Alternative: create `Documents\SA-Library` on first use — not proposed.)
3. **No thumbnail generation** this round: tiles show an existing `.png` or a "No image" tile; generation belongs to the icon generator (round 18) because a `.png` beside a `.cs` is also the Civil 3D tool icon.
4. Collision when copying: identical → reuse silently; different → Use existing / Replace / Cancel (never rename).
5. Update from library: unified diff, per-file Accept / Skip, previous version kept in `lib\.backup\`.
6. Origin stored on the project item as `origin { root name, relative path, sha }`; no absolute paths.
7. The Browser is **read-only** apart from the two copy actions: no delete, rename or move of library files from the palette (the user uses Explorer).
8. Search: file-name substring across all roots, recursive, cap 500, folders `bin obj .git node_modules .backup` skipped.
9. Unreachable network folder: error row after 5 s, the palette stays usable.
10. Feature flag `browser` **on in both editions** for now (public web later needs another storage layer; noted in `docs/architecture.md`).

## 9. Not in this round

Thumbnail / icon generation (icon generator round), online or community library (IDEA#1 2.1), editing, deleting or renaming library files, library metadata (description, author, version tags), cloud or public-web storage, installer / signing (the installer round), any change to Build behaviour, the Reference / underlay tab (next round).

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, spec changes through the Logic API, no fake API in the shim, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

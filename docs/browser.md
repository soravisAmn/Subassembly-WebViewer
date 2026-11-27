# Browser palette (round 15)

A library of reusable subassemblies, like Civil 3D's Content Browser / QGIS Browser (decided in `docs/ideas/IDEA#1.md` item 2). Design: `docs/prompts/prompt-15-design.md`; prompt: `docs/prompts/prompt-15.md`.

## What it shows

- **Roots** (top of the tree): ◆ the open project's folder (automatic, not stored; none for a scratch tab), ▣ library and shared folders the user added (machine setting `browserRoots` in `settings.json`, at most 20; a `\\server\share\…` folder is "shared", any other "library"). Never a whole drive.
- A tree of sub-folders with the number of `.cs` files below each one; the path line of the selected folder; a 2-column grid of its `.cs` files with the `.png` of the same name as thumbnail (else "No image").
- Search box: `.cs` file names (2+ characters, case-insensitive substring) in every root, at most 500 results.
- Skipped everywhere: hidden / system entries, names starting with `.`, and `bin`, `obj`, `.git`, `node_modules`, `.backup`.
- An unreachable folder (offline share) shows "not reachable" after at most 5 s; the palette stays usable.
- The palette only **lists** files. It never runs, imports or caches library code. It never deletes, renames or moves library files (use Explorer).

## Using an object

- **Drag** a tile onto the Workspace tree (the assembly of the row under the pointer) or onto the drawing (current assembly), **double-click** it, or right-click › **Add to <assembly>**.
- The `.cs` (+ `.png`) is **copied** into `<project>\lib\` and added to the assembly like Import .cs (point codes attach as usual). The project then works without the library.
  - Same name, identical content (SHA-256): the existing copy is used, nothing is written, no message.
  - Same name, different content: **Use the existing copy / Replace it / Cancel**. Never renamed. Replace keeps the old copy in `lib\.backup\`.
  - A class name used by another file: reported by the usual duplicate marks and the Build check (as for Import .cs).
  - An object of the project itself (project root) is used where it is.
- Refused with a message: no project file yet ("Save the project first"; nothing is created next to a scratch project), a read-only tab, Edit mode.
- The item records `origin: { root: <folder display name>, path: <path relative to that folder>, sha: <SHA-256 of the copied file> }`. No absolute path is written. On another PC the root is found again by its **name**, or picked with Locate… in Update.

## Save to library / Update from library

- **Save to library…** (Browser tab, or right-click an item): pick a library / shared folder, a sub-folder (New folder… creates one on Save) and a file name. An existing file asks first (same / different content). Copies the `.cs` and its `.png`; the project's items on that file get the new `origin`. The drawing must be saved in its `.cs` first.
- **Update from library…** (Browser tab: the selected item, or every item with an origin; right-click an item): one section per `lib\` file.
  - library unchanged: "Already up to date";
  - library changed: unified diff (− the project's copy, + library; long lines cut at 400 characters), **Accept** / **Skip**;
  - the `lib\` copy was edited after it was copied: a warning and **Replace my changes** instead of Accept;
  - library file missing or folder name unknown: a message and **Locate…** (pick a Browser folder; the origin's root name follows it).
  - Accept replaces the `lib\` file (and `.png`), keeps the previous version in `lib\.backup\<name>.<yyyyMMdd-HHmmss>.cs`, updates `origin.sha`, and redraws the items. Update never writes the library.
- `lib\.backup\` is never packed, never built, never listed by the Browser.

## Ribbon, settings, edition

- Ribbon tab **Browser**: Palette (Open Browser), Folders (Add folder…, Remove folder, Refresh), Library (Save to library…, Update from library…). View › Palettes › Browser toggles the palette too.
- File › Settings… › **Browser folders**: rename, remove (files are kept), add. Saved at once.
- Feature flag `browser`, **on in both editions** (desktop and the localhost web app). A public web edition needs another storage layer for libraries (`docs/architecture.md`).
- Security rules (root allow-list, relative paths only, extensions, links, timeouts): `docs/security.md` "Browser".

## Code

| Part | File |
|---|---|
| Path rules, list, search, thumbnails | `SA.Engine/Projects/Browser.cs` |
| Copy-in, Save to, Update (check / accept), origin | `SA.Engine/Projects/BrowserCopy.cs` |
| Endpoints `/api/browser/*` | `SA.Server/Projects/BrowserApi.cs` |
| Palette, dialogs, diff, drop targets | `SA.Server/wwwroot/js/browser.js` (`BrowserModel` = pure part, node tests) |
| Tests | `SA.Tests/BrowserTests.cs`, `SA.Tests/js/browser.test.js` |

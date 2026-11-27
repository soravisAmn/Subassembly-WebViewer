# Security of the local server (round 11)

The viewer runs C# that is sent to it and reads / writes files on this PC, so only this app's own page may call it.
Code: `SA.Server/Security/ApiGuard.cs` (server), `api()` in `SA.Server/wwwroot/js/core.js` (page). Design: `docs/prompts/prompt-11-design.md`.

## Rules (every request)

| Check | Applies to | Refused with |
|---|---|---|
| `Host` is loopback (`localhost`, `127.0.0.1`, `[::1]`) | every request (blocks DNS rebinding) | 403 `Forbidden origin` |
| `Origin`, when present, is this app (loopback host, same port) | every request (blocks other web pages in the same browser) | 403 `Forbidden origin` |
| header `X-SA-Token` = the token of this server start | every `/api/*` request, GET included | 403 `{ ok: false, tokenStale: true }` |

- The token is 256 random bits (`RandomNumberGenerator`), new at each server start, compared in fixed time, never logged.
- It reaches the page only inside `index.html`: the server serves `/` and `/index.html` itself and adds `<meta name="sa-token" content="…">` right after `<head>` (`Cache-Control: no-store`). No CORS header is ever sent, so another origin cannot read the page or any answer.
- Round 12: right after it comes `<meta name="sa-edition" content="…">` (edition, features, version, product; not secret, same fields as `/api/info`). In the web edition `/api/build/*`, `/api/ai/*`, `/mcp` and `/mcp-page` are not mapped (404), and their services are never started.
- Static files (`js/`, `css/`, `lib/`) need no token.
- `/mcp` (Claude Code, Claude Desktop bridge) and `/mcp-page` (the page's WebSocket) need no token: MCP clients send no `Origin`, and browsers always send one on cross-origin requests and WebSockets, so the Host / Origin check is enough there (round 6 guard, `McpSetup.Allowed`).

## Page

- `api(url, opts)` is the only function that sends to `/api`; it adds `X-SA-Token`. The `window.fetch` wrapper in `core.js` sends every `/api/` URL through it (and adds `X-SA-Project`, round 8), so `fetch("/api/…")` in any file is covered. `rawFetch` is used only inside `core.js`; `sendBeacon` is not used (it cannot send headers: the last auto-save on closing the page is a `keepalive` fetch).
- Server restarted while a tab is open → the tab's token is old → the first `/api` answer is 403 `tokenStale` → the status bar shows "The server was restarted. Reload the page (F5)." until the page is reloaded. The workspace lives in browser storage, so a reload loses nothing.
- Text goes through `t()` of `js/i18n.js` (English, round 11 rule).

## Chat output (round 16b)

Claude's answer text is **untrusted data** (it can repeat anything from a file, an attachment or a web page it read).

- markdown-it parses with `html: false`, `linkify: false`; `js/mdrender.js` builds the HTML **from the tokens with an allow-list**. Tags: `p br h1-h4 strong em del code pre ul ol li blockquote hr a table thead tbody tr th td`, plus our own `div` / `span` / `button` wrappers. Attributes: `href` / `title` / `rel` / `target` / `data-md` on links, `start` (integer) on `ol`, our own `class` names (`md-*`), `type` / `data-md` on our buttons. **Every text is escaped**; a token type the renderer does not know renders its text only. No DOM sanitizer is involved, so the rule is tested in node.
- Never produced: `script`, `style` attributes or tags, `id`, event handlers, `img`, `iframe`, `svg`, `form`, `input`, a class taken from the text. The code-block language is escaped text, never a class.
- Links: `http:` / `https:` with a host only (`MdRender.safeUrl`); `javascript:`, `data:`, `file:`, `vbscript:`, `mailto:`, relative and `//host` links stay text. A click (also middle click) is intercepted and checked again: desktop app `saHost.openExternal(url)`, browser `window.open(url, "_blank", "noopener")`; `rel="noopener noreferrer"`; the tooltip is the real URL. Links cannot be dragged out.
- Images are never loaded (no request from model text): alt text + the address as a normal link.
- Limits: 200 000 characters (plain text above), 200 rows / 30 columns per table, nesting depth 40.
- Tests: `SA.Tests/js/mdrender.test.js` (attack list: script, handlers, iframe / svg, every bad scheme incl. mixed case, entities and tabs, images, HTML in link text, quotes in titles, style, anchors in table cells, reference links, emphasis / nesting / list / bracket bombs, 1 MB line, 500-row table; every streaming prefix).

## Desktop bridge (round 13)

The desktop app **Subassembly Drawer** (`..\Subassembly-Drawer`) runs this server in its own process on `http://127.0.0.1:<port>` (5151, else random; IPv4 loopback only) and shows the page in WebView2. The page and the shell talk through `chrome.webview` messages (`js/host.js` on the page side, `SA.Desktop/Logic/HostMessages.cs` in the shell):

- **Exists only in the shell.** `window.saHost` is created only when the shell's document script set `window.__saShell` (frozen, before any page script) **and** `chrome.webview` exists. In a browser, the web app or any other WebView2 app, `SaHost.present` is false and the page does exactly what it did before. Native dialogs are used only when the server also says `host.nativeDialogs = true` (`SaStudioOptions.NativeDialogs`, set by the desktop host; never true in the web edition).
- **Same origin only.** The shell ignores every message whose source is not the app's own origin (`http`, `127.0.0.1` / `localhost`, the server's port) and only navigates the window inside that origin; other links open in the default browser (`http`, `https`, `mailto` only).
- **Fixed list of operations, checked arguments.** `newWindow`, `devtools`, `error` (page error text → log, cut to 300 characters), `openExternal` (web links only), and calls `pickFolder`, `openFile`, `saveFile`, `copyText`. Titles ≤ 200 characters, names ≤ 255 and valid file names, extensions `.xxx` (≤ 5), text ≤ 100 000; a start folder must be a local fully qualified path (network `\\server` paths are dropped, so page data never makes Windows contact a share). An unknown operation or a bad argument gets an error reply and the page uses its web dialog.
- **Not a new way to write files.** A dialog only returns the path the user picked to the page; the page sends it to the server as before, and **the server still validates every path** (project files, `.style.json`, the project folder, the Pack zip). The shell never reads or writes the chosen file. `copyText` only sets the clipboard.
- `GET /api/setup/check` (token-guarded, build feature only) reports Civil 3D / SDK / Claude Code **state and version** only (never Claude Code's message or plan, which can name the account). ไฟล์ › Copy diagnostics is built by the shell (`Logic/Diagnostics.cs`): the Windows user name, the PC name, long hex strings (tokens), e-mail addresses and `sk-ant-` keys are replaced before the text reaches the clipboard; no chat text or file contents are in it.
- The shell reads the page token in-process only to release a window's project handle on close and to read the setup check for diagnostics; it is never logged. The log has file names, never full paths of projects, file contents or chat text.

## Browser (round 15)

The Browser palette lists library folders (`/api/browser/*`, feature `browser`; code `SA.Engine/Projects/Browser.cs`, `SA.Server/Projects/BrowserApi.cs`). It must not become a way to read any file on the machine:

- **Allow-list of roots.** Only folders the user added (machine setting `browserRoots`, max 20, `POST /api/browser/roots`) and the open project's folder (id `project`, from the tab's project handle, never stored). Adding needs a fully-qualified existing folder; a whole drive (`C:\`) is refused. Removing a root never deletes files. Bad entries in a hand-edited `settings.json` are dropped when read.
- **No free paths.** After a root is added, every request names a root **id** and a path **relative** to it. Refused: `..`, `.` and names starting with `.`, a leading `\` or `/` (UNC tricks), `:` anywhere (drive letters, NTFS streams), device names (`CON`, `NUL`, …), names ending in a dot or space, invalid file-name characters. The resolved path must be inside the root, and every existing folder on the way (and the file) is checked for a symbolic link / junction whose target leaves the root.
- **Extensions.** Only folders, `.cs` (listed; max 5 MB when read in M3) and `.png` (thumbnail: max 5 MB and must start with the PNG signature; served as `image/png`, `nosniff`, `no-store`). Hidden / system entries and `bin`, `obj`, `.git`, `node_modules`, `.backup` are never listed, counted or searched; search and counts do not follow links.
- **UNC / offline shares.** Every file-system call has a 5 s limit (`BrowserFs.Timeout`); a timeout is an error row, never a blocked page. Folder counts have a 2 s budget per request (count `null` after it), search a 10 s budget and a cap of 500 results (`truncated`).
- **Writes (M3 / M4), the only ones:** `copy-in` writes `<project>\lib\` of a saved, writable project (never next to a scratch project); `save-to` writes a stored library / shared root (not the project root); `update` (accept) writes the `lib\` copy of a writable project. Same path rules; byte copies written atomically (temp file + move); the source is never changed; old versions go to `lib\.backup\`; a different existing file is never overwritten without the user's choice. `origin` in the project file holds a root **name** and a **relative** path only (absolute or bad ones are refused on save, dropped on open). Token and Origin rules as for every `/api`; thumbnails are fetched with the token header and shown as blob URLs (no token in a URL).

## Underlay (round 16)

Reference images pinned behind the drawing (`/api/underlay/*`, feature `underlay`; code `SA.Engine/Projects/Underlay.cs`, `SA.Server/Projects/UnderlayApi.cs`; `docs/underlay.md`). The image endpoint must not become a way to read any file:

- **Registered images only.** Each project handle keeps the images it may serve (`ctx.Underlays`, id → full path), filled from the `underlays` of the project file when it opens or is saved, and by `attach` / `paste` / `register`. `GET /api/underlay/image?id=` takes an **id** (letters, digits, `_`, `-`), never a path; an unknown id is 404. Ids of an earlier handle are gone after the project is opened again.
- **Where a path may come from.** `attach` takes a full path the user picked in a file dialog (web or native), like Open project. `register` (after a server restart) takes a **relative** path resolved like a `.cs`: inside the project folder, or a file the project file names (`..` allowed only then). Absolute paths are never written into a project file (`Validate` refuses them on save).
- **Extensions and size.** `.png .jpg .jpeg .webp .bmp` only; at most 50 MB; on attach / paste the first bytes must be a PNG / JPEG / WEBP / BMP signature (a text file renamed `.png` is refused). Served with the content type of its extension, `nosniff`, `no-store`.
- **Writes, the only ones:** `paste` writes a new `<project>\underlay\pasted-yyyyMMdd-HHmmss[-n].png|.jpg` (never overwrites; the body must be `image/png` or `image/jpeg` and match its signature); `attach` of a file on another drive copies it into `<project>\underlay\` (never overwrites). Both need a saved, writable project (scratch = `needProject`). Remove never deletes a file.
- **Page side.** Images are fetched with the token header and shown as blob URLs (no token in a URL). Nothing about an image goes into the `.cs`, Build, `.atc` or MCP `sa_get_spec`.

## Checking by hand

```powershell
curl.exe -i -X POST http://localhost:5050/api/save
```
→ `403` with `tokenStale`. The page itself keeps working; Claude Code still connects to `http://localhost:5050/mcp`.

Tests: `SA.Tests/SecurityTests.cs`, `SA.Tests/js/security.test.js` ([testing.md](testing.md)).

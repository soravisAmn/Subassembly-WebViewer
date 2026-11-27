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

## Desktop bridge (round 13)

The desktop app **Subassembly Drawer** (`..\Subassembly-Drawer`) runs this server in its own process on `http://127.0.0.1:<port>` (5151, else random; IPv4 loopback only) and shows the page in WebView2. The page and the shell talk through `chrome.webview` messages (`js/host.js` on the page side, `SA.Desktop/Logic/HostMessages.cs` in the shell):

- **Exists only in the shell.** `window.saHost` is created only when the shell's document script set `window.__saShell` (frozen, before any page script) **and** `chrome.webview` exists. In a browser, the web app or any other WebView2 app, `SaHost.present` is false and the page does exactly what it did before. Native dialogs are used only when the server also says `host.nativeDialogs = true` (`SaStudioOptions.NativeDialogs`, set by the desktop host; never true in the web edition).
- **Same origin only.** The shell ignores every message whose source is not the app's own origin (`http`, `127.0.0.1` / `localhost`, the server's port) and only navigates the window inside that origin; other links open in the default browser (`http`, `https`, `mailto` only).
- **Fixed list of operations, checked arguments.** `newWindow`, `devtools`, `error` (page error text → log, cut to 300 characters), `openExternal` (web links only), and calls `pickFolder`, `openFile`, `saveFile`, `copyText`. Titles ≤ 200 characters, names ≤ 255 and valid file names, extensions `.xxx` (≤ 5), text ≤ 100 000; a start folder must be a local fully qualified path (network `\\server` paths are dropped, so page data never makes Windows contact a share). An unknown operation or a bad argument gets an error reply and the page uses its web dialog.
- **Not a new way to write files.** A dialog only returns the path the user picked to the page; the page sends it to the server as before, and **the server still validates every path** (project files, `.style.json`, the project folder, the Pack zip). The shell never reads or writes the chosen file. `copyText` only sets the clipboard.
- `GET /api/setup/check` (token-guarded, build feature only) reports Civil 3D / SDK / Claude Code **state and version** only (never Claude Code's message or plan, which can name the account). ไฟล์ › Copy diagnostics is built by the shell (`Logic/Diagnostics.cs`): the Windows user name, the PC name, long hex strings (tokens), e-mail addresses and `sk-ant-` keys are replaced before the text reaches the clipboard; no chat text or file contents are in it.
- The shell reads the page token in-process only to release a window's project handle on close and to read the setup check for diagnostics; it is never logged. The log has file names, never full paths of projects, file contents or chat text.

## Checking by hand

```powershell
curl.exe -i -X POST http://localhost:5050/api/save
```
→ `403` with `tokenStale`. The page itself keeps working; Claude Code still connects to `http://localhost:5050/mcp`.

Tests: `SA.Tests/SecurityTests.cs`, `SA.Tests/js/security.test.js` ([testing.md](testing.md)).

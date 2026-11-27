# Round 16b design: Markdown in the AI chat + Ctrl+S saves the project

Written in M0 (unattended run, 2026-11-28). Prompt: `prompt-16b.md` (moves to `docs/prompts/` in M3).
The user did not answer the M0 questions in this run: every question takes the proposed default (section 1).
Choices made without asking are in section 3; differences from the prompt are marked **(changed)**.

## 1. M0 questions: decisions (all = proposed default)

| # | Decision |
|---|---|
| 1 | **markdown-it 15.0.3** vendored in `wwwroot/lib/markdown/` (`markdown-it.min.js`, `LICENSE`, `VERSION`), `html: false`, `linkify: false`, `typographer: false`; HTML built from the tokens with an allow-list in `js/mdrender.js` (no DOM sanitizer, no DOMPurify) |
| 2 | Images never rendered: `![alt](url)` = the alt text followed by the URL as a normal safe link (http / https only) |
| 3 | Links: `http:` / `https:` only (no `mailto:`); opened outside the app; `title` = the real URL |
| 4 | Only assistant messages are rendered; the user's messages stay plain (line breaks kept); the stored text stays raw |
| 5 | `Ctrl+S` in a scratch project: nothing extra, a short notice "Project not saved yet: use File › Save project as…" |
| 6 | **Copy table** = tab-separated text (one line per row) |
| 7 | One sentence about Markdown added to the chat system prompt |
| 8 | `Ctrl+Shift+S` = Save project as… (the key is free: checked in the registry and `main.js`) |

## 2. Inventory (code after round 16)

### 2.1 Chat
- `js/chat.js`: `ChatCore` (pure, node-tested by `SA.Tests/js/chat.test.js`) + `Chat` (browser part, only when the edition has `ai`).
- Message model: `{ id, role: user | assistant | note, text, t, tools[], proposals[], attachments?, error?, note?, pending?, local? }`. Streamed SSE events (`text`, `tool`, `proposal`, `note`, `error`, `done`) go through `ChatCore.reduce()`; `dispatch()` calls `render()` after **every** event.
- `render()` rebuilds the whole `#chat-list` with `innerHTML` each time. Assistant text already goes through a tiny `ChatCore.md()` (escape first; code fences, inline code, `**bold**`, simple lists, paragraphs). No tables, headings, links. It is covered by `chat.test.js` (exact HTML).
- Message menu `⋯` (`.chat-more` / `.chat-menu-pop`): only "Delete message" today. **(changed)** The prompt says the menu "keeps copying the raw Markdown": there is no copy item yet, so M2 adds **Copy text** (raw text) to it.
- Auto-scroll: `stuckBottom` (list scroll handler, 30 px).
- CSS: `css/app.css` "Chat palette" block (`.chat-body p / ul / ol / code / pre`). Colours via `--grid`, `--line`, `--ink`, `--muted`, `--accent-soft`, `--panel`, `--paper`.
- History: `{name}.chat.json` stores `text` raw (`ChatCore.toHistory`): unchanged.
- System prompt: `SA.Server/Ai/ClaudeCodeProvider.cs` `SystemPrompt()` (lines joined with `\n`, written to a temp file and passed with `--append-system-prompt-file`). Attachments use separate lines of the same array; one more line does not touch that flow. Test: `SA.Tests/AiTests.cs`.
- Host bridge: `window.saHost.copyText(text)` and `saHost.openExternal(url)` exist only in the desktop shell; `SaHost.present` tells. Elsewhere: `navigator.clipboard.writeText`, `window.open(url, "_blank", "noopener")`. The shell's `NewWindowRequested` also sends http(s) to the default browser.

### 2.2 Ctrl+S
- `js/main.js` keydown, before the input-field early return: `mod && !shift && !alt && key s` → `preventDefault()`, then (1) Edit mode and focus not in a hand-written code editor → `saveDrawing(editItem())`; (2) outside Edit, no code editor focus, selected item dirty (●) and savable → `saveDrawing(selItem())`; (3) else code panel open → `saveNow()`.
- `saveDrawing()` (`ui.js`) is async, may prompt / confirm, ends with `setStatus("ok", "Saved …")`. It may change `it.file` (a new file), which makes the project dirty. So the project step is decided **after** the file step has finished.
- `saveNow()` (`editor.js`) saves the code panel (or downloads a memory doc, or saves a generated doc as the drawing).
- `saveProject()` (`project.js`): read-only → alert; no path → Save as dialog. So Ctrl+S must check "has file" and "read-only" itself before calling it, to avoid the dialog / alert (decision 5).
- `projDirty()` + `WS().path` + `Proj.readOnly` give the inputs; the header shows `*` with `(allItems().length || WS().path) && projDirty()` (same rule reused).
- Registry: `proj.save` has no `keys` / `shortcut`; `finish.save` has `shortcut: "Ctrl+S"` without `keys` (handled in `main.js`). `ctrl+shift+s` is used by no command and not in `main.js`. The test "no key belongs to two commands" checks `keys` only, so `proj.save` may show `shortcut: "Ctrl+S"` without `keys`.
- Banner: `flashBanner(text)` (`history.js`, 1.5 s) over `showBanner()`; status line `setStatus(kind, text)`.

### 2.3 Desktop shell (read-only look at `D:\test_cad\Subassembly-Drawer`)
- `SA.Desktop/BrowserForm.cs`: `AreBrowserAcceleratorKeysEnabled = false`. With this setting WebView2 does not run the browser's own action for accelerator keys but **still delivers the keydown to the page**. No `KeyPreview`, `ProcessCmdKey` or `AcceleratorKeyPressed` handler in the shell.
- `SA.Desktop/HostScript.cs`: a capture-phase keydown that stops only F12 and Ctrl+Shift+I / J / C (DevTools).
- **Finding:** the shell does not swallow `Ctrl+S` (nor `Ctrl+Shift+S`). The likely reason the user saw "nothing happens": before this round `Ctrl+S` never saves the project and gives no feedback when there is nothing to save outside Edit mode (rules 1–3 all false). Other possible causes to check by hand: (a) keyboard focus outside the WebView after a native dialog (click into the page first); (b) a stale copy: `publish\SubassemblyDrawer\wwwroot` is an older Thai UI (27 Nov) — `run-drawer.bat` uses `SA.Desktop\bin\Debug`, not `publish\`. No change to the Drawer repo is needed for Ctrl+S.

### 2.4 Third-party notices
- None in the repo (`docs/third-party.md` does not exist). `lib/dockview/LICENCE.md` (MIT) and `lib/tabler/LICENSE` (MIT) are next to the files. M1 creates `docs/third-party.md` listing dockview, tabler icons, markdown-it.

## 3. Choices made without asking

- **Renderer module** `js/mdrender.js` = `MdRender` with `render(text, opts) -> html`, `tableTsv(rows)`, `safeUrl(url)`, `LIMITS`. It takes the markdown-it constructor from `window.markdownit` (browser) or `require("../lib/markdown/markdown-it.min.js")` (node). Text for notes / buttons comes from `opts.tr` (the page's `t`), so the module has no UI strings of its own.
- markdown-it rules: `default` preset; `html: false`; `linkify: false`; `typographer: false`; `breaks: true` (a single newline = `<br>`, as the old renderer and as chat users expect). Footnotes / math are not plugins we load, so they stay text.
- **Token allow-list renderer:** every token type the renderer knows produces fixed markup; text content is always escaped; an unknown token type renders its `content` escaped (never its markup). `html_block` / `html_inline` cannot appear (`html: false`), but if they do they are escaped text.
- Headings: `#` → `h1`… `####` → `h4`; `#####` / `######` → `h4`. CSS keeps all of them ≤ 14 px.
- Code fences: `<div class="md-code"><div class="md-code-head"><span>lang</span><button data-md="copy-code">Copy</button></div><pre><code>…</code></pre></div>`. The language label is escaped and cut to 20 characters; it never becomes a class.
- Tables: `<div class="md-table"><div class="md-table-head"><button data-md="copy-table">Copy table</button></div><div class="md-scroll"><table>…</table></div></div>`; alignment as our own classes `md-l / md-c / md-r` (not the `style` that markdown-it puts in `attrs`).
- Links: `<a href="…" title="…" rel="noopener noreferrer" target="_blank" data-md="link">`. Text of a bad link = its text, plain.
- Images: `alt` text then ` (` link `)` when the URL is http(s), else the alt text only.
- Limits: over 200 KB (UTF-16 length × 2 is not used; the limit is on `text.length` > 200 000 characters) → `<p class="md-note">…</p><pre class="md-raw">text</pre>`. Table over 200 body rows or 30 columns → first 200 rows / 30 columns + a note with a **Show raw text** button; the button switches that message to the raw text (in memory, not saved).
- Streaming: `dispatch()` keeps rendering immediately for every event except `text`; `text` events schedule one render after ≤ 100 ms. `render()` keeps the horizontal scroll of each `.md-scroll` / `pre` by its index inside its message and restores it after the rebuild.
- Each message body caches its HTML by text (`Map` id → { text, html }) so finished messages are not re-parsed on every streamed chunk.
- `ChatCore.md()` (old simple renderer) stays as the fallback when `MdRender` is missing (node tests of `chat.test.js` keep passing unchanged).
- **Ctrl+S plan function** `SaveKey` in `js/savekey.js` (pure): `fileStep(s)` → `"drawing-edit" | "drawing-selected" | "code" | null` (rules 1–3 exactly as before) and `projectStep(s)` → `"project" | "scratch" | "readOnly" | null`; `plan(s)` combines both for tests. `main.js` runs the file step, awaits it, reads the state again, then the project step.
- Feedback: one `flashBanner` after all steps: "Saved: a.cs, SR03.assembly.json" (only what really got saved), plus the scratch / read-only notice when it applies, or "Nothing to save" when no step ran.
- `proj.save` gets `shortcut: "Ctrl+S"` (shown in its tip); `proj.saveAs` gets `shortcut: "Ctrl+Shift+S"`, `keys: ["ctrl+shift+s"]`; `main.js` runs it next to Ctrl+N (also while typing in a field). Both appear in the `?` table (General group).

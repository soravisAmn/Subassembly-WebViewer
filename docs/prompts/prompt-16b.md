# Round 16b: Markdown in the AI chat + Ctrl+S saves the project

> How to use: tell Claude Code "Read CLAUDE.md and prompt-16b.md, then do Milestone 0".
> One milestone at a time unless the user's message says otherwise; report to the user **in Thai, briefly** (what changed / how to check / what is not done).
> Work in **this repo** (`Subassembly-WebViewer`). The desktop app needs no code change here; after this round the user runs `build-desktop.bat`.

## 0. Context

Two small, separate parts in one round:

- **A. The AI chat shows Markdown properly.** Today the assistant's reply is shown as raw text: a table arrives as `| id | file |` lines (the user's screenshot of the `sa_status` table), headings show `##`, bold shows `**`. The chat should render tables, headings, bold / italic, lists, code, links.
- **B. `Ctrl+S` also saves the project file.** Today `Ctrl+S` saves the drawing's `.cs` or the code panel (`js/main.js:42-52`), but **never the project file** (`proj.save` has no key). The user expects one key to save what is modified.

Rules from earlier rounds still apply: no behaviour change of existing features, no commit / push without permission, CRLF, localhost only, never touch the user's project files in tests, new UI text English through `t()` in **both** tables (EN and TH, `docs/i18n.md`), docs / comments English.

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | Render the AI's replies as Markdown: **tables**, headings, bold / italic, lists, code (inline and blocks), links, quotes, rules |
| 2 | **Safe by construction:** the model's text is untrusted data. No raw HTML from it, no scripts, no remote images |
| 3 | Include `Ctrl+S` for the project in this round (the user asked) |

### Current state (checked in code, after round 16)

| Item | What |
|---|---|
| `js/chat.js` | builds the chat DOM (`render()`), messages from `ChatCore` (`js/chatcore.js` or similar; M0 finds it); **no Markdown handling** (grep found none); assistant text arrives streamed (SSE) and is shown as text |
| History | `{name}.chat.json` stores the **raw text**; Pack may include it (tick box). **Do not change the stored format** |
| `wwwroot/lib/` | vendored libraries (`dockview`, `tabler`), no CDN; the app must work offline (desktop app) |
| Link clicks | the desktop shell blocks navigation away from the app and opens external links in the default browser (round 13, `saHost.openExternal` / shell rule) |
| Clipboard | `saHost.copyText` in the desktop app (round 13), `navigator.clipboard` in a browser |
| `Ctrl+S` | `main.js:42-52`: in Edit mode saves the drawing (`saveDrawing(editItem())`); outside Edit, the selected drawn item's `.cs` if unsaved (●) and no code editor has focus; else the code panel (`saveNow()`); always `preventDefault()` |
| `proj.save` | `commands.js:63`: `run: () => saveProject()`, disabled with a reason when the tab is read-only; no `keys`, no `shortcut` |
| Project dirty marker | the header / tab title shows `*` while the project has unsaved changes (`docs/projects.md`) |
| Desktop app | the Drawer shell lives in the separate repo `D:\test_cad\Subassembly-Drawer` (not editable from here without the user's OK); it handles `Ctrl+N` itself |
| JS tests | plain node suites under `SA.Tests/js/` (`test-all.bat`); no browser in the suites |

Files to read by topic: `js/chat.js`, the chat core module it imports, `css/` chat rules, `docs/ai-chat.md`, `docs/security.md`, `docs/i18n.md`, `SA.Server/Ai/*` (the chat system prompt), `js/main.js` (keydown), `js/commands.js`, `js/project.js` (`saveProject`, dirty state), `js/host.js`.

## 1. Part A — Markdown in the chat

### Rendering

- **Supported:** paragraphs and line breaks, headings (levels 1–4, drawn small: no heading bigger than the chat's title), **bold**, *italic*, ~~strike~~, inline code, fenced code blocks (language label + **Copy** button), bullet / numbered / nested lists, block quotes, horizontal rules, links, **GFM tables** (header, alignment, inline formatting inside cells).
- **Not supported (shown as plain text):** raw HTML, footnotes, math, task-list checkboxes' interactivity.
- **Images:** never loaded (no network request from model text). `![alt](url)` renders as the alt text followed by the link text (a normal safe link).
- **Tables:** wrapped in a box that scrolls horizontally when wider than the palette (never widens the palette); compact cell padding; header row distinct; numbers keep their alignment; colours from the app's CSS variables (light, dark, alt themes). Long unbroken strings wrap (`overflow-wrap: anywhere`) outside tables and code.
- **Thai text and mixed Thai / English** render and wrap correctly.
- Only **assistant messages** are rendered as Markdown. The user's own messages stay exactly as typed (whitespace kept). Status lines (`Using sa_status` …), proposal chips, notes and dividers are unchanged.
- **Copy:** each code block has a **Copy** button (copies the code only); each table has a small **Copy table** control (tab-separated text, pastes into Excel as cells); the message's existing "More" menu keeps copying the **raw Markdown**. New UI text through `t()`.

### Security (the part that must not be wrong)

- Parse with a Markdown library with **HTML disabled**, and build the HTML **ourselves from the parsed tokens** with an allow-list (tags: `p br h1-h4 strong em del code pre ul ol li blockquote hr a table thead tbody tr th td span div` where `div` / `span` only for our own wrappers; attributes: `href` on `a`, `align` / class chosen by us on table cells, `data-` for our buttons). **All text is escaped.** Because it never goes through an HTML sanitizer, it is also testable in plain node (no DOM). (M0 may propose DOMPurify instead; the token allow-list is the default.)
- Links: only `http:` and `https:` (and `mailto:` if M0 wants it); anything else (`javascript:`, `data:`, `file:`, `vbscript:`, relative) is shown as plain text. `rel="noopener noreferrer"`; a click is **intercepted**: it opens through `saHost.openExternal(url)` in the desktop app and `window.open(url, "_blank", "noopener")` in a browser; the app page itself never navigates. The link shows its real URL as a tooltip so the text cannot hide the target (the displayed text is escaped plain text).
- No `style`, no `id`, no event-handler attributes, no `class` taken from model text (avoids DOM clobbering and CSS tricks); no `form`, `input`, `iframe`, `svg`, `img`.
- Limits: a message over 200 KB is shown as plain text with a note; a table over 200 rows or 30 columns is cut with "Show raw text" (keeps the page fast and safe from a pathological reply).
- **Tests with an attack list** (below) are mandatory; add the rule to `docs/security.md` ("Chat output").

### Streaming

- The reply arrives in pieces: re-render the accumulated text at most every ~100 ms (and once at the end).
- Incomplete constructs must not break the page: a table without its separator line stays plain text until the separator arrives; an unclosed code fence renders as an open code block; an unclosed `**` stays literal until closed.
- Keep the existing auto-scroll rule (stays at the bottom only if the user was at the bottom); do not reset the horizontal scroll of a table or a code block on each chunk; a text selection made while streaming may be lost (acceptable) but must never be lost after the reply ends.

### Library

- Vendor the library in `wwwroot/lib/markdown/` (exact version in the folder name or a `VERSION` file; licence file kept; no CDN; works offline). Proposed: **markdown-it** (MIT) with `html: false`, `linkify: false`, tables on. List it in the project's third-party notice (create `docs/third-party.md` if none exists; mention dockview and tabler there too if missing).
- The renderer is a small module `js/mdrender.js` with a pure function `renderMarkdown(text, opts) -> html string` (testable in node) and the DOM glue in `chat.js` (copy buttons, link clicks).

### The assistant's own text

- Add one short sentence to the chat system prompt (locate it in `SA.Server/Ai`): replies are shown as Markdown; use a table only for real tabular data, keep tables narrow (few columns, short cells), use plain sentences otherwise. M0 confirms where the prompt lives and that the change does not break the attachment flow.

## 2. Part B — `Ctrl+S` saves what is modified

Today's rules (keep them exactly as they are, they run first):
1. Edit mode (and the focus is not in a hand-written code editor) → save the drawing to its `.cs`.
2. Outside Edit, the selected drawn item is unsaved (●) and no code editor has focus → save its `.cs`.
3. Else, if the code panel is open → save the code panel.

**New:** after those steps, if the **project file is modified (`*`)**, the tab is **not read-only** and the project **has a file on disk**, also run the same code as **Save project** (`saveProject()`), so one key saves the `.cs` and the project. Details:
- **Scratch project** (no file yet): do nothing extra and show a short notice ("Project not saved yet: use File › Save project as…") — no surprise dialog. (M0 question 5.)
- **Read-only tab:** no project save; short notice as the menu does.
- **Feedback:** one short banner / status line naming what was saved ("Saved: pavement.cs, SR03.assembly.json"), using the existing banner mechanism; nothing when nothing was modified ("Nothing to save").
- **Ctrl+Shift+S** = **Save project as…** (`proj.saveAs`), if it is free in the registry (M0 checks collisions; if taken, skip and report).
- Show `Ctrl+S` as the shortcut in the **Save project** command tip / menu text (the registry `shortcut` field; keep the key handling in `main.js` so the existing order of checks is not disturbed); EN + TH text.
- Extract the decision into a **pure function** (inputs: editing, selected item dirty, code panel focus / open, project dirty, has file, read-only; output: the ordered list of save steps) so it is testable in node.
- **Desktop app check (read-only, no edits in the Drawer repo):** the user reports that `Ctrl+S` did not seem to work in the desktop app. In M0, find out whether the page's `keydown` receives `Ctrl+S` there (the Drawer folder is `D:\test_cad\Subassembly-Drawer`; if you cannot read it from this session, say so and give the user a 3-line manual test with DevTools `F12` + `document.addEventListener("keydown", e => console.log(e.key, e.ctrlKey))`). If the shell swallows the key (accelerator handling, a key filter), **report the exact place and the one-line fix** in the report for a separate Drawer session; do not edit the Drawer repo in this round. Add "Ctrl+S in the desktop app" to the manual checklist.

## 3. Tests

- **`SA.Tests/js/mdrender.test.js` (node, no DOM):**
  - rendering: table with alignment, table with inline code / bold in cells, header-only table, heading levels, nested lists, code fence with language, inline code with backticks, quote, rule, link, Thai text, Thai in table cells, very long line, empty text;
  - **streaming prefixes:** feed every prefix of a sample reply (table, fence, bold) and check the output never throws and never contains an unescaped `<` from the text;
  - **attack list:** `<script>`, `<img onerror>`, `<iframe>`, `<svg onload>`, `[x](javascript:alert(1))`, `[x](data:text/html,…)`, `[x](file:///…)`, `[x](//evil)`, `![x](https://evil/track.png)`, HTML entities and mixed case schemes (`JaVaScRiPt:`), link text containing HTML, a title attribute with quotes, `style=`, a table cell with `<a href>`, nested emphasis bombs, 1 MB single line, 500-row table: output contains none of `<script`, ` on\w+=`, `javascript:`, `<img`, `<iframe`, `<svg`, `style=`, and no `href` other than http(s);
  - limits: over 200 KB → plain text note; over 200 rows → cut note.
- **`SA.Tests/js/savekey.test.js`:** the pure save-plan function for every input combination listed in section 2 (edit mode; dirty item; code panel focus; project dirty with file; project dirty scratch; read-only; nothing to save).
- All `t()` keys in EN and TH (the round-14 lint stays green); existing suites stay green (`test-all.bat`).
- **Manual checklist** `tests-manual/round16b-checklist.md` (the user runs it, ~10 min): ask the chat for a table (for example "list the open tabs and their point / link / shape counts in a table") and see a real table, also in the dark theme and in a narrow palette; Thai text in a table; a long reply while streaming; copy a code block and a table (paste into Excel); click a link (opens in the default browser; the app does not navigate); ask the AI to answer with raw HTML or a `javascript:` link and see plain text; old chat history re-renders; the user's own messages keep their line breaks; `Ctrl+S` in Edit mode, with a modified project, with no changes, in a scratch project, in a read-only second tab; `Ctrl+Shift+S`; **the same in the desktop app after `build-desktop.bat`**.
- No Civil 3D check is needed.

## 4. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. Inventory: the chat render path and message model, where streamed text is appended, the CSS of the chat palette, where the system prompt lives, the `Ctrl+S` code path and the registry keys (collision check for `Ctrl+Shift+S`), `saveProject()` and the dirty flag, what the Drawer shell does with keys (read-only, see section 2), existing third-party notices. Choose the library version. Write `docs/prompts/prompt-16b-design.md`. Questions (8) | Read the design doc; answer the questions |
| 1 | `js/mdrender.js` + vendored library + token allow-list renderer + node tests (including the attack list and streaming prefixes) + `docs/third-party.md` | Tests green (no UI yet) |
| 2 | Chat integration: render assistant messages, streaming throttle, CSS (themes, table scroll box, code blocks), Copy buttons, link interception, limits, system-prompt sentence, `docs/ai-chat.md` and `docs/security.md` | Ask the chat for a table: it is a real table; streaming looks stable |
| 3 | `Ctrl+S` / `Ctrl+Shift+S`: pure plan function + tests, banner text EN / TH, shortcut shown on the command, docs (`screen.md`, `projects.md`), `CLAUDE.md` status, `tests-manual/round16b-checklist.md`, version bump (patch), ask permission to commit (do not commit), desktop key finding in the report | Run the checklist; `build-desktop.bat` then the desktop app |

Restart notes: JS-only changes need Ctrl+F5; C# changes (the system prompt) need `run-viewer.bat` restarted; the desktop app needs `build-desktop.bat` then `run-drawer.bat`.

## 5. Questions for the user in M0 (proposed default — "as proposed" is fine)

1. **markdown-it vendored**, `html: false`; HTML built from tokens with an allow-list (no DOM sanitizer).
2. **Images never rendered** (alt text + link only).
3. **Links http(s) only**, opened outside the app; tooltip shows the real URL.
4. **Only assistant messages** are rendered; the user's messages stay plain; stored text stays raw.
5. **Ctrl+S in a scratch project:** save nothing extra and show a notice (no Save-as dialog).
6. Table **Copy table** control = tab-separated text.
7. Add the one-sentence **Markdown hint to the chat system prompt**.
8. `Ctrl+Shift+S` = Save project as… (skipped if the key is already used).

## 6. Not in this round

Markdown in other places (AI palette proposals, messages palette); editing or re-sending rendered messages; syntax highlighting inside code blocks; math or diagrams; images from the model; changes to the chat storage format; changes to the Drawer repo (a finding about its key handling goes into the report).

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, docs / comments / MCP output English, new UI text through `t()` in both tables, short script output, no commit / push without permission, say whether to restart `run-viewer.bat` or Ctrl+F5, never commit Autodesk DLLs, never read or log any Claude credential).

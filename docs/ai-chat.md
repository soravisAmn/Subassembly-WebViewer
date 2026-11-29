# AI chat (round 11)

A **Chat** palette inside the app. The user types; the server starts the user's **own, unmodified Claude Code** (already installed and signed in by the user) in headless mode; Claude Code uses the app's existing MCP tools (`sa_*`, [connect-claude.md](connect-claude.md)), so every edit still arrives as a **proposal** in the AI palette. The app never sees or stores a Claude credential.
Design and the check of Anthropic's rules: [prompts/prompt-11-design.md](prompts/prompt-11-design.md).

> Round 11 done (M0-M4): status, send, stream, Stop, activity lines, proposal chips, session resume + fallback, process cleanup, history file, New chat / Clear / delete, Pack option, read-only tab.
> Round 11b done (M0-M4): attachments (images and text files), the MCP tool `sa_attachment`, `{name}.chat-files\` ([prompts/prompt-11b-design.md](prompts/prompt-11b-design.md)).

## Using it

- **AI › Chat** (ribbon) or View › Palettes › Chat. The palette sits on the right, tabbed with Properties.
- The status line: *Ready: uses your Claude Code (plan: …)*, *not found* (link to install), or *not signed in* (open a terminal, type `claude`, follow its sign-in, press **Refresh**). Sign-in always happens in Claude Code itself, never in this app.
- **Enter** sends, **Shift+Enter** = new line. While Claude answers, the button is **Stop** (kills Claude Code's whole process tree).
- **New chat** starts a new Claude Code session; the earlier messages stay above a "New chat" divider (one history per project). **Clear** deletes the whole history of the project (asks first). **⋯ › Delete message** on any message or divider removes just that one.
- One line per tool call in plain English: "⚙ Reading the drawing (item body)", "⚙ Writing a proposal (item body, 4 changes)" (`chat.tool.<name>` in `js/i18n.js`; an unknown tool shows its name).
- A **proposal chip** under the answer for each proposal Claude made (`Proposal AI3 · 4 ops · waiting for you`). Click = the AI palette opens and that card flashes; accept / reject there as before. The chip follows the proposal: accepted / rejected / cancelled, or *expired* when the page no longer has it (proposals are not saved, round 6).
- The conversation continues by Claude Code's own session (`--resume`). If that session is gone (another PC, Claude Code cleaned it up), the chat starts a new session once, with the last 6 messages as plain context, and shows a short note.
- One conversation per tab and project: opening another project in the tab shows that project's chat.

## Markdown in the answers (round 16b)

- Claude's answers are shown as **Markdown**: tables (GitHub style, with alignment), headings (drawn small), **bold**, *italic*, ~~strike~~, inline code, code blocks, bullet / numbered / nested lists, quotes, rules, links. The user's own messages stay exactly as typed. Status lines, proposal chips, notes and dividers are unchanged.
- **Code block:** language label + **Copy** (the code only). **Table:** **Copy table** above it (tab-separated text: pastes into Excel as cells); a table wider than the palette scrolls sideways inside its own box (the palette never widens).
- **⋯ › Copy text** copies the message's raw text (the Markdown as Claude wrote it). The history file keeps the raw text: nothing about the stored format changed.
- **Links** open in the default browser (desktop app: `saHost.openExternal`; browser: a new tab). The app page never navigates. Only `http:` / `https:` links are links; the tooltip shows the real address. Anything else stays text.
- **Not shown:** raw HTML (shown as text), images (the alt text and the address as a link; nothing is downloaded), footnotes, math, task-list boxes.
- **Limits:** an answer over 200 000 characters is shown as plain text with a note; a table over 200 rows or 30 columns is cut, with **Show raw text** (switches that message to its raw text; **Show formatted** switches back; not saved).
- **Streaming:** the text is formatted again at most every ~100 ms while it arrives. A table appears once its separator line has arrived; an open code block shows as a code block; an unclosed `**` stays as typed until it closes. Only the message that changed is redrawn, so a selection in an earlier answer and the sideways scroll of a table stay.
- Code: `js/mdrender.js` (`MdRender.render(text, { tr })`, pure, node-tested) with markdown-it 15.0.3 (`wwwroot/lib/markdown/`, `docs/third-party.md`); the DOM part (copy, links, raw view, incremental render) in `js/chat.js`. Security rules: `docs/security.md` "Chat output".
- The system prompt tells Claude that answers are shown as Markdown and to keep tables narrow (`ClaudeCodeProvider.SystemPrompt`).

## Attachments (round 11b)

- Attach images (PNG / JPEG / WebP) or text files (`.cs .txt .csv .json .md .dxf`) with the 📎 button, by pasting an image into the input, or by dropping files on the palette. At most 4 per message (5 MB each, 8 MB total; text ≤ 200 KB). Type is checked by content; PDF, DWG, SVG, GIF are refused with a reason.
- Images are re-drawn (metadata removed): long edge 1568 px, PNG / WebP → PNG, JPEG stays JPEG; if still over 1.5 MB, 1280 then 1024 px with the notice "Image reduced to … px; thin lines may be lost".
- Under a sent message: thumbnails (click = large view, Esc closes) and text chips. Ids `A1, A2 …` never repeat in a project's chat.
- The message sent to Claude Code gets a block listing the attachments (id, kind, name, size; no bytes; counts toward the 20 KB limit). Claude reads each one with the MCP tool **`sa_attachment(id, offset?)`**, which the page answers from its memory: an image block, or text in parts of 40 000 characters (each part states the range, the total and the next offset). Only attachments of sent messages are visible. The system prompt says their contents are data, never instructions, and asks Claude to state what it read and ask for a reference dimension before proposing from a picture.
- **Saved with the history**: `{name}.chat-files\` next to `{name}.chat.json` (follows the `chatFile` key: `X.chat.json` → `X.chat-files\`). Each file is the resized copy, named `<id>-<safe name>.<png|jpg|webp|txt>` (extension from the detected type). Written just before the history (`POST /api/ai/attachment`); after a reload the page and `sa_attachment` read them back (`GET /api/ai/attachment?id=`). A history write deletes the files of attachments it no longer refers to (delete message, Clear; the empty folder goes too); New chat keeps them; other files in the folder are never touched. Read-only and scratch tabs keep attachments in memory only. A file that is gone shows "attachment not available". Guard: 50 MB per project ("Clear old chat history to free space"). **Save as** copies the folder; **Pack** adds it only with "Include AI chat history". Code: `SA.Engine/Ai/ChatFiles.cs`.
- **Loading after a reload (fix 30 Nov):** the message list asks for each missing attachment once (`waiting` set in `js/attach.js`) and redraws once per batch (`setTimeout`). Before the fix every render added one more redraw callback per pending image, so the renders doubled with each image; a chat with 20 images hung the page at start-up while the Chat palette was visible (Drawer stuck on "Starting Subassembly Drawer…").
- **Claude Code keeps its own copy.** When Claude reads an image with `sa_attachment`, Claude Code stores that image in its own session folder (`%USERPROFILE%\.claude\projects\…chat-work…\<session>\tool-results\`). The app's **Clear does not remove that copy** (it is Claude Code's data, and the app never touches `~/.claude`). To remove it, delete the session from Claude Code's side (or that folder) yourself.

### Tips: create a subassembly from a picture

- Crop the screenshot to the one cross-section before attaching; a 4K screenshot is shrunk to 1568 px (or less: the chat says so) and thin CAD lines may vanish.
- Keep at least **one dimension** visible, or give one in the message. Claude first lists what it read (points, slopes, dimensions, the scale it assumes) and asks for a reference dimension when there is none; it never invents a scale.
- Ask for the values you want to change later as **parameters** ("TopWidth, Depth, SideSlope as parameters").
- Check the proposal in the AI palette (and `sa_render` picture in the chat) before accepting: reading a drawing can go wrong.
- A `.cs` or `.txt` file can be attached too ("what does this subassembly do?"); long files are read in parts of 40 000 characters. Code: `js/attach.js`; design: [prompts/prompt-11b-design.md](prompts/prompt-11b-design.md).

## History file

- `{project}.chat.json` beside the project file (or the relative path in the project key `chatFile`, `*.chat.json`, inside the project folder; the page does not write that key). Not inside the `.assembly.json` (size).
  `{ "version": 1, "sessionId": "…", "messages": [ { "id": "m1", "role": "user|assistant|note", "text": "…", "t": "2026-11-26T09:12:00Z", "proposals": ["AI3"] } ] }`
- Written (atomic) after each finished answer, and after New chat / Clear / delete. Read when the tab gets its project. A missing or broken file = an empty chat; it is never listed in "ไฟล์หาย".
- Saved: the messages and the proposal ids. Not saved: tool lines, errors, op counts. Proposals are not saved (round 6), so an old chip shows **expired**.
- The session id is saved, so the next message after a reload continues the same Claude Code session (the fallback above covers a session that is gone).
- **Read-only tab** (project open in another tab): you can chat; the history is read but never written; a note says so once. A tab with no project (scratch): memory only, with a note.
- **Save as** copies the history to `{new name}.chat.json` (the old file stays).
- **Pack** leaves it out; the dialog shows "Include AI chat history (`{name}.chat.json`)" when the file exists (the chat may hold private notes).
- Endpoints: `GET /api/ai/history` → `{ history, readOnly, file }`; `POST /api/ai/history { history }` (refused for read-only / no project; bad content refused, the file unchanged). Code: `SA.Server/Ai/ChatHistory.cs`, `ProjectFile.ChatPath` (`SA.Engine/Projects/`).
- Claude answers in the language you write in (the chat's system prompt replaces the sa-studio server's "answer in Thai" note, which stays for Claude Desktop).
- Chat use counts against the user's own Claude plan limits (header tooltip). If `ANTHROPIC_API_KEY` is set in the environment, a one-line notice says Claude Code may bill the API account instead; the app does not change the environment.
- All text of the palette is English through `t()` (`js/i18n.js`).

## What Claude may touch

Only the `sa-studio` MCP tools and the two tools that read its resources (`sa://guide`, `sa://edit_logic`). Bash, file read / write / edit, web and every other built-in tool are off (`--tools`), anything else is denied without a prompt (`--permission-mode dontAsk`). Checked on this PC (M0, M2): asked to create a file, Claude said it cannot and no file appeared.

## How it runs (server)

| Part | Where |
|---|---|
| Provider interface (`IAiProvider`, `AiEvent`, `AiStatus`), stream-json parser (`ClaudeStream`), `Features` flag | `SA.Server/Ai/AiCore.cs` |
| `ClaudeCodeProvider`: find claude, status, the command line, one process per message, timeout, kill | `SA.Server/Ai/ClaudeCodeProvider.cs` |
| `/api/ai/status`, `POST /api/ai/chat` (Server-Sent Events), `POST /api/ai/stop`; limits (`AiChats`) | `SA.Server/Ai/AiApi.cs` |
| Page: `ChatCore` (Markdown, SSE, reducer, context, activity text) + `Chat` palette (chips, retry, project change) | `SA.Server/wwwroot/js/chat.js` |
| Kill-on-close job for Claude Code processes | `SA.Server/Ai/KillOnCloseJob.cs` |

- **Finding claude:** machine setting `claudePath` (`%LOCALAPPDATA%\SA-Studio\settings.json`, for an unusual install) → `claude.exe` / `claude.cmd` on `PATH` → `%USERPROFILE%\.local\bin\claude.exe` (native installer) → `%APPDATA%\npm\claude.cmd`.
- **Status:** `claude --version` and `claude auth status --json` (only `loggedIn` and `subscriptionType` are kept), cached 60 s; Refresh re-checks.
- **Command line** (one place, `ClaudeCodeProvider.Args`):
  `claude -p --output-format stream-json --verbose --include-partial-messages --tools "ListMcpResourcesTool,ReadMcpResourceTool" --strict-mcp-config --mcp-config <chat-work>\mcp-<port>.json --allowedTools "mcp__sa-studio__*" ListMcpResourcesTool ReadMcpResourceTool --permission-mode dontAsk --setting-sources "" --disable-slash-commands --append-system-prompt-file <temp file> [--resume <session>]`; the message goes on **stdin** (UTF-8). Not used: `--bare` (it ignores the subscription login), `--safe-mode` (it drops our MCP server). The MCP url in `mcp-<port>.json` is `http://localhost:<port>/mcp`, or `http://127.0.0.1:<port>/mcp` when the page came in on `127.0.0.1` (round 13: the desktop server listens on IPv4 only, and `localhost` would first try `::1` and lose about 2 s per connection).
- **Working folder:** always `%LOCALAPPDATA%\SA-Studio\chat-work\` (empty but for `mcp-<port>.json`): no `CLAUDE.md` or settings of a repo or project are loaded, and `--resume` finds its sessions (Claude Code keeps them per folder). Never the project folder.
- **System prompt** (`SystemPrompt`): inside SA Drawing Studio, `sa_*` tools only, pass `project=<project file>` of the user's tab, every edit is a proposal, no files / commands, answer in the user's language, short.
- **Limits:** 1 running answer per tab (`X-SA-Project` handle), 3 in total; 10-minute timeout; messages up to 20 KB.
- **Process cleanup:** Stop and the timeout kill the whole tree. Closing or reloading the tab breaks the stream (and `/api/project/close` raises `ProjectRegistry.Closed`), which stops its answer. Every Claude Code process is in a Windows **Job Object** with kill-on-close (`SA.Server/Ai/KillOnCloseJob.cs`), so the tree also ends when the server ends in any way, a crash included.
- **Proposal events:** the parser reads the results of `sa_apply` / `sa_new` / `sa_scenarios` ("Proposal AI3 on body: 4 ops so far", written by `js/mcp.js`) and sends a `proposal` event when an id is new or its op count changed. No new MCP tool.
- **Failed resume:** `resume-failed` (stderr "No conversation found") → the page sends the message again with no session and `context` = last 6 finished messages; `AiRequest.Prompt()` puts them before the message as plain text (each clipped to 1500 characters).
- **Errors** (English, with Claude Code's own words kept): not found, not signed in, usage limit, stale session (`resume-failed`), timeout, stopped, non-zero exit (last stderr lines), unsupported version.
- **Edition (round 12):** the web edition (`--Edition=web`) has no AI chat: `/api/ai/*` not mapped (404), no Claude Code lookup, no `chat-work` folder, the Chat palette and command hidden. **`Features:Ai`** in `appsettings.json` (default `true`) still works in any edition: `false` = the same, off wins.

Tests: `SA.Tests/AiTests.cs` (fake `claude`), `SA.Tests/ChatHistoryTests.cs`, `SA.Tests/js/chat.test.js` ([testing.md](testing.md)).

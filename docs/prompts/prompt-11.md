# Round 11: In-app AI chat (the user's own Claude Code) + API token / Origin check

> How to use: tell Claude Code "Read CLAUDE.md and prompt-11.md, then do Milestone 0".
> One milestone at a time; stop after each so the user can check. Report to the user **in Thai, briefly** (what changed / how to check / what is not done).

## 0. Context

- Read `CLAUDE.md` first, then `docs/ideas/IDEA#2.md` sections 1, 2 and 4.1 only. Rounds 7–10 are done. This round is **IDEA#1 item 6** with the decisions of IDEA#2 (master plan: two products, Subassembly Drawer desktop + web; this chat is built **first, in the current localhost app**, because it is the riskiest part: it depends on Anthropic's rules).
- **What the chat is:** a chat palette inside the app. The user types; the server starts the user's **own, unmodified Claude Code** (CLI, already installed and signed in by the user) in headless mode; Claude Code calls the app's **existing MCP tools** (`/mcp`, round 6) and every edit still arrives as a **proposal** the user accepts in the web. The app never sees or stores any Claude credential.
- **This round adds no new AI ability.** The "hands" are the existing `sa_*` MCP tools and the Logic API. The chat is a front-end plus the process management around it.
- The AI never writes files and never runs shell commands (see 2.3).
- **UI text language:** all **new** chat UI text is **English**, read through a tiny helper `t("key", vars)` (new `js/i18n.js`; strings in one `EN` table). Existing Thai UI text stays as it is; a later round (14) moves it into the same table and adds Thai. Docs, code comments and MCP output stay English as before. This is an explicit exception to the old "web UI text Thai" rule — update that line in `CLAUDE.md` (new text: "new UI text goes through `t()` in English; old Thai text is migrated in round 14").

### User decisions (do not ask again)

| # | Decision |
|---|---|
| 1 | "Brain" = **Claude Code on the user's PC**, user signs in with their own Claude account (Pro / Max). **No API key in this round.** BYOK is a later provider; build a **provider interface** now so it can be added without touching the chat UI |
| 2 | **M0 checks Anthropic's rules before any code** (see 5). If the rules do not clearly allow it → stop and tell the user; the fallback is BYOK |
| 3 | AI edits are **proposals** (existing round 6 flow). No auto-accept in this round |
| 4 | First version: answer questions, explain the drawing, propose edits. Whatever the existing MCP tools can do stays (including creating a subassembly through a proposal); nothing is added or removed |
| 5 | **Chat history is kept** in the project folder as `{name}.chat.json`; the user can clear all or delete single messages; Pack does **not** include it by default (a tick box includes it); only the recent part is sent back to the AI |
| 6 | **API token + Origin check on every `/api/*` endpoint ships with this round** (a chat that can start Claude Code must not be callable by another web page open in the same browser) |
| 7 | All chat endpoints live under **`/api/ai/*`** and are switched by **one flag** (`Features.Ai`, default on) so round 12 can turn them off in the web edition |
| 8 | New UI text in English through `t()` (see 0) |

### Current state (checked in code)

| File | What |
|---|---|
| `SA.Web/Mcp/McpHost.cs:260-308` | `McpSetup`: stateless HTTP MCP at `/mcp`; `Allowed(req)` = Host must be loopback and `Origin`, when present, must be this app; `UseSaMcpGuard` applies it **only to `/mcp` and `/mcp-page`** |
| `SA.Web/Mcp/McpHost.cs` | `PageHub` relays tool calls to the open page over WebSocket `/mcp-page`; tools run in the **browser page**, so the page must be open; with several tabs the most recently active one is used; tools take an optional `project` argument |
| `SA.Mcp/bridge.js` | stdio bridge for Claude Desktop (unchanged this round) |
| `SA.Web/Program.cs:52,63-` | `Proj(h)` resolves the project of the calling tab (`ProjectHttp.HandleOf(h)`); `/api/info` returns buildId / folder / project / readOnly. **No token or Origin check on `/api/*`** today |
| `js/aipanel.js`, `js/proposal.js` | AI palette (proposal list, drawing overlay, accept / reject), proposals live in memory only |
| `js/mcp.js` | page side of the MCP bridge (executes tools, builds proposals) |
| `js/dock.js:13-21` | palettes `tree scenarios props code msg log pts logic ai`; `js/commands.js` registry (single source of commands; AI tab has `ai.open`, `ai.connect`, an `aistatus` widget) |
| `docs/connect-claude.md` | how users connect Claude Code / Desktop to `/mcp` by hand |
| `SA.Web/Build/MachineSettings.cs` | machine values in `%LOCALAPPDATA%\SA-Studio\settings.json` (use for the Claude Code path override, never in the project) |
| `docs/projects.md` | project folder, Pack, read-only second tab, per-tab project |

Files to read by topic: `McpHost.cs` + `js/mcp.js` (tools), `js/aipanel.js` + `js/proposal.js` (proposal flow), `js/dock.js` + `js/commands.js` (new palette + command; **use the `sa-add-command` skill**), `docs/projects.md` (chat file + Pack), `docs/testing.md`.

## 1. Security layer (first, and by itself)

Threat: today any web page open in the user's browser can send requests to `http://localhost:5050/api/*` (CSRF, DNS rebinding). With a chat that spawns Claude Code this becomes much more serious.

- **Middleware for every `/api/*` request** (and keep the existing guard on `/mcp`, `/mcp-page`): `Host` must be loopback (`localhost`, `127.0.0.1`, `[::1]`); `Origin`, when present, must be this app (same rule as `McpSetup.Allowed`); **every non-GET request must carry header `X-SA-Token`** equal to a random per-start token (≥ 128 bits, `RandomNumberGenerator`). GET endpoints that return project data also need the token (not only POST) unless M0 finds a reason (list it).
- The token reaches the page **only** by a same-origin response (e.g. injected into `index.html` as `<meta name="sa-token">` when the server serves it, or from `GET /api/info` after the Host / Origin check). A cross-origin page cannot read either response (no CORS headers are sent) — add a test that proves it sends none.
- One helper in the page (`api(path, opts)`) adds the header; **all existing `fetch("/api/…")` calls go through it** (M0 inventories them; do not leave a raw `fetch` to `/api`). Reloading or restarting the server gives a new token; a stale tab gets 403 and shows "reload the page" (English via `t()`).
- `/mcp` (Claude Code, Claude Desktop bridge) keeps working **without** the token: MCP clients send no `Origin`, browsers always do on cross-origin requests; the existing guard stays. The chat's own Claude Code child process calls `/mcp` this way.
- Server logs never print the token. Tests (C#): foreign Host → 403; foreign Origin → 403; POST without token → 403; wrong token → 403; correct token → works; `/mcp` unchanged; static files and `GET /` need no token.

## 2. Chat design

### 2.1 Provider interface (server)

```
interface IAiProvider { string Id; Task<AiStatus> StatusAsync(); IAsyncEnumerable<AiEvent> SendAsync(AiRequest req, CancellationToken ct); }
AiEvent = text delta | tool activity (name, short summary) | proposal created (id) | error (code, message) | done (sessionId, usage?)
```
Only `ClaudeCodeProvider` is implemented now; a `FakeProvider` for tests. Events go to the page as Server-Sent Events from `POST /api/ai/chat` (or another streaming way M0 recommends).

### 2.2 ClaudeCodeProvider

- **Find Claude Code:** `claude` on PATH, then the usual Windows places (native installer folder under the user profile, npm global); optional override path in machine settings. Handle `claude.exe` and `claude.cmd`. M0 lists what it found on this machine and in the docs.
- **Status** (`GET /api/ai/status`): `missing` | `not-signed-in` | `ready` (+ version). English messages with the link to Claude Code's own install / sign-in instructions. "Sign in" always happens **in Claude Code itself** (terminal), never in our app; the chat tells the user what to type. Do not read `~/.claude` files or any credential.
- **Run:** headless print mode, one process per user message, streaming JSON output, prompt passed on **stdin** (Thai text, long text, no quoting problems), UTF-8. Continue a conversation with the session id from the previous `done` event. The exact flags are **verified in M0** from `claude --help` and the docs (do not trust this list): print / headless mode, `stream-json` output, resume by session id, `--mcp-config` + strict MCP config pointing at `http://localhost:<port>/mcp` as server `sa-studio`, an allow-list of only `mcp__sa-studio__*`, all other tools disabled, a permission mode that never prompts (a prompt would hang a headless process), an appended system prompt (see 2.4).
- **Working directory:** an empty folder under `%LOCALAPPDATA%\SA-Studio\chat-work\` so Claude Code does not load any `CLAUDE.md` / settings of the repo or the user's project; never the project folder.
- **Limits:** 1 running chat per tab, 3 in total; 10-minute timeout; **Stop** button kills the whole process tree (`Process.Kill(entireProcessTree: true)`); children are killed when the server exits and when the tab closes (page sends a beacon / socket closes — M0 picks the mechanism); messages up to a size limit (say 20 KB) else a clear error.
- **Errors mapped to English messages:** not installed, not signed in, usage limit reached (Claude Code says so in its output — show its words), network error, timeout, killed, non-zero exit (last lines of stderr, short), page not open for MCP.
- **Plan note for the user (show once in the chat header tooltip, not as a nag):** chat usage counts against the user's own Claude plan limits. If `ANTHROPIC_API_KEY` is set in the environment, Claude Code may bill API usage instead of the subscription — detect it and show a one-line notice in the status; **do not change the child's environment** (the user's choice).
- **Never** modify, wrap or patch Claude Code; never remove or bypass any of its authentication; never copy or store tokens.

### 2.3 What the AI is allowed to touch

- Only the `sa-studio` MCP tools. Bash / file edit / web tools are **disabled** for the chat process (verify the flag really disables them: a test with the fake CLI cannot prove this — M0 documents the real check and the user runs it once in M2: ask the chat to "create a file on disk" and see it refuse).
- Proposals only. Nothing is saved until the user accepts and presses Save (.cs), as today.

### 2.4 System prompt (appended, English, short)

Tells Claude: you are inside SA Drawing Studio; use only the `sa_*` tools; the user's open project is `<name>` (pass `project` to tools so the right tab is used even if another tab was active); answer in the language the user writes in; every edit is a proposal; do not claim an edit is applied before the user accepts; keep answers short. The existing `sa_guide` / `edit_logic` resources are fetched by Claude as needed (no copying into the prompt).

### 2.5 Page

- **Palette "Chat"** (`js/chat.js`, registered in `dock.js`; default place **right, tabbed with Properties**; ribbon AI tab gets **Chat** (`ai.chat`, icon, English tooltip via `t()`), shortcut none). The old AI palette (proposals list) stays.
- Content: status line (missing / sign in / ready), message list (user / AI text, simple Markdown: paragraphs, lists, bold, inline code, code blocks; no HTML injection — escape everything), tool-activity lines ("Reading the drawing…", "Proposed AI3 — 4 changes"), a **proposal chip** that focuses the AI palette entry, input box (Enter sends, Shift+Enter new line), **Send / Stop**, **New chat**, **Clear history**, delete single message (⋯ menu).
- One conversation per tab/project. If the project is read-only (second tab): chatting is allowed but history is **not written** (memory only; say so once).
- Streaming text appears as it arrives; auto-scroll unless the user scrolled up.
- Accessibility basics: focus stays in the input, buttons have labels.

### 2.6 History file `{name}.chat.json`

```json
{ "version": 1, "sessionId": "…", "messages": [ { "id": "m1", "role": "user|assistant", "text": "…", "t": "2026-11-26T09:12:00Z", "proposals": ["AI3"] } ] }
```
- Lives beside the project file; referenced by name from the project (`chatFile`, relative, like `styleFile`); missing file = empty chat, never an error in "ไฟล์หาย".
- **Not** inside `.assembly.json` (size). Written after each completed answer (atomic write). Clear / delete rewrite or delete the file's content (not the file's folder). Proposals are not persisted (round 6), so an old `proposals` id shows as "proposal expired".
- Session id may be stale (other PC, Claude Code cleaned its sessions): if resume fails, start a new session and prepend the last 6 messages as plain context once; show a small note.
- Sent back to the AI: only via Claude Code's own session resume (not re-sent by us) plus the fallback above.
- Pack: excluded by default; dialog tick box "Include AI chat history" (English).

## 3. Tests (`test-all.bat`; fixtures only; never the user's projects)

- C#: security middleware cases (section 1); `ClaudeCodeProvider` against a **fake `claude`** (a small script / exe built by the test project that prints canned `stream-json` lines: text deltas, tool use, proposal, done with session id; also: missing, not signed in, exit code ≠ 0, hangs → timeout, stop kills the tree, UTF-8 Thai on stdin, resume id passed back); status detection with fake folders; chat file read / write / clear / delete; stale session fallback; Pack include / exclude; read-only does not write; concurrency limits.
- JS (node): `t()` with variables and missing key; chat reducer (streaming → messages), Markdown escaping (script tags stay text), command registry has `ai.chat` and tests of old rounds still pass (keys not clashing).
- No test may start a real `claude` or use the network.

## 4. Milestones

| M | Work | How the user checks |
|---|---|---|
| 0 | `git status`. **Inventory** every `fetch` to `/api` and every raw endpoint that needs a token. **Verify Claude Code facts on this PC and in the official docs** (flags in 2.2, install locations, sign-in status check, stdin, session resume, tool disabling). **Check Anthropic's rules** (5). Write `docs/prompts/prompt-11-design.md`. Questions (6) | Read the design doc and the rules finding; answer the questions. **If the rules do not clearly allow this: stop here** |
| 1 | Security layer only (section 1) + `api()` helper + tests. No chat yet | App works exactly as before; in a terminal, `curl -X POST http://localhost:5050/api/…` without the token → 403; reload page works; `/mcp` still connects from Claude Code |
| 2 | Provider interface + `ClaudeCodeProvider` + `/api/ai/*` + `Features.Ai` flag + `js/i18n.js` + Chat palette (status, send, stream, stop) + tests with the fake CLI | Real Claude Code: status says ready; ask "What does the selected subassembly do?" → streamed answer; Stop works; ask it to create a file on disk → it refuses |
| 3 | Tool activity lines, proposal chips, tab / project handle, session resume, error states, concurrency / timeout, process cleanup | Ask for a change ("every link must have a code") → proposal appears in the AI palette → accept → Save (.cs); close the tab → no stray `claude` process left |
| 4 | History file, New chat / Clear / delete message, Pack option, read-only behaviour, `docs/ai-chat.md`, update `docs/connect-claude.md`, `docs/projects.md`, `docs/testing.md`, `docs/screen.md`; CLAUDE.md status + the `t()` rule; propose a skill `sa-ai-provider` (do not create it); ask permission to commit | Reopen the project → chat history is back; Clear works; Pack without / with history |

No Civil 3D step this round. Restart `run-viewer.bat` after M1 (server changes); Ctrl+F5 for page-only changes.

## 5. Anthropic's rules — what M0 must establish (stop if unclear)

Read the official pages (start from `https://code.claude.com/docs/en/legal-and-compliance`, the Claude Code CLI / headless / SDK pages, and the consumer terms they link) and write the findings (quotes of at most one short sentence each, with URLs) in `prompt-11-design.md`. Answer plainly:

1. May an application start the user's own, unmodified Claude Code CLI in headless mode as a child process, with the user signed in through Claude Code's own flow? (Last checked 20 Nov 2026 by the planner: the page says users may sign in to the unmodified Claude Code binary with their own plan; it forbids third-party apps offering Claude.ai login, routing requests through plan credentials, or collecting / storing credentials; developers using the Agent SDK should use API keys. The planner could not confirm that "our app spawns the CLI" is inside this — **that is your job**.)
2. Does headless / print mode count as "ordinary use" for plan limits, or does the doc say something different?
3. Anything about naming (no "Claude Code" in our product name; plain-text statement "works with Claude Code" is allowed).

Decision rule: clearly allowed → continue. Not allowed, or unclear → **stop, report to the user in Thai** with the quotes, and propose BYOK (user's API key in machine settings, never in the project) as the provider instead; do not build either until the user chooses.

## 6. Questions for the user in M0 (proposed default — "ตามที่เสนอ" is fine)

1. Chat palette default place: **right, tabbed with Properties**.
2. Token delivery: **`<meta name="sa-token">` injected into `index.html`** (otherwise `GET /api/info`).
3. Recent part sent back after a failed resume: **last 6 messages**.
4. Concurrency: **1 per tab, 3 total**; timeout **10 minutes**.
5. Show tool activity lines in the chat: **yes**, one short line per tool call.
6. Where to look for `claude` besides PATH (list what the M0 check found and which you propose).

## 7. Not in this round

BYOK provider; auto-accept of proposals; images from `sa_render` shown in the chat; slash commands; voice; multiple conversations per project; web edition behaviour (round 12 flips `Features.Ai` off there); Thai translation of UI (round 14); desktop shell (round 13).

General rules from CLAUDE.md apply (CRLF, localhost only, do not break existing features, never touch the user's project files during tests, Logic API first for spec changes, no fake API in the shim, docs / comments / MCP output English, short script output, no commit / push without permission, tell the user whether to restart `run-viewer.bat` or just Ctrl+F5, never commit Autodesk DLLs). Never read, copy or log any Claude credential or token.

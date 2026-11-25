# Round 11 design: in-app AI chat + API token / Origin check (M0 findings)

Date: 2026-11-25. Prompt: `prompt-11.md` (repo root until the round is done). Checked on `DESKTOP-GK62KQM`, Claude Code **2.1.327** (native install), signed in with a Claude **Pro** plan (`authMethod: claude.ai`), `ANTHROPIC_API_KEY` **not set**.

M0 made five tiny real `claude -p` calls (about USD 0.01 each, counted against the user's Pro plan) in a scratch folder, plus one scratch test server on port 5053 (scratch machine dir; no user project opened). Nothing in the repo code changed.

## 1. Anthropic's rules (section 5 of the prompt)

Sources (read 2026-11-25):
- L = https://code.claude.com/docs/en/legal-and-compliance
- H = https://code.claude.com/docs/en/headless
- C = https://www.anthropic.com/legal/consumer-terms

| # | Question | Finding |
|---|---|---|
| 1 | May our app start the user's own, unmodified Claude Code in headless mode, user signed in through Claude Code's own flow? | **Yes, with conditions.** L has a section "Can customers offer Claude Code in their products?": "preinstalling or running Claude Code in your products or services ... requires agreeing to our Commercial Terms of Service" and meeting conditions: binary not modified, no auth method removed, no paying for / reselling / intermediating usage, each end user authenticates with their own key or plan. The credential section says the API-key rule for Agent SDK developers does **not** "prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform hosts Claude Code". Our design spawns the published binary, never touches its login, and every request is billed to the user's own plan: it meets all conditions. |
| 1a | What is still open | The "Commercial Terms" line applies to **offering it in a product** (round 15 distribution, IDEA#2). For round 11 (Soravis's own localhost tool on his own PC and plan) he is simply an individual user of Claude Code; headless `-p` is a documented Claude Code feature (H), so C's ban on "automated or non-human means" (except "where we otherwise explicitly permit it") does not bite. **Action before distributing** (add to IDEA#2 4.2 / round 15): Waterline accepts Anthropic's Commercial Terms (e.g. a Claude Console account) and keeps the four conditions. |
| 2 | Does headless count as ordinary use for plan limits? | L: "Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of Claude Code and the Agent SDK." H calls `claude -p` "the Agent SDK via the CLI". So headless chat counts against the user's plan like any other use; one person chatting is "individual" use. A chat that auto-loops or runs unattended would not be: keep one process per user message, no background loops. |
| 3 | Naming | L: we may "accurately say, in plain text" that the product runs Claude Code, but may not use the Claude Code or Anthropic names or logos in our product / feature name or logo, or suggest endorsement. → The palette is called **"Chat"** (not "Claude Code chat"); status text may say "Uses your Claude Code (signed in: Pro)"; no Anthropic logo. |

**Verdict: allowed (round 11, personal use) — continue to M1 if the user agrees.** Not BYOK. Two risks to watch (section 7).

## 2. `/api` inventory (for M1)

### 2.1 Endpoints (all need the token in M1; no exception found)

| File | Endpoints |
|---|---|
| `SA.Web/Program.cs` | GET `/api/info`, `/api/files`, `/api/assembly-file`, `/api/source`, `/api/drawing/spec`, `/api/build/versions`, `/api/build/settings` · POST `/api/assembly`, `/api/assembly-file`, `/api/run`, `/api/save`, `/api/new`, `/api/drawing/code`, `/api/drawing/save`, `/api/build/plan`, `/api/build`, `/api/build/source`, `/api/build/check`, `/api/build/settings` |
| `SA.Web/Projects/ProjectApi.cs` | GET `/api/fs/list`, `/api/style`, `/api/settings` · POST `/api/project/open`, `/new`, `/save`, `/scratch`, `/pack`, `/close`, `/relink`, `/api/style/save`, `/api/settings` |
| `SA.Web/Mcp/McpHost.cs` | `/mcp` (MCP clients, no token, guard unchanged), `/mcp-page` (WebSocket; browsers always send `Origin`, guard unchanged) |

Every GET above returns project data or local paths (`/api/info` returns the folder, `/api/fs/list` lists disk folders), so **all `/api/*` need the token**, GET included. `/api/build/versions` alone is harmless, but one rule with no exceptions is simpler and safer. No token: static files, `GET /`, `/index.html`, `/mcp`, `/mcp-page`.

### 2.2 Page calls

Good news: `js/core.js:129` already **replaces `window.fetch`** for every `/api/` URL (adds `X-SA-Project`, retries after 409). So most calls need no edit; M1 adds the token in that wrapper and in the two direct paths around it:

| Where | Call | M1 change |
|---|---|---|
| `core.js:129` `window.fetch` wrapper | all `fetch("/api/…")` in `build.js` (2 helpers, 5 calls), `editor.js` (4), `main.js` (1), `mcp.js` (3), `project.js` (5), `stylepal.js` (3), `ui.js` (3), `workspace.js` (1) | add `X-SA-Token` here; becomes / calls the new `api(path, opts)` helper |
| `core.js` `rawFetch` | `Proj.post` (`/api/project/open`, `/scratch`, `/new`), `pagehide` → `/api/project/close` (keepalive) | add the header |
| `project.js:88` `getJson` + `project.js:291` | `rawFetch` to `/api/settings`, `/api/info`, `/api/fs/list` | route through `api()` |
| `editor.js:379` | `navigator.sendBeacon("/api/save", …)` on `beforeunload` | **sendBeacon cannot send headers** → `api(..., { keepalive: true })`. Same ~64 KB body limit as the beacon today, so nothing gets worse (large generated `.cs` already did not fit). |

M1 adds a JS test that greps `wwwroot/js` for `fetch("/api`, `rawFetch("/api`, `sendBeacon(` outside the helper, so no raw call comes back.

### 2.3 Token delivery

Proposed: the server serves `index.html` through a small endpoint (for `/` and `/index.html`) that inserts `<meta name="sa-token" content="…">`, after the Host / Origin check, with `Cache-Control: no-store`. A cross-origin page cannot read it (no CORS headers are ever sent; a test checks responses carry no `Access-Control-Allow-*`). A stale tab (server restarted) gets **403 `{ tokenStale: true }`** and shows "Server restarted. Reload the page." (via `t()`). Today a restart gives 409 `projectLost` and the page re-attaches by itself; with a new token the tab must reload. Acceptable: the workspace lives in browser storage, so a reload loses nothing saved.

## 3. Claude Code facts (verified on this PC)

| Topic | Finding |
|---|---|
| Install found | `C:\Users\USER\.local\bin\claude.exe` (native installer), on PATH. No npm `%APPDATA%\npm\claude.cmd`. |
| Lookup order (proposed) | 1) machine-settings override `claudePath`; 2) `claude.exe` / `claude.cmd` on PATH; 3) `%USERPROFILE%\.local\bin\claude.exe`; 4) `%APPDATA%\npm\claude.cmd`. A `.cmd` is started through `cmd.exe /c` (prompt still on stdin). |
| Version | `claude --version` → `2.1.327 (Claude Code)` |
| Sign-in status | `claude auth status --json` (Claude Code's own command; we never read `~/.claude`). Fields used: `loggedIn`, `authMethod`, `apiProvider`, `subscriptionType` only. It also returns email / org name: **ignore them, never log or show**. |
| Print mode | `-p` + `--output-format stream-json --verbose` (verbose is required with stream-json) + `--include-partial-messages` for live text |
| Prompt on stdin | works, Thai UTF-8 tested; stdin capped at 10 MB (H); our limit 20 KB |
| Event lines | `system/init` (session_id, tools, mcp_servers, permissionMode, apiKeySource), `stream_event` (`content_block_delta` → `text_delta` = streaming text; thinking deltas are skipped), `assistant` (full message; `tool_use` blocks → activity lines), `user` (`tool_result`), `rate_limit_event` (`status`, `rateLimitType`, `resetsAt`), `result` (`subtype`, `is_error`, `result`, `session_id`, `permission_denials`, `total_cost_usd`). Unknown types are ignored. |
| Resume | `--resume <session_id>` keeps the same id. Sessions are stored **per working directory**, so the chat must always run in the same folder. Bad id → exit 1, `result/error_during_execution`, stderr `No conversation found with session ID: …` → the stale-session fallback (2.6 of the prompt). |
| Tools | `--tools ""` removes **all** built-in tools (init `tools: []`). With our MCP up the list is exactly the 12 `mcp__sa-studio__sa_*` tools. Asked to create `probe.txt`, Claude said it had no file / shell tool and no file appeared. |
| MCP resources | With `--tools ""` Claude cannot read `sa://sa_guide` / `sa://edit_logic`. Fix: `--tools "ListMcpResourcesTool,ReadMcpResourceTool"` (tested: it read `sa://edit_logic`; these two tools only read MCP resources). |
| MCP config | `--strict-mcp-config --mcp-config <file>` with `{"mcpServers":{"sa-studio":{"type":"http","url":"http://localhost:<port>/mcp"}}}`; init shows `sa-studio: connected`. No `Origin` header is sent, so the `/mcp` guard passes without token. |
| Permissions | `--permission-mode dontAsk` + `--allowedTools "mcp__sa-studio__*" ListMcpResourcesTool ReadMcpResourceTool`: no prompt ever, anything else is denied (`permission_denials` in `result`). |
| User config isolation | Without care the child loads the user's settings: here `"agent": "athena"` in `~/.claude/settings.json` made it answer as Athena, plus 74 skills, plugins, hooks. `--setting-sources ""` + `--disable-slash-commands` removed the persona, skills and slash commands, kept our MCP. **`--safe-mode` is NOT usable** (it also drops `--mcp-config` servers). **`--bare` is NOT usable** (it never reads the subscription login, only `ANTHROPIC_API_KEY`). Managed (admin) settings still apply, which is correct. |
| System prompt | `--append-system-prompt "<text>"` (2.4 of the prompt). |
| API key notice | init `apiKeySource` (`none` here) tells which credential the run used; plus `ANTHROPIC_API_KEY` present in the server's environment → one-line notice. Child env not changed. |
| Stop | Windows has no SIGINT for a child; `Process.Kill(entireProcessTree: true)` ends it; the interrupted turn stays unfinished in the session (H), next message continues normally. |
| Background waits | H: `-p` can wait up to 10 min for background work. With no Bash / subagent tools there is none; the 10-minute timeout covers the rest. |

### Proposed command line

```
claude -p --output-format stream-json --verbose --include-partial-messages
  --tools "ListMcpResourcesTool,ReadMcpResourceTool"
  --strict-mcp-config --mcp-config <chat-work>\mcp.json
  --allowedTools "mcp__sa-studio__*" ListMcpResourcesTool ReadMcpResourceTool
  --permission-mode dontAsk --setting-sources "" --disable-slash-commands
  --append-system-prompt "<2.4 text>"  [--resume <sessionId>]
(stdin: the user's message, UTF-8; cwd: %LOCALAPPDATA%\SA-Studio\chat-work\)
```

`chat-work\` is one fixed, empty folder (holds only `mcp.json`), so resume works across messages and projects; the project is told by the system prompt + `project` argument, not by the folder.

## 4. Design choices for M2-M3 (proposals)

- **Streaming:** `POST /api/ai/chat` returns `text/event-stream`; the page reads it with `fetch` + `ReadableStream` (EventSource cannot POST or send `X-SA-Token`). Events: `text`, `tool`, `proposal`, `error`, `done`.
- **Tab close → kill:** primary = the chat request's `RequestAborted` (tab closed or Stop → the stream breaks → kill tree); backup = `/api/project/close` (already sent on `pagehide`) kills that handle's chats; server exit = all children in a Windows **Job Object** with kill-on-close, so they die even if the server crashes (not only on clean shutdown).
- **Proposal events:** the chat sees `sa_apply` / `sa_new` tool results in the stream (`tool_result` text contains the proposal id) → `proposal` event → chip. No new MCP tool.
- **Status check** runs `claude --version` + `claude auth status --json` (cached 60 s); "not signed in" tells the user to type `claude` in a terminal and follow its login (link to Claude Code's own setup page).
- **Fake CLI for tests:** a tiny console project in `SA.Tests` (`FakeClaude`) that replays canned `stream-json` files chosen by an env var; the provider takes the exe path from settings, so no test can reach the real `claude`.

## 5. Questions for the user (defaults from the prompt, plus M0 findings)

**Answered 2026-11-25: all nine "as proposed".** So: palette right with Properties; `<meta name="sa-token">`; last 6 messages; 1 per tab / 3 total / 10 min; activity lines on; lookup order of section 3; the two MCP-resource tools allowed; a server restart needs a page reload; the chat uses Claude Code's default model (no model box this round).

1. Chat palette place: right, tabbed with Properties.
2. Token delivery: `<meta name="sa-token">` injected into `index.html`.
3. Messages re-sent after a failed resume: last 6.
4. Limits: 1 per tab, 3 total, 10-minute timeout.
5. Tool activity lines: yes, one short line per tool call.
6. `claude` lookup: override → PATH → `%USERPROFILE%\.local\bin` → `%APPDATA%\npm` (section 3).
7. **New:** allow the two MCP-resource reading tools (`ListMcpResourcesTool`, `ReadMcpResourceTool`) so Claude can read `sa_guide` / `edit_logic`? Proposed: yes (read-only, our server only).
8. **New:** a server restart now needs a page reload (403 "reload the page") instead of the silent re-attach. OK?
9. **New:** model: use the user's Claude Code default (proposed), or let the chat pick (e.g. a Model box in the chat header, `--model`)?

## 6. Not changed in M0

No code. `prompt-11.md` and `IDEA#2.md` stay as the user left them (uncommitted).

## 7. Risks

1. **`--bare` may become the default for `-p`** (H: "will become the default for -p in a future release"). Bare mode does not use the subscription login, so a future Claude Code could make our runs look "not signed in". Mitigation: status runs a real check; if Claude Code adds an opt-out flag we add it; the error message says so; BYOK (later provider) is the fallback.
2. **Flag drift:** Claude Code changes fast. The provider builds the command line in one place, the status shows the Claude Code version, and an unknown-flag error (stderr before the run, H) maps to "Claude Code version not supported: update".
3. **Distribution:** before round 15, accept Anthropic's Commercial Terms (section 1, 1a). Recorded here; add to IDEA#2 4.2 when that round is planned.

## 8. Progress

- **M1 done (2026-11-25):** `SA.Web/Security/ApiGuard.cs` (Host / Origin on every request, `X-SA-Token` on every `/api/*`, `index.html` served with the token meta), `api()` + `js/i18n.js` in the page, `sendBeacon` replaced by a keepalive fetch. Tests: `SecurityTests.cs` (11), `security.test.js` (6); all suites pass (897). Checked in a scratch server: page works, `/api` without token = 403, an old tab after a restart shows the reload notice. Doc: `docs/security.md`.
- **M2 done (2026-11-25):** `SA.Web/Ai/` (provider interface, `ClaudeCodeProvider`, `/api/ai/*`, `Features:Ai`), `MachineSettings.ClaudePath`, `js/chat.js` + Chat palette + `ai.chat` (English tip via `t()`; `commands.test.js` accepts `en: true`), fake CLI `SA.Tests/fake-claude/`. Tests: `AiTests.cs` (12), `chat.test.js` (8); all suites pass (662). Real Claude Code on a scratch server: status ready, Thai answer streamed with `sa_status`, file creation refused (no file in `chat-work`), Stop in 0.5 s, the next message continued the session, no `claude` process left. `--append-system-prompt-file` works. Doc: `docs/ai-chat.md`.
- **M3 done (2026-11-26):** proposal events + chips (live status, click opens the AI card), plain-English activity lines, stale-session fallback (last 6 messages as context), fresh chat when the tab opens another project, `ProjectRegistry.Closed` stops a tab's chat, Windows Job Object kill-on-close (`KillOnCloseJob`). The chat system prompt now overrides the MCP server's "answer in Thai" note (found in the real check: an English question got a Thai answer). Tests: AiTests 18, chat.test.js 11; all suites pass (671). Real Claude Code on a scratch server: "create Box" → sa_status, sa_catalog, sa_new, sa_apply, sa_check → chip AI1, click opened the card, accept → chip "accepted"; leaving the tab mid-answer killed its claude process (1 → 0); English question → English answer.
- **M4 done (2026-11-26):** `{name}.chat.json` history (`SA.Web/Ai/ChatHistory.cs`, `ProjectFile.ChatPath`, optional `chatFile` key), New chat (divider + new session) / Clear / delete one message, read-only and scratch tabs never write, Save as copies the history, Pack "Include AI chat history" (off by default). Found in the scratch check: the chat loaded its history before the tab had a project handle; it now waits for the handle (key = handle + path) and keeps a message typed while loading. Tests: ChatHistoryTests 9, chat.test.js 14; all suites pass (683). Real check: answer saved, reload brought it back and the next message continued the same session, delete / New chat / Clear written, read-only second tab showed its note and wrote nothing, Pack box adds the file.
- **Proposed skill (not created):** `sa-ai-provider` — how to add or change an AI provider (BYOK next): the `IAiProvider` contract and `AiEvent` types, where the command line lives (`ClaudeCodeProvider.Args`), what may never change (no credential reading, no auth bypass, only `sa_*` tools, proposals only), the fake CLI and the tests to extend, and the rule to re-check Anthropic's legal page when Claude Code changes.

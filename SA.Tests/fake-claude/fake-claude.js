// Fake Claude Code CLI for SA.Tests/AiTests.cs (round 11). Never contacts anything.
// Mode = env FAKE_CLAUDE_MODE: ok (default) | tools | proposal | error | limit | exit | hang | resume-bad | notsigned | noversion
// Writes what it received (args, stdin, cwd) to env FAKE_CLAUDE_LOG when set, so tests can check the command line.
"use strict";
const fs = require("fs");
const args = process.argv.slice(2), mode = process.env.FAKE_CLAUDE_MODE || "ok";
const out = o => process.stdout.write(JSON.stringify(o) + "\n");

if (args[0] === "--version"){
  if (mode === "noversion") process.exit(3);
  console.log("9.9.9 (Claude Code)"); process.exit(0);
}
if (args[0] === "auth"){
  out({ loggedIn: mode !== "notsigned", authMethod: "claude.ai", email: "someone@example.com", orgName: "Org", subscriptionType: "pro" });
  process.exit(0);
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", d => input += d);
process.stdin.on("end", () => {
  if (process.env.FAKE_CLAUDE_LOG) fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, input, cwd: process.cwd(),
    prompt: (i => i >= 0 && fs.existsSync(args[i + 1]) ? fs.readFileSync(args[i + 1], "utf8") : null)(args.indexOf("--append-system-prompt-file")) }));
  const r = args.indexOf("--resume"), sid = r >= 0 ? args[r + 1] : "11111111-2222-3333-4444-555555555555";
  if (mode === "resume-bad" && r >= 0){
    out({ type: "result", subtype: "error_during_execution", is_error: true, session_id: sid, num_turns: 0 });
    process.stderr.write("No conversation found with session ID: " + sid + "\n"); process.exit(1);
  }
  if (mode === "exit"){ process.stderr.write("line 1\nsomething broke\n"); process.exit(2); }
  out({ type: "system", subtype: "init", session_id: sid, tools: ["mcp__sa-studio__sa_status"], mcp_servers: [{ name: "sa-studio", status: "connected" }] });
  if (mode === "hang"){ setInterval(() => {}, 1000); return; }
  if (mode === "limit"){
    out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1795636200 } });
    out({ type: "result", subtype: "success", is_error: true, result: "You've hit your usage limit", session_id: sid });
    return;
  }
  if (mode === "error"){ out({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login", session_id: sid }); return; }
  const delta = t => out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } } });
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hmm" } } });
  if (mode === "proposal"){   // round 11 M3: an sa_apply result names the proposal (text as js/mcp.js writes it)
    out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t2", name: "mcp__sa-studio__sa_apply", input: { item: "body", ops: [1, 2, 3, 4] } }] } });
    out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", content: [{ type: "text",
      text: "Proposal AI3 on body: 4 ops so far. Nothing is applied until the user accepts in the AI tab; the user saves the file." }] }] } });
  }
  if (mode === "tools"){
    out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "mcp__sa-studio__sa_describe", input: { item: "body" } }] } });
    out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } });
  }
  delta("Echo: "); delta(input);
  out({ type: "assistant", message: { content: [{ type: "text", text: "Echo: " + input }] } });
  out({ type: "something_new_in_a_later_version", x: 1 });
  out({ type: "result", subtype: "success", is_error: false, result: "Echo: " + input, session_id: sid, total_cost_usd: 0.01 });
});

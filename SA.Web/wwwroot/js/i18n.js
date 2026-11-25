// UI strings (round 11): new UI text goes through t("key", vars) in English; the old Thai text moves here in round 14.
//   t("api.stale")              -> the string
//   t("x.y", { n: 3 })          -> "{n}" in the string replaced by 3
//   unknown key                 -> the key itself (easy to spot, never throws)
"use strict";
const I18N = {
  EN: {
    "api.stale": "The server was restarted. Reload the page (F5).",
    // Chat palette (js/chat.js) and its command
    "cmd.ai.chat": "Chat with Claude Code on this PC about the drawing; edits come as proposals",
    "chat.title": "Chat",
    "chat.refresh": "Refresh",
    "chat.new": "New chat",
    "chat.newTip": "Start a new conversation with Claude; earlier messages stay above a divider",
    "chat.newNote": "New chat",
    "chat.clear": "Clear",
    "chat.clearTip": "Delete the whole chat history of this project",
    "chat.clearAsk": "Delete the whole chat history of this project? This cannot be undone.",
    "chat.more": "More",
    "chat.delete": "Delete message",
    "chat.readOnlyNote": "This tab is read-only (the project is open in another tab): you can chat, but this chat is not saved.",
    "chat.noProjectNote": "No project in this tab: the chat is kept until the page closes (save a project to keep it).",
    "chat.saveFailed": "The chat history was not saved: {text}",
    "pack.includeChat": "Include AI chat history ({file})",
    "pack.includeChatTip": "The chat may hold private notes; it is left out unless you tick this.",
    "chat.send": "Send",
    "chat.stop": "Stop",
    "chat.placeholder": "Ask about the drawing or ask for a change (Enter = send, Shift+Enter = new line)",
    "chat.planNote": "The chat runs your own Claude Code. Its use counts against your Claude plan limits.",
    "chat.checking": "Checking Claude Code…",
    "chat.off": "Chat is turned off in this edition.",
    "chat.badReply": "The server sent an answer the page cannot read.",
    "chat.empty": "Ask a question about the open drawing, or ask for a change. Changes arrive as proposals in the AI palette; nothing is saved until you accept and Save.",
    "chat.thinking": "Thinking…",
    "chat.tool": "Using {name}",
    "chat.tool.sa_status": "Reading the open tabs",
    "chat.tool.sa_describe": "Reading the drawing",
    "chat.tool.sa_get_spec": "Reading the drawing data",
    "chat.tool.sa_catalog": "Reading the drawing functions",
    "chat.tool.sa_apply": "Writing a proposal",
    "chat.tool.sa_new": "Starting a new subassembly (proposal)",
    "chat.tool.sa_check": "Checking the drawing",
    "chat.tool.sa_render": "Looking at the picture",
    "chat.tool.sa_scenarios": "Working on scenarios",
    "chat.tool.sa_proposal": "Checking a proposal",
    "chat.tool.sa_code_preview": "Reading the generated code",
    "chat.tool.sa_build_check": "Checking the build",
    "chat.tool.ReadMcpResourceTool": "Reading the drawing guide",
    "chat.tool.ListMcpResourcesTool": "Listing the guides",
    "chat.chip": "Proposal {id}{ops} · {status}",
    "chat.chipTip": "Show this proposal in the AI palette (accept or reject it there)",
    "chat.pstatus.pending": "waiting for you",
    "chat.pstatus.accepted": "accepted",
    "chat.pstatus.rejected": "rejected",
    "chat.pstatus.cancelled": "cancelled",
    "chat.pstatus.expired": "expired",
    "chat.resumed": "The earlier conversation could not be continued, so a new one started with your last messages as context.",
    "chat.err.stopped": "Stopped.",
    "chat.err.timeout": "{text}",
    "chat.err.limit": "Claude plan limit: {text}",
    "chat.err.not-signed-in": "{text} Open a terminal, type claude and sign in, then press Refresh.",
    "chat.err.missing": "{text}",
    "chat.err.network": "{text}",
  }
};
function t(key, vars){
  const s = Object.prototype.hasOwnProperty.call(I18N.EN, key) ? I18N.EN[key] : key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m) : s;
}
if (typeof module !== "undefined") module.exports = { t, I18N };

// Round 11 M2: pure part of the Chat palette (ChatCore in SA.Server/wwwroot/js/chat.js): Markdown is escaped, SSE parsing,
// the reducer that turns streamed events into messages; plus the ai.chat command and the Chat palette registration.
// Run: node SA.Tests/js/chat.test.js
"use strict";
const ChatCore = require("../../SA.Server/wwwroot/js/chat.js");
const Commands = require("../../SA.Server/wwwroot/js/commands.js");
const DockLayout = require("../../SA.Server/wwwroot/js/dock.js");
const { I18N } = require("../../SA.Server/wwwroot/js/i18n.js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const eq = (a, b, what) => { if (a !== b) throw new Error(`${what}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`); };

console.log("Markdown");
test("HTML in the text stays text (no injection), also inside code and lists", () => {
  const h = ChatCore.md('<script>alert(1)</script> <img src=x onerror="y">\n\n- <b>x</b>\n\n```\n<script>\n```');
  ok(!/<script|<img|<b>x/.test(h), h);
  ok(h.includes("&lt;script&gt;") && h.includes("&lt;img src=x onerror=&quot;y&quot;&gt;"), h);
});
test("paragraphs, bold, inline code, bullet and numbered lists, code blocks", () => {
  eq("<p>a <b>b</b> <code>c</code></p><p>d<br>e</p>", ChatCore.md("a **b** `c`\n\nd\ne"), "para");
  eq("<p>Steps:</p><ul><li>one</li><li>two</li></ul>", ChatCore.md("Steps:\n- one\n* two"), "ul");
  eq("<ol><li>x</li><li>y</li></ol>", ChatCore.md("1. x\n2) y"), "ol");
  eq("<p>see</p><pre><code>var a = 1 &lt; 2;\nb();</code></pre><p>end</p>", ChatCore.md("see\n```csharp\nvar a = 1 < 2;\nb();\n```\nend"), "code");
  eq("<p>เส้นนี้คือ <b>ผิวดิน</b></p>", ChatCore.md("เส้นนี้คือ **ผิวดิน**"), "Thai");
});

console.log("\nstream");
test("SSE: events split across chunks, partial event kept for the next chunk", () => {
  let [e, rest] = ChatCore.parseSse('event: text\ndata: {"type":"text","text":"สวัส"}\n\nevent: text\ndata: {"type":"te');
  eq(1, e.length, "first"); eq("สวัส", e[0].text, "thai");
  [e, rest] = ChatCore.parseSse(rest + 'xt","text":"ดี"}\n\nevent: done\ndata: {"type":"done","sessionId":"s1"}\n\n');
  eq(2, e.length, "second"); eq("ดี", e[0].text, "joined"); eq("", rest, "rest");
});
test("reducer: user → streamed text + tool lines → done keeps the session id", () => {
  let s = ChatCore.empty();
  const R = ev => { s = ChatCore.reduce(s, ev, "2026-11-26T09:00:00Z"); };
  R({ type: "user", text: "What is this?" });
  ok(s.busy && s.messages.length === 1 && s.messages[0].role === "user", "user");
  R({ type: "tool", name: "sa_describe", summary: "item body" });
  R({ type: "text", text: "It is " }); R({ type: "text", text: "a slope." });
  eq(2, s.messages.length, "one assistant message");
  eq("It is a slope.", s.messages[1].text, "text");
  eq("sa_describe", s.messages[1].tools[0].name, "tool");
  ok(s.messages[1].pending, "pending");
  R({ type: "done", sessionId: "abc" });
  ok(!s.busy && !s.messages[1].pending && s.sessionId === "abc", "done");
  R({ type: "user", text: "next" }); R({ type: "error", code: "stopped", text: "Stopped." }); R({ type: "done" });
  eq(4, s.messages.length, "new answer after done"); eq("stopped", s.messages[3].error.code, "error"); eq("abc", s.sessionId, "session kept");
});
test("reducer does not change the old state (render compares)", () => {
  const a = ChatCore.empty(), b = ChatCore.reduce(a, { type: "user", text: "x" }, "t");
  ok(a.messages.length === 0 && b !== a, "immutable");
});

console.log("\nround 11 M3");
test("reducer: proposal events become one chip per id (op count updated); a note sits on the answer", () => {
  let s = ChatCore.empty();
  const R = ev => { s = ChatCore.reduce(s, ev, "t"); };
  R({ type: "user", text: "every link needs a code" });
  R({ type: "note", text: "new session" });
  R({ type: "tool", name: "sa_apply", summary: "item body, 4 changes" });
  R({ type: "proposal", id: "AI3", summary: "4 ops" }); R({ type: "proposal", id: "AI3", summary: "6 ops" });
  R({ type: "text", text: "Proposed." }); R({ type: "done", sessionId: "x" });
  const m = s.messages[1];
  eq(1, m.proposals.length, "one chip"); eq("AI3", m.proposals[0].id, "id"); eq("6 ops", m.proposals[0].ops, "ops updated by the later result");
  eq("new session", m.note, "note");
});
test("contextOf: last finished messages before the one being sent, at most 6, no empty or pending ones", () => {
  let s = ChatCore.empty();
  const R = ev => { s = ChatCore.reduce(s, ev, "t"); };
  for (let i = 1; i <= 5; i++){ R({ type: "user", text: "q" + i }); R({ type: "text", text: "a" + i }); R({ type: "done" }); }
  R({ type: "user", text: "q6" }); R({ type: "error", code: "stopped", text: "Stopped." }); R({ type: "done" });
  R({ type: "user", text: "now" });
  const c = ChatCore.contextOf(s);
  eq(6, c.length, "six");
  eq("a3,q4,a4,q5,a5,q6", c.map(x => x.text).join(","), "order, the stopped empty answer skipped, current message left out");
  eq("user", c[1].role, "role");
});
test("toolText: plain phrase for known tools, tool name for others, summary in brackets", () => {
  const { t } = require("../../SA.Server/wwwroot/js/i18n.js");
  eq("Reading the drawing (item body)", ChatCore.toolText(t, "sa_describe", "item body"), "known");
  eq("Using mcp__x__y", ChatCore.toolText(t, "mcp__x__y", ""), "unknown");
  for (const n of ["sa_status", "sa_describe", "sa_get_spec", "sa_catalog", "sa_apply", "sa_new", "sa_check", "sa_render", "sa_scenarios", "sa_proposal", "sa_code_preview", "sa_build_check"])
    ok(I18N.EN["chat.tool." + n], "phrase for " + n);
  for (const s of ["pending", "accepted", "rejected", "cancelled", "expired"]) ok(I18N.EN["chat.pstatus." + s], "status " + s);
});

console.log("\nround 11 M4: history");
test("toHistory / fromHistory: round trip; tool lines, errors, op counts, pending and local notes not saved", () => {
  let s = ChatCore.empty();
  const R = ev => { s = ChatCore.reduce(s, ev, "2026-11-26T09:00:00Z"); };
  R({ type: "user", text: "ลาด 1:2" }); R({ type: "tool", name: "sa_apply" }); R({ type: "proposal", id: "AI3", summary: "4 ops" });
  R({ type: "text", text: "Proposed." }); R({ type: "done", sessionId: "s1" });
  R({ type: "user", text: "again" }); R({ type: "error", code: "stopped", text: "Stopped." }); R({ type: "done" });
  s.messages.push({ id: "local", role: "note", local: true, text: "read-only", tools: [] });
  const h = ChatCore.toHistory(s);
  eq(1, h.version, "version"); eq("s1", h.sessionId, "session");
  eq("m1,m2,m3", h.messages.map(m => m.id).join(","), "ids (empty stopped answer and local note left out)");
  eq(JSON.stringify(["AI3"]), JSON.stringify(h.messages[1].proposals), "proposal ids only");
  ok(!("tools" in h.messages[1]) && !("error" in h.messages[1]), "no tools / errors");
  const back = ChatCore.fromHistory(JSON.parse(JSON.stringify(h)));
  eq("ลาด 1:2|Proposed.|again", back.messages.map(m => m.text).join("|"), "texts");
  eq("AI3", back.messages[1].proposals[0].id, "chip back (expired until the page has it)");
  eq(3, back.seq, "next id continues"); eq("s1", back.sessionId, "session back");
  ok(!back.busy && back.messages.every(m => !m.pending), "nothing pending");
});
test("fromHistory: bad file content = empty chat; unknown roles dropped", () => {
  eq(0, ChatCore.fromHistory(null).messages.length, "null");
  eq(0, ChatCore.fromHistory({ version: 2, messages: [{ id: "m1", role: "user", text: "x" }] }).messages.length, "version");
  eq(1, ChatCore.fromHistory({ version: 1, messages: [{ id: "m1", role: "user", text: "x" }, { id: "m2", role: "system", text: "y" }, { role: "user" }] }).messages.length, "roles");
});
test("New chat: drops the session, adds one divider (not twice), divider never sent as context; delete removes one message", () => {
  let s = ChatCore.empty();
  const R = ev => { s = ChatCore.reduce(s, ev, "t"); };
  R({ type: "user", text: "q1" }); R({ type: "text", text: "a1" }); R({ type: "done", sessionId: "s1" });
  s = ChatCore.newChat(s, "New chat", "t");
  eq(null, s.sessionId, "no session"); eq("note", s.messages[2].role, "divider");
  eq(3, ChatCore.newChat(s, "New chat", "t").messages.length, "no second divider");
  R({ type: "user", text: "q2" });
  eq("q1,a1", ChatCore.contextOf(s).map(m => m.text).join(","), "divider not in context");
  eq("m1,m3,m4", ChatCore.remove(s, "m2").messages.map(m => m.id).join(","), "delete one");
  eq(0, ChatCore.newChat(ChatCore.empty(), "New chat", "t").messages.length, "empty chat: no divider");
});

console.log("\ncommand + palette");
test("ai.chat is in the registry, on the AI ribbon tab, with an English tip from t()", () => {
  const c = Commands.LIST.find(x => x.id === "ai.chat");
  ok(c && c.tip === I18N.EN["cmd.ai.chat.tip"] && !c.keys, "ai.chat");
  const ai = Commands.RIBBON.find(tb => tb.id === "ai");
  ok(ai.panels.some(p => p.items.includes("ai.chat")), "ribbon");
});
test("Chat palette opens on the right with Properties and has a View › Palettes toggle", () => {
  const p = DockLayout.PALETTES.find(x => x.id === "chat");
  ok(p && p.home === "right" && p.on, "palette");
  ok(Commands.LIST.some(x => x.id === "pal.chat"), "toggle");
});
test("every chat.* text used by chat.js exists in the EN table", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../SA.Server/wwwroot/js/chat.js"), "utf8");
  for (const m of src.matchAll(/\bt\("(chat\.[\w.-]+)"/g)) ok(I18N.EN[m[1]] || m[1].endsWith("."), m[1]);   // "chat.err." + code is a prefix
});

console.log("\nround 16b: Markdown");
test("index.html loads markdown-it and mdrender.js before chat.js; the library is vendored with its licence", () => {
  const fs = require("fs"), path = require("path"), www = path.join(__dirname, "../../SA.Server/wwwroot");
  const html = fs.readFileSync(path.join(www, "index.html"), "utf8");
  const at = s => html.indexOf(`<script src="${s}"></script>`);
  ok(at("lib/markdown/markdown-it.min.js") > 0 && at("js/mdrender.js") > at("lib/markdown/markdown-it.min.js") && at("js/chat.js") > at("js/mdrender.js"), "script order");
  for (const f of ["markdown-it.min.js", "LICENSE", "VERSION"]) ok(fs.existsSync(path.join(www, "lib/markdown", f)), f);
});
test("only assistant text goes through MdRender; the user's text stays escaped plain text with its line breaks", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../SA.Server/wwwroot/js/chat.js"), "utf8");
  const body = src.slice(src.indexOf("function bodyHtml"), src.indexOf("function msgHtml"));
  ok(body.includes('if (m.role === "user") return `<p>${ChatCore.esc(m.text).replace(/\\n/g, "<br>")}</p>`;'), body.slice(0, 200));
  ok(body.includes("MdRender.render(m.text, { tr: t })"), "assistant via MdRender");
  ok(src.includes('if (ev.type === "text") renderSoon(); else render();'), "streamed text throttled");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

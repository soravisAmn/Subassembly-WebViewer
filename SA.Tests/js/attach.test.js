// Round 11b M1: pure rules of chat attachments (AttachCore in SA.Server/wwwroot/js/attach.js) and the attachment parts of
// ChatCore (reducer, history round trip, id numbering). Fixtures: SA.Tests/fixtures/chat (synthetic, never project data).
// Run: node SA.Tests/js/attach.test.js
"use strict";
const fs = require("fs"), path = require("path");
const AttachCore = require("../../SA.Server/wwwroot/js/attach.js");
globalThis.AttachCore = AttachCore;
const ChatCore = require("../../SA.Server/wwwroot/js/chat.js");
const { I18N } = require("../../SA.Server/wwwroot/js/i18n.js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: expected ${JSON.stringify(a)}, got ${JSON.stringify(b)}`); };
const fx = name => new Uint8Array(fs.readFileSync(path.join(__dirname, "..", "fixtures", "chat", name)));

console.log("type by content");
test("PNG, JPEG, WebP are found by their bytes", () => {
  eq({ kind: "image", mime: "image/png" }, AttachCore.classify(fx("tiny.png"), "tiny.png"), "png");
  eq({ kind: "image", mime: "image/jpeg" }, AttachCore.classify(fx("tiny.jpg"), "photo.jpeg"), "jpg");
  eq({ kind: "image", mime: "image/webp" }, AttachCore.classify(fx("tiny.webp"), "x.webp"), "webp");
  eq("image/png", AttachCore.classify(fx("tiny.png"), "renamed.txt").mime, "the name does not matter for images");
});
test("a binary renamed .png, an SVG, a GIF are refused", () => {
  eq("type", AttachCore.classify(fx("binary-renamed.png"), "binary-renamed.png").error, "binary");
  eq("type", AttachCore.classify(fx("drawing.svg"), "drawing.svg").error, "svg");
  eq("type", AttachCore.classify(fx("anim.gif"), "anim.gif").error, "gif");
});
test("text: allowed extension + UTF-8 without NUL; BOM removed", () => {
  const c = AttachCore.classify(fx("notes.txt"), "notes.txt");
  eq("text", c.kind, "kind");
  ok(c.text.startsWith("Section notes") && c.text.includes("ดินถม"), c.text);
  eq("notText", AttachCore.classify(fx("with-nul.txt"), "with-nul.txt").error, "NUL");
  eq("notText", AttachCore.classify(new Uint8Array([0x41, 0xC3, 0x28]), "bad.cs").error, "invalid UTF-8");
  eq("type", AttachCore.classify(fx("notes.txt"), "notes.pdf").error, "pdf name");
  for (const e of [".cs", ".txt", ".csv", ".json", ".md", ".dxf"]) eq("text", AttachCore.classify(new TextEncoder().encode("x"), "a" + e.toUpperCase()).kind, e);
});
test("text over 200 KB is refused", () => {
  const big = new Uint8Array(200 * 1024 + 1).fill(0x41);
  eq("tooLarge", AttachCore.classify(big, "big.txt").error, "201 KB");
  eq("text", AttachCore.classify(big.slice(1), "ok.txt").kind, "200 KB");
});

console.log("\nlimits");
test("4 per message, 5 MB each, 8 MB in total", () => {
  const MB = 1024 * 1024;
  eq(null, AttachCore.precheck(1 * MB, 3, 1 * MB), "fourth");
  eq("tooMany", AttachCore.precheck(1, 4, 0).error, "fifth");
  eq("tooLarge", AttachCore.precheck(5 * MB + 1, 0, 0).error, "5 MB");
  eq("total", AttachCore.precheck(4 * MB, 2, 4.5 * MB).error, "8 MB");
});
test("disk guard (M3): refused when the project's chat-files folder has no room; no check when nothing is saved to disk", () => {
  const MB = 1024 * 1024;
  eq("disk", AttachCore.precheck(1 * MB, 0, 0, 0.5 * MB).error, "full");
  eq("disk", AttachCore.precheck(4 * MB, 0, 1 * MB, 2 * MB).error, "big image counts as 1.5 MB after resizing");
  eq(null, AttachCore.precheck(4 * MB, 0, 0, 2 * MB), "fits after resizing");
  eq(null, AttachCore.precheck(1 * MB, 0, 0, null), "read-only / no project");
  ok(I18N.EN["chat.att.disk"].includes("Clear old chat history"), "message");
  ok(I18N.EN["pack.chatFiles"], "pack label");
});

console.log("\nresize");
test("long edge 1568, then 1280 and 1024; aspect kept; small images keep their size", () => {
  eq([{ w: 1568, h: 784, long: 1568, reduced: false }, { w: 1280, h: 640, long: 1280, reduced: true }, { w: 1024, h: 512, long: 1024, reduced: true }],
     AttachCore.sizes(3200, 1600), "wide");
  eq({ w: 882, h: 1568 }, (s => ({ w: s.w, h: s.h }))(AttachCore.sizes(1080, 1920)[0]), "tall");
  eq([{ w: 800, h: 600, long: 800, reduced: false }], AttachCore.sizes(800, 600), "small: one size, never enlarged");
  eq([{ w: 1400, h: 700, long: 1400, reduced: false }, { w: 1280, h: 640, long: 1280, reduced: true }, { w: 1024, h: 512, long: 1024, reduced: true }],
     AttachCore.sizes(1400, 700), "between");
});
test("PNG / WebP → PNG, JPEG stays JPEG", () => {
  eq("image/png", AttachCore.outMime("image/png"), "png"); eq("image/png", AttachCore.outMime("image/webp"), "webp");
  eq("image/jpeg", AttachCore.outMime("image/jpeg"), "jpeg");
});

console.log("\nnames and ids");
test("names: no control characters, no path, at most 80 characters", () => {
  eq("evil.png", AttachCore.cleanName("C:\\x\\..\\ev\u0007il.png"), "path + control");
  const n = AttachCore.cleanName("a".repeat(200) + ".png");
  ok(n.length <= 80 && n.endsWith(".png"), n);
  eq("attachment", AttachCore.cleanName("  "), "empty");
});
test("ids continue after the highest, also after a reload and New chat", () => {
  eq("A1", AttachCore.nextId([]), "first");
  eq("A8", AttachCore.nextId(["A2", "A7", "x", "A3"]), "after A7");
  const h = { version: 1, sessionId: "s", messages: [
    { id: "m1", role: "user", text: "see", attachments: [{ id: "A1", name: "a.png", kind: "image", mime: "image/png", size: 10, w: 2, h: 2 }] },
    { id: "m2", role: "note", text: "New chat" },
    { id: "m3", role: "user", text: "and", attachments: [{ id: "A4", name: "b.cs", kind: "text", mime: "text/plain", size: 3 }] } ] };
  const st = ChatCore.fromHistory(h);
  eq(["A1", "A4"], ChatCore.attachIds(st), "ids");
  eq("A5", AttachCore.nextId(ChatCore.attachIds(st)), "next");
});
test("size text", () => {
  eq("512 B", AttachCore.fmtSize(512), "B"); eq("240 KB", AttachCore.fmtSize(240 * 1024), "KB"); eq("1.5 MB", AttachCore.fmtSize(1.5 * 1024 * 1024), "MB");
});

console.log("\nchat state");
test("reducer keeps the attachment metadata on the user message", () => {
  const a = [AttachCore.meta({ id: "A1", name: "s.png", kind: "image", mime: "image/png", size: 99, w: 10, h: 5, reduced: 1024, url: "data:..." })];
  const s = ChatCore.reduce(ChatCore.empty(), { type: "user", text: "what is this", attachments: a }, "t");
  eq([{ id: "A1", name: "s.png", kind: "image", mime: "image/png", size: 99, w: 10, h: 5, reduced: 1024 }], s.messages[0].attachments, "meta (no data URL)");
  ok(!("attachments" in ChatCore.reduce(ChatCore.empty(), { type: "user", text: "x", attachments: [] }, "t").messages[0]), "none = no field");
});
test("history round trip; bad entries dropped; old files without attachments load", () => {
  let s = ChatCore.reduce(ChatCore.empty(), { type: "user", text: "q", attachments: [{ id: "A2", name: "b.cs", kind: "text", mime: "text/plain", size: 3 }] }, "t");
  s = ChatCore.reduce(s, { type: "done", sessionId: "s1" }, "t");
  const h = JSON.parse(JSON.stringify(ChatCore.toHistory(s)));
  eq([{ id: "A2", name: "b.cs", kind: "text", mime: "text/plain", size: 3 }], h.messages[0].attachments, "saved");
  eq(h, ChatCore.toHistory(ChatCore.fromHistory(h)), "round trip");
  const bad = ChatCore.fromHistory({ version: 1, messages: [{ id: "m1", role: "user", text: "x", attachments: [{ id: "../x", kind: "image" }, { id: "A3", kind: "exe" }, { id: "A4", kind: "image", name: "<b>.png", w: "2", h: 3, size: 5 }] }] });
  eq([{ id: "A4", name: "<b>.png", kind: "image", mime: "", size: 5, w: 2, h: 3 }], bad.messages[0].attachments, "cleaned");
  ok(!("attachments" in ChatCore.fromHistory({ version: 1, messages: [{ id: "m1", role: "user", text: "old" }] }).messages[0]), "old file");
  ok(!("attachments" in ChatCore.fromHistory({ version: 1, messages: [{ id: "m1", role: "assistant", text: "a", attachments: [{ id: "A1", kind: "text" }] }] }).messages[0]), "assistant has none");
});

console.log("\nsa_attachment (M2)");
test("text in parts of 40 000 chars: every part states range, total and next offset; the last says end", () => {
  const a = { id: "A2", name: "big.cs", kind: "text", text: "x".repeat(95000) };
  const p0 = AttachCore.textPart(a, 0), p1 = AttachCore.textPart(a, 40000), p2 = AttachCore.textPart(a, 80000);
  ok(p0.startsWith('A2 "big.cs" (text file, chars 0-40000 of 95000, next offset 40000)\n'), p0.slice(0, 90));
  ok(p0.endsWith("[chars 0-40000 of 95000; the rest is not shown: call sa_attachment with offset=40000]"), p0.slice(-90));
  eq(40000, p0.slice(p0.indexOf("\n") + 1, p0.lastIndexOf("\n[")).length, "part size");
  ok(p1.includes("chars 40000-80000 of 95000, next offset 80000"), p1.slice(0, 90));
  ok(p2.includes("chars 80000-95000 of 95000, next offset: none (end of file)") && !p2.includes("the rest is not shown"), p2.slice(0, 90));
  ok(p0.length < 50000, "below Claude Code's 50 000-character spill");
});
test("text: small file whole; bad / big offsets clamp; a surrogate pair is never split", () => {
  const s = AttachCore.textPart({ id: "A1", name: "n.md", text: "สวัสดี" }, undefined);
  eq('A1 "n.md" (text file, chars 0-6 of 6, next offset: none (end of file))\nสวัสดี', s, "whole");
  ok(AttachCore.textPart({ id: "A1", name: "n", text: "abc" }, -5).includes("chars 0-3"), "negative");
  ok(AttachCore.textPart({ id: "A1", name: "n", text: "abc" }, 99).includes("chars 3-3 of 3"), "past the end");
  const t = "a".repeat(39999) + "😀" + "b";
  ok(AttachCore.textPart({ id: "A1", name: "n", text: t }, 0).includes("chars 0-39999 of 40002, next offset 39999"), "surrogate");
});
test("image result: base64 and type from the stored data URL; unknown id lists the chat's ids", () => {
  eq({ text: 'A1 "s.png" (image, 4x2 px)', image: "iVBORw0KGgo=", mime: "image/png" },
     AttachCore.imagePart({ id: "A1", name: "s.png", kind: "image", w: 4, h: 2, url: "data:image/png;base64,iVBORw0KGgo=" }), "png");
  eq("image/jpeg", AttachCore.imagePart({ id: "A2", name: "p.jpg", w: 1, h: 1, url: "data:image/jpeg;base64,/9j/" }).mime, "jpeg");
  eq(null, AttachCore.imagePart({ id: "A3", url: "" }), "no data");
  eq("No attachment A5 in this chat. Attachments: A1, A2.", AttachCore.missing("A5", ["A1", "A2"]), "missing");
  eq("No attachment A1 in this chat. Attachments: none.", AttachCore.missing("A1", []), "none");
});
test("the chat sends attachment metadata with the message, and the tool line is known", () => {
  const src = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/chat.js"), "utf8");
  ok(/JSON\.stringify\(\{ message: text, sessionId, context, attachments \}\)/.test(src), "request body");
  ok(I18N.EN["chat.tool.sa_attachment"], "tool text");
  const mcp = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/mcp.js"), "utf8");
  ok(/async sa_attachment\(a\)/.test(mcp) && mcp.includes("ChatCore.attachIds(Chat.state)"), "page handler sees only sent attachments");
});

console.log("\npage text");
test("file names are escaped (never HTML)", () => {
  eq("&lt;img src=x onerror=&quot;y&quot;&gt;.png", ChatCore.esc(AttachCore.cleanName('<img src=x onerror="y">.png')), "esc");
});
test("every t() key used in attach.js exists in the English table", () => {
  const src = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/attach.js"), "utf8") + fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/chat.js"), "utf8");
  const keys = [...src.matchAll(/\bt\("(chat\.att\.[\w.-]+)"/g)].map(m => m[1]);
  ok(keys.length >= 10, "found " + keys.length);
  for (const k of keys) ok(I18N.EN[k], k);
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

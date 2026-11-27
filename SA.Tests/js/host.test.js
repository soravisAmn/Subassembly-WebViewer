// Round 13: js/host.js — the desktop shell bridge exists only when the shell announced itself; web fallback everywhere else
// Run: node SA.Tests/js/host.test.js
"use strict";
const SaHost = require("../../SA.Server/wwwroot/js/host.js");

let passed = 0, failed = 0;
const tests = [];
function test(name, body){ tests.push([name, body]); }
const ok = (c, what) => { if (!c) throw new Error(what); };
const eq = (exp, act, what) => { const a = JSON.stringify(act), e = JSON.stringify(exp); if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`); };

const clean = { projectDirty: false, projectName: "", drawings: 0, code: false, handle: "h1" };
const NATIVE = () => ({ host: { nativeDialogs: true } }), NO_NATIVE = () => ({ host: { nativeDialogs: false } });
// a fake WebView2: records posts; reply(id, …) answers like the shell
function fakeShell(over){
  const sent = [], listeners = [];
  const w = Object.assign({ __saShell: { version: 1 }, chrome: { webview: {
    postMessage: m => sent.push(JSON.parse(JSON.stringify(m))),
    addEventListener: (k, f) => { if (k === "message") listeners.push(f); } } } }, over);
  const reply = d => listeners.forEach(f => f({ data: d }));
  return { w, sent, reply };
}
const webCalls = [];
const web = o => { webCalls.push(o.mode); return Promise.resolve("web:" + o.mode); };
const tick = () => new Promise(r => setTimeout(r, 0));

console.log("host bridge");
test("node / plain browser: no bridge (SaHost.present false, no window.saHost); fileDialog and nativeDialogs fall back", () => {
  eq(false, SaHost.present, "present");
  eq("undefined", typeof globalThis.saHost, "global");
  eq(false, SaHost.nativeDialogs(), "native");
});
test("no shell announcement, or no chrome.webview, or a broken one: null (web fallback)", () => {
  eq(null, SaHost.make({}, () => clean, NATIVE, web), "empty window");
  eq(null, SaHost.make({ chrome: { webview: { postMessage(){} } } }, () => clean, NATIVE, web), "WebView2 without the shell (another app)");
  eq(null, SaHost.make({ __saShell: { version: 1 } }, () => clean, NATIVE, web), "announcement without WebView2 (a page faking it)");
  eq(null, SaHost.make({ __saShell: "yes", chrome: { webview: { postMessage(){} } } }, () => clean, NATIVE, web), "not an object");
  eq(null, SaHost.make({ __saShell: {}, chrome: { webview: {} } }, () => clean, NATIVE, web), "no postMessage");
});
test("inside the shell: hasUnsaved summary, project handle, fresh flag", () => {
  let st = clean;
  const h = SaHost.make(fakeShell().w, () => st, NATIVE, web);
  ok(h && h.present, "present");
  eq(false, h.fresh, "fresh default");
  eq("", h.hasUnsaved(), "nothing unsaved");
  eq("h1", h.projectHandle(), "handle");
  st = { ...clean, projectDirty: true, projectName: "SR03", drawings: 2, code: true };
  eq("project SR03 *, 2 drawing(s) not saved to .cs (●), the code editor", h.hasUnsaved(), "all");
  st = { ...clean, projectDirty: true, handle: null };
  eq("the workspace (no project file yet)", h.hasUnsaved(), "no project file");
  eq(null, h.projectHandle(), "no handle");
  eq(true, SaHost.make(fakeShell({ __saShell: { version: 1, fresh: true } }).w, () => clean, NATIVE, web).fresh, "fresh window");
  eq(false, SaHost.make(fakeShell({ __saShell: { version: 1, fresh: "yes" } }).w, () => clean, NATIVE, web).fresh, "fresh must be true");
});
test("newWindow / openExternal post one fixed message each; a throwing postMessage is swallowed", () => {
  const f = fakeShell();
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  h.newWindow(); h.openExternal("https://example.com/x");
  eq([{ sa: "newWindow" }, { sa: "openExternal", url: "https://example.com/x" }], f.sent, "messages");
  const g = SaHost.make({ __saShell: { version: 1 }, chrome: { webview: { postMessage(){ throw new Error("gone"); } } } }, () => clean, NATIVE, web);
  g.newWindow();
});
test("calls: request ids, the reply resolves its own call only, cancel = null, error rejects", async () => {
  const f = fakeShell();
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  const a = h.openFile({ title: "Open project", exts: [".assembly.json"], start: "D:\\p" });
  const b = h.pickFolder({ title: "Copy to" });
  eq([{ sa: "call", id: 1, op: "openFile", args: { title: "Open project", exts: [".assembly.json"], start: "D:\\p" } },
      { sa: "call", id: 2, op: "pickFolder", args: { title: "Copy to", start: "" } }], f.sent, "requests");
  f.reply({ sa: "reply", id: 2, ok: true, value: null });            // cancelled
  f.reply({ sa: "reply", id: 99, ok: true, value: "x" });            // unknown id: ignored
  f.reply({ sa: "other", id: 1, ok: true, value: "x" });             // not a reply: ignored
  f.reply({ sa: "reply", id: 1, ok: true, value: "D:\\p\\SR03.assembly.json" });
  eq("D:\\p\\SR03.assembly.json", await a, "open");
  eq(null, await b, "cancel");
  f.reply({ sa: "reply", id: 1, ok: true, value: "late duplicate" });   // already answered: ignored
  const c = h.copyText("diag");
  f.reply({ sa: "reply", id: 3, ok: false, error: "clipboard busy" });
  let err = null; try{ await c; }catch(e){ err = e.message; }
  eq("clipboard busy", err, "error");
});
test("arguments are trimmed to the listed fields and limits (no other keys reach the shell)", () => {
  const f = fakeShell();
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  h.saveFile({ title: "x".repeat(500), name: "n".repeat(400), exts: [".zip", "bad", ".a b", ".assembly.json", 5], start: 7, extra: "no" });
  const a = f.sent[0].args;
  eq(["title", "name", "exts", "start"], Object.keys(a), "keys");
  eq(200, a.title.length, "title cut"); eq(255, a.name.length, "name cut"); eq([".zip", ".assembly.json"], a.exts, "exts"); eq("", a.start, "start not a string");
});
test("fileDialog: native open / save (extension added) / folder + name (prompt); web when the host has no native dialogs", async () => {
  const f = fakeShell({ prompt: () => "  SR04 ", alert(){} });
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  const o = h.fileDialog({ title: "Open project", mode: "open", exts: [".assembly.json"], start: "D:\\p" });
  await tick(); f.reply({ sa: "reply", id: 1, ok: true, value: "D:\\p\\a.assembly.json" });
  eq("D:\\p\\a.assembly.json", await o, "open");
  const s = h.fileDialog({ title: "Save project as", mode: "save", exts: [".assembly.json"], name: "SR03" });
  await tick(); eq("SR03.assembly.json", f.sent[1].args.name, "ext added");
  f.reply({ sa: "reply", id: 2, ok: true, value: "D:\\q\\SR03.assembly.json" });
  eq("D:\\q\\SR03.assembly.json", await s, "save");
  const n = h.fileDialog({ title: "New project", mode: "folder", nameLabel: "Project name", name: "" });
  await tick(); f.reply({ sa: "reply", id: 3, ok: true, value: "D:\\work" });
  eq({ dir: "D:\\work", name: "SR04" }, await n, "folder + name");
  webCalls.length = 0;
  const off = SaHost.make(fakeShell().w, () => clean, NO_NATIVE, web);
  eq("web:open", await off.fileDialog({ mode: "open" }), "no native dialogs = web");
  eq(["open"], webCalls, "web called");
});
test("fileDialog dir (round 15, Browser › Add folder…): native folder picker, no name asked; web without native dialogs", async () => {
  let asked = 0;
  const f = fakeShell({ prompt: () => { asked++; return "x"; }, alert(){} });
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  const d = h.fileDialog({ title: "Add a folder to the Browser", mode: "dir" });
  await tick(); eq("pickFolder", f.sent[0].op, "op");
  f.reply({ sa: "reply", id: 1, ok: true, value: "D:\SA-Library" });
  eq("D:\SA-Library", await d, "path"); eq(0, asked, "no name prompt");
  const c = h.fileDialog({ mode: "dir" });
  await tick(); f.reply({ sa: "reply", id: 2, ok: true, value: null });
  eq(null, await c, "cancel");
  webCalls.length = 0;
  eq("web:dir", await SaHost.make(fakeShell().w, () => clean, NO_NATIVE, web).fileDialog({ mode: "dir" }), "web dialog");
});
test("fileDialog: cancel = null (no web dialog after it); a failing bridge falls back to the web dialog", async () => {
  webCalls.length = 0;
  const f = fakeShell({ prompt: () => "", alert(){} });
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  const c = h.fileDialog({ mode: "save", exts: [".zip"], name: "p" });
  await tick(); f.reply({ sa: "reply", id: 1, ok: true, value: null });
  eq(null, await c, "cancel");
  const e = h.fileDialog({ mode: "open" });
  await tick(); f.reply({ sa: "reply", id: 2, ok: false, error: "dialog failed" });
  eq("web:open", await e, "error -> web");
  const nameCancel = h.fileDialog({ mode: "folder" });
  await tick(); f.reply({ sa: "reply", id: 3, ok: true, value: "D:\\w" });
  eq(null, await nameCancel, "empty name = cancel");
  eq(["open"], webCalls, "web only after the error");
  const broken = SaHost.make({ __saShell: { version: 1 }, chrome: { webview: { postMessage(){ throw new Error("gone"); } } } }, () => clean, NATIVE, web);
  eq("web:save", await broken.fileDialog({ mode: "save", exts: [] }), "post failed -> web");
});
test("fileDialog folder: a bad project name is refused and asked again", async () => {
  const names = ["a/b", "ok name"], alerts = [];
  const f = fakeShell({ prompt: () => names.shift(), alert: m => alerts.push(m) });
  const h = SaHost.make(f.w, () => clean, NATIVE, web);
  const n = h.fileDialog({ mode: "folder" });
  await tick(); f.reply({ sa: "reply", id: 1, ok: true, value: "D:\\w" });
  eq({ dir: "D:\\w", name: "ok name" }, await n, "second name");
  eq(1, alerts.length, "one warning");
});

(async () => {
  for (const [name, body] of tests){
    try{ await body(); passed++; console.log("  PASS  " + name); }
    catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
  }
  console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
  process.exitCode = failed ? 1 : 0;
})();

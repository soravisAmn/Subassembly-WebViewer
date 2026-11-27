// Saved palette layout of round 9 (SA.Server/wwwroot/js/dock.js, DockLayout): a broken / old layout falls back to the default
// Run: node SA.Tests/js/dock.test.js
"use strict";
const fs = require("fs"), path = require("path");
const DockLayout = require("../../SA.Server/wwwroot/js/dock.js");
const Commands = require("../../SA.Server/wwwroot/js/commands.js");
const real = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/round9/dock-layout.json"), "utf8"));   // saved by the page (Log floated)

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const copy = o => JSON.parse(JSON.stringify(o));

console.log("saved layout");
test("a layout saved by the page is accepted (object or JSON text)", () => {
  ok(DockLayout.parseSaved(real), "object");
  ok(DockLayout.parseSaved(JSON.stringify(real)), "text");
  ok(DockLayout.parseSaved(real).floatingGroups.length === 1, "floating group kept");
});
test("broken JSON, nothing, or not an object → default", () => {
  for (const bad of [null, undefined, "", "{bad json", "42", 42, "[]", true]) ok(DockLayout.parseSaved(bad) === null, JSON.stringify(bad));
});
test("another version → default", () => {
  const o = copy(real); o.v = DockLayout.VERSION + 1; ok(DockLayout.parseSaved(o) === null, "newer");
  const p = copy(real); delete p.v; ok(DockLayout.parseSaved(p) === null, "no version");
});
test("no workspace panel, an unknown palette, or a component that is not its id → default", () => {
  const a = copy(real); delete a.layout.panels.main; ok(DockLayout.parseSaved(a) === null, "no main");
  const b = copy(real); b.layout.panels.library = { id: "library", contentComponent: "library" }; ok(DockLayout.parseSaved(b) === null, "unknown");
  const c = copy(real); c.layout.panels.tree.contentComponent = "props"; ok(DockLayout.parseSaved(c) === null, "component");
});
test("a tab in the grid / a floating group without its panel → default", () => {
  const a = copy(real); delete a.layout.panels.scenarios; ok(DockLayout.parseSaved(a) === null, "grid view");
  const b = copy(real); delete b.layout.panels.log; ok(DockLayout.parseSaved(b) === null, "floating view");
  const c = copy(real); delete c.layout.grid; ok(DockLayout.parseSaved(c) === null, "no grid");
});

console.log("palettes");
test("palettes of prompt-9 §3 + Style (round 10) + Chat (round 11) + Browser (round 15) + Underlays (round 16), each with a View › Palettes toggle; Code is not in the default layout", () => {
  const ids = DockLayout.PALETTES.map(p => p.id).join(",");
  ok(ids === "tree,scenarios,browser,props,style,chat,underlay,code,msg,log,pts,logic,ai", ids);
  const u = DockLayout.PALETTES.find(p => p.id === "underlay");
  ok(!u.on && u.home === "right" && u.needs === "underlay", "round 16: Underlays beside Properties, not in the default layout");
  const b = DockLayout.PALETTES.find(p => p.id === "browser");
  ok(b.on && b.home === "left" && b.title === "Browser", "Browser beside Workspace in the default layout");
  for (const p of DockLayout.PALETTES) ok(Commands.get("pal." + p.id), "no toggle for " + p.id);
  ok(Commands.get("pal.reset"), "Reset layout");
  ok(!DockLayout.PALETTES.find(p => p.id === "code").on, "Code opens by Ctrl+E");
  ok(DockLayout.PALETTES.filter(p => p.home === "bottom").length === 5, "5 result palettes under the workspace");
});

// round 12: editions — Chat needs ai, AI (proposals) needs mcp; a layout saved by the desktop edition restores in the web edition
console.log("editions");
const eqd = (exp, act, what) => { if (exp !== act) throw new Error(`${what}: expected ${JSON.stringify(exp)}, got ${JSON.stringify(act)}`); };
const none = () => false, all = () => true;
test("Chat, AI, Browser and Underlays palettes depend on a feature; the others never", () => {
  eqd("ai", DockLayout.PALETTES.find(p => p.id === "chat").needs, "chat");
  eqd("mcp", DockLayout.PALETTES.find(p => p.id === "ai").needs, "ai");
  for (const p of DockLayout.PALETTES) ok(DockLayout.allowed(p.id, all), p.id + " desktop");
  eqd("browser", DockLayout.PALETTES.find(p => p.id === "browser").needs, "browser");
  eqd("browser,chat,underlay,ai", DockLayout.PALETTES.filter(p => !DockLayout.allowed(p.id, none)).map(p => p.id).join(), "every feature off");
  // round 15 / 16: the web edition keeps the Browser and the Underlays (features on in both editions)
  eqd("chat,ai", DockLayout.PALETTES.filter(p => !DockLayout.allowed(p.id, n => n === "browser" || n === "underlay")).map(p => p.id).join(), "web hides");
  ok(DockLayout.allowed("main", none), "workspace");
});
test("a saved layout with a hidden palette (AI) is still accepted; only that palette is closed after restoring", () => {
  const l = DockLayout.parseSaved(copy(real));
  ok(l, "layout accepted");
  eqd("ai", DockLayout.hiddenIn(l, none).join(), "web closes");
  eqd("", DockLayout.hiddenIn(l, all).join(), "desktop closes nothing");
  eqd("", DockLayout.hiddenIn(null, none).join(), "no layout");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

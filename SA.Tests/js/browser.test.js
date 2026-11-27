// Round 15 M2: the Browser palette's pure part (SA.Server/wwwroot/js/browser.js, BrowserModel) and its strings
// Run: node SA.Tests/js/browser.test.js
"use strict";
const fs = require("fs"), path = require("path");
const M = require("../../SA.Server/wwwroot/js/browser.js");
const { I18N } = require("../../SA.Server/wwwroot/js/i18n.js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const eq = (exp, act, what) => { const a = JSON.stringify(act), e = JSON.stringify(exp); if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`); };

// a state as the page holds it after /api/browser/roots and some /api/browser/list answers
function sample(){
  const st = M.create();
  st.roots = [
    { id: "project", name: "SR03", kind: "project", path: "D:\\SA-Projects\\SR03", exists: true },
    { id: "r00000001", name: "SA-Library", kind: "library", path: "D:\\SA-Library", exists: true },
    { id: "r00000002", name: "Team", kind: "shared", path: "\\\\server\\design\\SA\\", exists: false, error: "folder not reachable" }
  ];
  st.nodes[M.key("r00000001", "")] = { folders: [{ name: "Fence", dir: "Fence", count: 3 }, { name: "Walls", dir: "Walls", count: null }],
                                       files: [{ name: "Gate.cs", file: "Gate.cs", size: 2048, hasPng: true }] };
  st.nodes[M.key("r00000001", "Fence")] = { folders: [{ name: "Old", dir: "Fence\\Old", count: 0 }],
                                            files: [{ name: "Fence.cs", file: "Fence\\Fence.cs", size: 1024, hasPng: true },
                                                    { name: "Post.cs", file: "Fence\\Post.cs", size: 512, hasPng: false }] };
  st.nodes[M.key("r00000001", "Fence\\Old")] = { folders: [], files: [] };
  return st;
}
const keys = st => M.rows(st).map(r => r.key).join(" ");

console.log("tree");
test("keys: root|dir, split and parent", () => {
  eq("r1|a\\b", M.key("r1", "a\\b"), "key");
  eq({ root: "r1", dir: "a\\b" }, M.split("r1|a\\b"), "split");
  eq("r1|a", M.parentKey("r1|a\\b"), "parent"); eq("r1|", M.parentKey("r1|a"), "parent of a top folder"); eq(null, M.parentKey("r1|"), "root has none");
});
test("rows: roots only while closed; an unreachable root shows its error and cannot open", () => {
  const st = sample();
  eq("project| r00000001| r00000002|", keys(st), "closed");
  const team = M.rows(st)[2];
  ok(team.error === "folder not reachable" && !team.expandable && team.kind === "shared", "gone root");
  st.open.add("r00000002|"); ok(!M.rows(st)[2].open && M.rows(st).length === 3, "opening a gone root shows nothing");
});
test("rows: open nodes show children depth first with counts; a node not read yet is expandable; an empty one is not", () => {
  const st = sample();
  st.open.add("r00000001|"); st.open.add("r00000001|Fence");
  eq("project| r00000001| r00000001|Fence r00000001|Fence\\Old r00000001|Walls r00000002|", keys(st), "order");
  const r = Object.fromEntries(M.rows(st).map(x => [x.key, x]));
  eq([1, 2], [r["r00000001|Fence"].depth, r["r00000001|Fence\\Old"].depth], "depths");
  eq(3, r["r00000001|Fence"].count, "count"); eq(null, r["r00000001|Walls"].count, "slow count = null");
  ok(r["r00000001|Walls"].expandable, "Walls not read yet"); ok(!r["r00000001|Fence\\Old"].expandable, "Old has no sub-folders");
  ok(r["r00000001|Fence"].open && !r["r00000001|Walls"].open, "open flags");
});
test("rows: an open node that is loading or failed gets one note row under it", () => {
  const st = sample();
  st.open.add("project|"); st.nodes["project|"] = { loading: true };
  st.open.add("r00000001|"); st.open.add("r00000001|Walls"); st.nodes["r00000001|Walls"] = { error: "the folder did not answer within 5 s" };
  const notes = M.rows(st).filter(r => r.kind === "note");
  eq(["project|#note", "r00000001|Walls#note"], notes.map(n => n.key), "notes");
  eq(["loading", "error"], notes.map(n => n.note), "kinds"); eq(2, notes[1].depth, "under Walls");
});
test("path line: root name + relative folder, full path as tooltip (UNC and trailing separators)", () => {
  const st = sample();
  eq({ text: "SA-Library\\Fence\\Old", full: "D:\\SA-Library\\Fence\\Old" }, M.pathLine(st, "r00000001|Fence\\Old"), "library");
  eq({ text: "SR03", full: "D:\\SA-Projects\\SR03" }, M.pathLine(st, "project|"), "root");
  eq("\\\\server\\design\\SA\\Walls", M.pathLine(st, "r00000002|Walls").full, "UNC with trailing separator");
  eq(null, M.pathLine(st, "r99999999|x"), "unknown root"); eq(null, M.pathLine(st, null), "nothing selected");
});

console.log("tiles and search");
test("tiles of the selected folder: one per .cs with hasPng, keyed by root + file; nothing until it is read", () => {
  const st = sample();
  eq(null, M.tiles(st), "no selection");
  st.sel = "r00000001|Walls"; eq(null, M.tiles(st), "not read yet");
  st.sel = "r00000001|Fence";
  eq([["r00000001|Fence\\Fence.cs", true], ["r00000001|Fence\\Post.cs", false]], M.tiles(st).map(x => [x.key, x.hasPng]), "tiles");
  st.sel = "r00000001|Fence\\Old"; eq([], M.tiles(st), "empty folder");
});
test("search results flatten to name + where (root name \\ folder)", () => {
  const res = { ok: true, truncated: false, results: [
    { root: "r00000001", rootName: "SA-Library", file: "Fence\\Fence.cs", dir: "Fence", name: "Fence.cs", hasPng: true },
    { root: "project", rootName: "SR03", file: "Fence2.cs", dir: "", name: "Fence2.cs", hasPng: false }] };
  eq([["SA-Library\\Fence", "r00000001|Fence\\Fence.cs", true], ["SR03", "project|Fence2.cs", false]],
     M.flatten(res).map(x => [x.where, x.key, x.hasPng]), "flat");
  eq([], M.flatten(null), "no answer");
});

console.log("keyboard, collapse, remembered state");
test("keyboard: arrows move, Right opens then enters, Left closes then goes to the parent, Enter toggles, notes skipped", () => {
  const st = sample();
  eq({ sel: "project|" }, M.move(st, "ArrowDown"), "first");
  st.sel = "r00000001|";
  eq({ open: "r00000001|" }, M.move(st, "ArrowRight"), "open");
  st.open.add("r00000001|");
  eq({ sel: "r00000001|Fence" }, M.move(st, "ArrowRight"), "enter child");
  st.sel = "r00000001|Fence";
  eq({ sel: "r00000001|" }, M.move(st, "ArrowLeft"), "parent");
  eq({ sel: "r00000001|Walls" }, M.move(st, "ArrowDown"), "down");
  eq({ open: "r00000001|Fence" }, M.move(st, "Enter"), "enter opens");
  st.open.add("r00000001|Fence");
  eq({ close: "r00000001|Fence" }, M.move(st, "ArrowLeft"), "left closes");
  eq({ sel: "r00000002|" }, M.move(st, "End"), "end"); eq({ sel: "project|" }, M.move(st, "Home"), "home");
  st.open.add("project|"); st.nodes["project|"] = { loading: true }; st.sel = "project|";
  eq({ sel: "r00000001|" }, M.move(st, "ArrowDown"), "note row skipped");
  st.sel = "r00000002|"; eq({}, M.move(st, "ArrowRight"), "gone root does not open");
  eq({}, M.move(M.create(), "ArrowDown"), "empty tree");
});
test("Collapse all closes every node and moves the selection up to its root", () => {
  const st = sample();
  st.open.add("r00000001|"); st.open.add("r00000001|Fence"); st.sel = "r00000001|Fence\\Old";
  M.collapseAll(st);
  eq(0, st.open.size, "closed"); eq("r00000001|", st.sel, "selection");
});
test("remembered per tab: save / restore keeps only keys of roots that exist; prune and forget after root changes", () => {
  const st = sample();
  st.open.add("r00000001|"); st.open.add("r00000001|Fence"); st.sel = "r00000001|Fence";
  const saved = JSON.parse(JSON.stringify(M.save(st)));
  eq({ sel: "r00000001|Fence", open: ["r00000001|", "r00000001|Fence"] }, saved, "saved");
  const st2 = sample();
  M.restore(st2, { sel: "r12345678|x", open: ["r00000001|Fence", "r12345678|", 5, null] });
  eq(["r00000001|Fence"], [...st2.open], "known keys only"); eq(null, st2.sel, "unknown selection dropped");
  M.restore(st2, "garbage"); M.restore(st2, null);
  const st3 = sample(); st3.open.add("r00000001|Fence"); st3.sel = "r00000001|Fence"; st3.tile = "r00000001|Fence\\Post.cs";
  st3.roots = st3.roots.filter(r => r.id !== "r00000001"); M.prune(st3);
  ok(!st3.open.size && st3.sel === null && st3.tile === null && !Object.keys(st3.nodes).length, "removed root forgotten");
  const st4 = sample(); M.forget(st4, "r00000001"); eq([], Object.keys(st4.nodes), "forget");
});

console.log("using an object (M3)");
test("drop / double-click → action: no project file = Save first, read-only tab, Edit mode, else add", () => {
  eq("needProject", M.useAction({ hasProject: false }), "scratch"); eq("needProject", M.useAction(null), "nothing");
  eq("readOnly", M.useAction({ hasProject: true, readOnly: true }), "read-only");
  eq("editing", M.useAction({ hasProject: true, editing: true }), "edit");
  eq("add", M.useAction({ hasProject: true }), "add");
});
test("drag payload: only { root, file .cs } from the palette; anything else is ignored", () => {
  eq({ root: "r00000001", file: "Fence\\Fence.cs", name: "Fence.cs" }, M.parsePayload(JSON.stringify({ root: "r00000001", file: "Fence\\Fence.cs" })), "name from file");
  for (const bad of ["", "x", "null", JSON.stringify({ root: 1, file: "a.cs" }), JSON.stringify({ root: "r", file: "a.png" }), JSON.stringify({ file: "a.cs" })])
    eq(null, M.parsePayload(bad), "bad " + bad);
  ok(M.DRAG === "application/x-sa-browser", "own type (OS file drops never reach it)");
});
test("drop on the workspace tree: the assembly row, an item's assembly, else the current assembly (null)", () => {
  const asmOfItem = id => id === "i1" ? { id: "a2" } : null;
  eq("a1", M.dropAsm({ type: "asm", asm: "a1" }, asmOfItem), "assembly row");
  eq("a2", M.dropAsm({ type: "item", item: "i1" }, asmOfItem), "item row");
  eq(null, M.dropAsm({ type: "item", item: "i9" }, asmOfItem), "unknown item");
  eq(null, M.dropAsm({ type: "surface" }, asmOfItem), "surface row"); eq(null, M.dropAsm(null), "drawing");
});
test("copy-in answers: conflict → ask; copied / replaced / kept → add with a banner; same / inProject → add silently; errors", () => {
  const origin = { root: "SA-Library", path: "Fence\\Fence.cs", sha: "a".repeat(64) };
  eq("ask", M.copyOutcome({ ok: true, conflict: true }).kind, "conflict");
  eq({ kind: "add", file: "lib\\Fence.cs", origin, status: "copied", banner: "browser.copiedIn" }, M.copyOutcome({ ok: true, status: "copied", file: "lib\\Fence.cs", origin }), "copied");
  eq("browser.replacedIn", M.copyOutcome({ ok: true, status: "replaced", file: "f" }).banner, "replaced");
  eq("browser.keptIn", M.copyOutcome({ ok: true, status: "kept", file: "f" }).banner, "kept");
  eq(null, M.copyOutcome({ ok: true, status: "same", file: "f" }).banner, "same = no message");
  const inp = M.copyOutcome({ ok: true, status: "inProject", file: "parts\\Own.cs" });
  ok(inp.kind === "add" && inp.origin === null && inp.banner === null, "in project");
  eq("needProject", M.copyOutcome({ ok: false, needProject: true }).kind, "scratch");
  eq("readOnly", M.copyOutcome({ ok: false, readOnly: true }).kind, "read-only");
  eq({ kind: "error", msg: "x" }, M.copyOutcome({ ok: false, message: "x" }), "error"); eq("error", M.copyOutcome(null).kind, "no answer");
  for (const k of ["browser.copiedIn", "browser.replacedIn", "browser.keptIn", "browser.saveFirst", "browser.readOnly", "browser.leaveEdit"])
    ok(I18N.EN[k] && I18N.TH[k], "text " + k);
});
test("the project file keeps an item's origin (ProjectV3.itemOut); items without one are unchanged", () => {
  global.window = undefined;
  const src = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/project.js"), "utf8");
  const ProjectV3 = new Function(src.slice(src.indexOf("const ProjectV3"), src.indexOf("// ---------------- page")) + "; return ProjectV3;")();
  const origin = { root: "SA-Library", path: "Fence\\Fence.cs", sha: "a".repeat(64) };
  eq(origin, ProjectV3.itemOut({ id: "i1", file: "lib\\Fence.cs", origin }, () => false).origin, "kept");
  ok(!("origin" in ProjectV3.itemOut({ id: "i2", file: "x.cs" }, () => false)), "none");
  eq(origin, ProjectV3.itemIn({ id: "i1", file: "lib\\Fence.cs", origin }).origin, "read back");
});

console.log("diff (M4)");
const flat = h => h.map(x => `@${x.a},${x.b} ` + x.lines.map(l => l.op + l.text).join("|")).join(" / ");
test("diff: one changed line → one hunk with 3 lines of context and line numbers", () => {
  const a = "1\n2\n3\n4\n5\n6\n7\n8\n9", b = "1\n2\n3\n4\nfive\n6\n7\n8\n9";
  eq("@2,2  2| 3| 4|-5|+five| 6| 7| 8", flat(M.diffLines(a, b)), "hunk");
});
test("diff: two far changes = two hunks; near changes join; additions and removals at the ends", () => {
  const a = Array.from({ length: 20 }, (_, i) => "L" + i).join("\n");
  const b = a.replace("L2", "X2").replace("L17", "X17");
  eq(2, M.diffLines(a, b).length, "two hunks");
  eq(1, M.diffLines(a, a.replace("L5", "X5").replace("L9", "X9")).length, "joined");
  eq("@1,1 +new| x| y", flat(M.diffLines("x\ny", "new\nx\ny")), "added first");
  eq("@1,1  x| y|-z", flat(M.diffLines("x\ny\nz", "x\ny")), "removed last");
});
test("diff: CRLF / LF / BOM / final newline differences are not changes; identical = no hunk", () => {
  eq([], M.diffLines("﻿a\r\nb\r\n", "a\nb"), "same text");
  eq([], M.diffLines("", ""), "empty");
});
test("diff: a very large middle falls back to removed + added (no huge table)", () => {
  const a = Array.from({ length: 2100 }, (_, i) => "a" + i).join("\n"), b = Array.from({ length: 2100 }, (_, i) => "b" + i).join("\n");
  const h = M.diffLines(a, b);
  eq(4200, h.reduce((n, x) => n + x.lines.filter(l => l.op !== " ").length, 0), "all lines");
});

console.log("strings");
test("every Browser key and the dynamic kind keys exist in EN and TH; the file dialog's dir button too", () => {
  const src = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/browser.js"), "utf8");
  const used = new Set([...src.matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)].map(m => m[1]).filter(k => !k.endsWith(".")));   // "browser.kind." + kind: added below
  for (const k of ["project", "library", "shared"]) used.add("browser.kind." + k);
  used.add("cmd.pal.browser"); used.add("cmd.pal.browser.tip"); used.add("fd.useFolder");
  ok(used.size > 30, "keys found " + used.size);
  for (const k of used) ok(I18N.EN[k] != null && I18N.TH[k] != null, "missing " + k);
  ok(/\{project\}/.test(I18N.EN["browser.hint"]) && /\{project\}/.test(I18N.TH["browser.hint"]), "hint var");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

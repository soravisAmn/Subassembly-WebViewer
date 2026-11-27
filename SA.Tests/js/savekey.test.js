// Round 16b: Ctrl+S = save what is modified (SA.Server/wwwroot/js/savekey.js) + Ctrl+Shift+S in the registry.
// Run: node SA.Tests/js/savekey.test.js
"use strict";
const SaveKey = require("../../SA.Server/wwwroot/js/savekey.js");
const { t, I18N } = require("../../SA.Server/wwwroot/js/i18n.js");
globalThis.tx = globalThis.tx || t;
const Commands = require("../../SA.Server/wwwroot/js/commands.js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const eq = (a, b, what) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${what}: expected ${x}, got ${y}`); };
const ok = (c, what) => { if (!c) throw new Error(what); };

// page state of one key press: nothing modified, no code panel, a saved project
const base = { editing: false, inEd: false, edKind: null, edOpen: false, selDirty: false, selCanSave: false,
               projectDirty: false, readOnly: false, hasFile: true };
const P = ch => SaveKey.plan({ ...base, ...ch });

console.log("file step (rules from before round 16b, unchanged)");
test("Edit mode = the drawing, also when it is not modified (as before)", () => {
  eq(["drawing-edit"], P({ editing: true }), "edit");
  eq(["drawing-edit"], P({ editing: true, edOpen: true, edKind: "folder" }), "code panel open, no focus");
  eq(["drawing-edit"], P({ editing: true, edOpen: true, inEd: true, edKind: "generated" }), "focus in the generated code view");
});
test("Edit mode with the focus in a hand-written code editor = the code panel", () => {
  eq(["code"], P({ editing: true, edOpen: true, inEd: true, edKind: "folder" }), "folder file");
  eq(["code"], P({ editing: true, edOpen: true, inEd: true, edKind: "handle" }), "file opened from the PC");
});
test("outside Edit: the selected unsaved (●) item that can be saved", () => {
  eq(["drawing-selected"], P({ selDirty: true, selCanSave: true }), "selected ●");
  eq(["drawing-selected"], P({ selDirty: true, selCanSave: true, edOpen: true, edKind: "folder" }), "code panel open without focus");
  eq(["code"], P({ selDirty: true, selCanSave: true, edOpen: true, inEd: true, edKind: "folder" }), "focus in the code panel wins");
  eq([], P({ selDirty: true, selCanSave: false }), "hand-written file: cannot save the drawing");
  eq([], P({ selDirty: false, selCanSave: true }), "not modified");
});
test("else the code panel when it is open; else nothing", () => {
  eq(["code"], P({ edOpen: true, edKind: "folder" }), "open");
  eq([], P({}), "nothing");
});

console.log("\nproject step (new)");
test("project modified with a file = Save project after the file step", () => {
  eq(["project"], P({ projectDirty: true }), "project only");
  eq(["drawing-edit", "project"], P({ editing: true, projectDirty: true }), "edit + project");
  eq(["drawing-selected", "project"], P({ selDirty: true, selCanSave: true, projectDirty: true }), "selected + project");
  eq(["code", "project"], P({ edOpen: true, edKind: "folder", projectDirty: true }), "code + project");
});
test("the project step reads the state after the file step (a new .cs makes the project modified)", () => {
  eq(["drawing-edit", "project"], SaveKey.plan({ ...base, editing: true }, { ...base, projectDirty: true }), "dirty after");
  eq(["drawing-edit"], SaveKey.plan({ ...base, editing: true, projectDirty: true }, { ...base }), "clean after");
});
test("scratch project (no file): no dialog, a notice", () => {
  eq(["scratch"], P({ projectDirty: true, hasFile: false }), "scratch");
  eq(["drawing-edit", "scratch"], P({ editing: true, projectDirty: true, hasFile: false }), "edit in scratch");
});
test("read-only tab: no project save, a notice (also with a file)", () => {
  eq(["readOnly"], P({ projectDirty: true, readOnly: true }), "read-only");
  eq(["code", "readOnly"], P({ edOpen: true, edKind: "folder", projectDirty: true, readOnly: true, hasFile: false }), "read-only wins over scratch");
});
test("project not modified: no project step in any case", () => {
  for (const ro of [false, true]) for (const f of [false, true]) eq([], P({ readOnly: ro, hasFile: f }), `ro ${ro} file ${f}`);
});

console.log("\nmessage");
test("banner text: saved names, notices, nothing to save", () => {
  eq("Saved: body.cs, SR03.assembly.json", SaveKey.message(t, ["body.cs", "SR03.assembly.json"], null, true), "saved");
  eq("Nothing to save", SaveKey.message(t, [], null, false), "nothing");
  eq("", SaveKey.message(t, [], null, true), "a save ran and failed: its own message is shown, no banner");
  ok(SaveKey.message(t, ["a.cs"], "scratch", true).startsWith("Saved: a.cs  ·  Project not saved yet"), "scratch notice");
  ok(/read-only/.test(SaveKey.message(t, [], "readOnly", false)), "read-only notice");
  for (const k of ["save.done", "save.nothing", "save.scratch", "save.readOnly", "help.saveAs"]) ok(I18N.EN[k] && I18N.TH[k], k);
});

console.log("\nregistry");
test("Save project shows Ctrl+S (no key: main.js keeps the order of checks); Save project as = Ctrl+Shift+S", () => {
  eq("Ctrl+S", Commands.get("proj.save").shortcut, "save shortcut");
  ok(!Commands.get("proj.save").keys, "no keys on proj.save");
  eq("proj.saveAs", (Commands.forKey("ctrl+shift+s") || {}).id, "ctrl+shift+s");
  eq(null, Commands.forKey("ctrl+s"), "ctrl+s has no registry command");
  ok(/\(Ctrl\+S\)/.test(Commands.tooltip("proj.save")), "tip shows the key");
});
test("main.js: Ctrl+Shift+S before Ctrl+S, Ctrl+S calls saveKeyRun; savekey.js loads before main.js", () => {
  const fs = require("fs"), path = require("path"), www = path.join(__dirname, "../../SA.Server/wwwroot");
  const src = fs.readFileSync(path.join(www, "js/main.js"), "utf8"), html = fs.readFileSync(path.join(www, "index.html"), "utf8");
  const a = src.indexOf('if (is("proj.saveAs"))'), b = src.indexOf("saveKeyRun(e.target)");
  ok(a > 0 && b > a, "order in main.js");
  ok(html.indexOf('<script src="js/savekey.js">') > 0 && html.indexOf('<script src="js/savekey.js">') < html.indexOf('<script src="js/main.js">'), "script order");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

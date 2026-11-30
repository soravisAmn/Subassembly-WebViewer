// Command registry of the round 9 ribbon (SA.Server/wwwroot/js/commands.js): fields, shortcuts, enable rules, inventory
// Run: node SA.Tests/js/commands.test.js
"use strict";
const fs = require("fs"), path = require("path");
const Commands = require("../../SA.Server/wwwroot/js/commands.js");
const WWW = path.join(__dirname, "../../SA.Server/wwwroot");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const eq = (exp, act, what) => { if (exp !== act) throw new Error(`${what}: expected ${JSON.stringify(exp)}, got ${JSON.stringify(act)}`); };

// context outside / inside Edit (see ctxNow in js/ribbon.js)
const base = { editing: false, item: null, asm: null, itemGenerated: false, picked: false, deletable: false, clip: false, addMode: false,
               readOnly: false, undo: false, redo: false, bar: {}, showCodes: true, ve: 1, edOpen: false, tool: null, cmdRunning: false, canSaveDrawing: false };
const ctx = o => Object.assign({}, base, o);
const ribbonIds = () => Commands.RIBBON.flatMap(t => t.panels.flatMap(p => p.items.filter(x => !x.widget).map(x => Array.isArray(x) ? x[0] : x)));

console.log("registry");
test("every command has id, run() and its label / tip keys in both tables (round 14: cmd.<id>, cmd.<id>.tip)", () => {
  const { I18N } = require("../../SA.Server/wwwroot/js/i18n.js");
  for (const c of Commands.LIST){
    ok(c.id && typeof c.run === "function", `${c.id}: no run()`);
    for (const k of ["cmd." + c.id, "cmd." + c.id + ".tip"]) ok(I18N.EN[k] && I18N.TH[k], `${c.id}: missing key ${k}`);
    ok(c.label === I18N.EN["cmd." + c.id] && c.tip === I18N.EN["cmd." + c.id + ".tip"], `${c.id}: label / tip not from the table`);
  }
  for (const [id, v] of Object.entries(Commands.MENU_LABEL)) ok(Commands.get(id) && v && !v.startsWith("cmd."), "menu label " + id);
});
test("ids are unique", () => {
  const seen = new Set();
  for (const c of Commands.LIST){ ok(!seen.has(c.id), "duplicate id " + c.id); seen.add(c.id); }
});
test("no key belongs to two commands, and every key has a shortcut label", () => {
  const seen = {};
  for (const c of Commands.LIST) for (const k of c.keys || []){
    ok(!seen[k], `key ${k}: ${seen[k]} and ${c.id}`); seen[k] = c.id;
    ok(c.shortcut, `${c.id}: key ${k} without a shortcut label`);
  }
});
test("keys are the ones used before round 9", () => {
  const want = { p: "draw.point", l: "draw.link", s: "draw.shape", i: "draw.intersect", o: "draw.offset", m: "mod.move", c: "mod.copy", r: "mod.rotate",
                 x: "draw.aux", b: "logic.branch", a: "surf.add", f: "view.fit", z: "view.zoomSel", delete: "sel.delete", backspace: "sel.delete",
                 "ctrl+z": "undo", "ctrl+y": "redo", "ctrl+shift+z": "redo", "ctrl+a": "sel.all", "ctrl+c": "clip.copy", "ctrl+x": "clip.cut",
                 "ctrl+v": "clip.paste", "ctrl+e": "code.edit", f3: "bar.osnap", f8: "bar.ortho", f9: "bar.snap", f11: "bar.track", "?": "help.keys", f1: "help.keys" };
  for (const [k, id] of Object.entries(want)) eq(id, (Commands.forKey(k) || {}).id, "key " + k);
});
test("keyOf: Shift counts only with Ctrl; ? stays ?", () => {
  const K = o => Commands.keyOf(Object.assign({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }, o));
  eq("p", K({ key: "P", shiftKey: true }), "Shift+P");
  eq("ctrl+shift+z", K({ key: "Z", ctrlKey: true, shiftKey: true }), "Ctrl+Shift+Z");
  eq("ctrl+z", K({ key: "z", metaKey: true }), "Cmd+Z");
  eq("?", K({ key: "?", shiftKey: true }), "?");
  eq("delete", K({ key: "Delete" }), "Delete");
  eq("ctrl+alt+e", K({ key: "e", ctrlKey: true, altKey: true }), "Ctrl+Alt+E");
  eq(null, Commands.forKey("ctrl+alt+e"), "Ctrl+Alt+E is not Ctrl+E");
});

console.log("where commands appear");
test("ribbon, ไฟล์ menu and Quick Access name existing commands", () => {
  for (const id of [...ribbonIds(), ...Commands.QUICK, ...Commands.FILE_MENU.filter(x => x !== "-" && x !== "recent")])
    ok(Commands.get(id), "unknown command " + id);
});
test("always-visible tabs Home, View, Annotate, Reference (round 16), Output, Browser (round 15), AI + contextual Draw, Modify, Logic (no empty tabs)", () => {
  eq("home,view,annotate,reference,output,browser,ai", Commands.RIBBON.filter(t => !t.contextual).map(t => t.id).join(","), "tabs");
  eq("draw,modify,logic", Commands.RIBBON.filter(t => t.contextual).map(t => t.id).join(","), "contextual tabs");
  for (const t of Commands.RIBBON) ok(t.panels.length && t.panels.every(p => p.items.length), t.id + ": empty panel");
  eq("finish.save,finish.exit", Commands.FINISH.items.join(","), "Finish panel");
});
test("round 16: Reference tab = Add / Pin / Adjust / Display / Manage, ref.* commands need underlay, enable rules, hidden when the feature is off", () => {
  const tab = Commands.RIBBON.find(t => t.id === "reference");
  eq("Add,Pin,Adjust,Display,Manage", tab.panels.map(p => p.title).join(","), "panels");
  const ids = tab.panels.flatMap(p => p.items.filter(x => !x.widget).map(x => Array.isArray(x) ? x[0] : x));
  for (const id of ["ref.attach", "ref.paste", "ref.calibrate", "ref.move", "ref.scale", "ref.rotate", "ref.rot90cw", "ref.rot90ccw", "ref.rot180", "ref.show", "ref.lock", "ref.white", "ref.zoom", "ref.locate", "ref.remove"]){
    ok(ids.includes(id), id + " on the tab"); eq("underlay", Commands.get(id).needs, id + " needs");
  }
  ok(tab.panels.find(p => p.title === "Display").items.some(x => x.widget === "refopacity"), "opacity slider");
  const c = { ulSel: null }, s = { ulSel: "U1" }, l = { ulSel: "U1", ulLocked: true };
  ok(Commands.enabled("ref.move", c) !== true && Commands.enabled("ref.move", s) === true && Commands.enabled("ref.move", l) !== true, "move: selected, not locked");
  ok(Commands.enabled("ref.calibrate", l) !== true && Commands.enabled("ref.lock", l) === true && Commands.enabled("ref.show", l) === true, "locked: display ok, geometry off");
  ok(Commands.enabled("ref.attach", {}) === true && Commands.enabled("ref.attach", { readOnly: true }) !== true, "attach: not in a read-only tab");
  const Ed = require("../../SA.Server/wwwroot/js/edition.js");
  Ed.set({ features: { underlay: false } });
  try{ ok(!Commands.ribbon().some(t => t.id === "reference"), "tab hidden when off"); ok(!Commands.shown("pal.underlay"), "palette toggle hidden"); }
  finally { Ed.set(null); }
  ok(Commands.ribbon().some(t => t.id === "reference"), "tab back");
});
test("every Edit-only command is on a contextual tab; contextual tabs hold only Edit commands (+ Move / Copy / Rotate / Delete / Select)", () => {
  const onCtx = new Set(Commands.RIBBON.filter(t => t.contextual).flatMap(t => t.panels.flatMap(p => p.items.map(x => Array.isArray(x) ? x[0] : x))).concat(Commands.FINISH.items));
  for (const c of Commands.LIST.filter(c => c.edit)) ok(onCtx.has(c.id), c.id + " not on a contextual tab");
  for (const id of onCtx) ok(Commands.get(id).edit || /^(mod\.|sel\.delete|sel\.tool)/.test(id), id + " is not an Edit command");   // round 17b: Select also first in Draw
  ok(onCtx.has("draw.ngon"), "Regular Polygon (Q6)");
  const logic = Commands.RIBBON.find(t => t.id === "logic").panels[0].items.map(x => Array.isArray(x) ? x[0] : x);
  ok(logic.includes("draw.cutfill"), "ถ้าตัด / ถม in Logic (Q2)");
});
test("ribbon / menu / Quick Access icons exist in lib/tabler or are Drawer SVGs (VE and palette toggles are text only)", () => {
  for (const id of new Set([...ribbonIds(), ...Commands.QUICK, ...Commands.FINISH.items])){
    const c = Commands.get(id);
    if (/^view\.ve|^pal\.(?!reset)/.test(id)) continue;
    if (c.svg){ ok(/^<(path|circle|text)/.test(c.svg), id + ": bad svg"); continue; }
    ok(c.icon, id + ": no icon");
    ok(fs.existsSync(path.join(WWW, "lib/tabler", c.icon + ".svg")), `${id}: lib/tabler/${c.icon}.svg missing`);
  }
  ok(fs.existsSync(path.join(WWW, "lib/tabler/LICENSE")), "Tabler LICENSE missing");
});
test("ไฟล์ menu keeps the old order (minus the dead Save / Export .cs; round 13: New window first, desktop shell only)", () => {
  eq("file.newWindow,-,cs.import,cs.new,-,proj.open,proj.save,proj.saveAs,proj.new,proj.pack,recent,-,build,-,sc.export,sc.import,-,settings,-,setup.check,help.diagnostics",
     Commands.FILE_MENU.join(","), "menu");
});
test("Quick Access = Save, Undo, Redo (no Build)", () => eq("proj.save,undo,redo", Commands.QUICK.join(","), "QA"));

console.log("enable rules");
test("contextual commands (Draw / Logic / Finish) and Rotate are disabled outside Edit, with a reason", () => {
  const edit = Commands.LIST.filter(c => c.edit).map(c => c.id).concat("mod.rotate");
  ok(edit.length >= 20, "too few contextual commands: " + edit.length);
  for (const id of edit){
    const e = Commands.enabled(id, ctx({ item: "a" }));
    ok(typeof e === "string" && e.length, id + " enabled outside Edit");
  }
  eq(true, Commands.enabled("draw.point", ctx({ editing: true })), "Point in Edit");
  eq(true, Commands.enabled("finish.exit", ctx({ editing: true })), "Exit in Edit");
});
test("Edit needs a selected subassembly and is off while editing", () => {
  ok(typeof Commands.enabled("edit.enter", ctx()) === "string", "no selection");
  eq(true, Commands.enabled("edit.enter", ctx({ item: "a" })), "selected");
  ok(typeof Commands.enabled("edit.enter", ctx({ item: "a", editing: true })) === "string", "in Edit");
});
test("Add subassembly needs an assembly; Mirror needs a subassembly; both off in Edit", () => {
  ok(typeof Commands.enabled("asm.add", ctx()) === "string", "no assembly");
  eq(true, Commands.enabled("asm.add", ctx({ asm: "A1" })), "assembly");
  ok(typeof Commands.enabled("asm.add", ctx({ asm: "A1", editing: true })) === "string", "in Edit");
  ok(typeof Commands.enabled("item.mirror", ctx()) === "string", "Mirror without selection");
  eq(true, Commands.enabled("item.mirror", ctx({ item: "a" })), "Mirror");
});
test("Save project is off in a read-only tab; Undo / Redo follow the history; Paste needs the clipboard", () => {
  ok(typeof Commands.enabled("proj.save", ctx({ readOnly: true })) === "string", "read-only");
  eq(true, Commands.enabled("proj.save", ctx()), "save");
  ok(typeof Commands.enabled("undo", ctx()) === "string", "undo empty");
  eq(true, Commands.enabled("undo", ctx({ undo: true })), "undo");
  ok(typeof Commands.enabled("clip.paste", ctx()) === "string", "paste empty");
});
test("tooltips: name + shortcut + tip line + reason when disabled", () => {
  const t = Commands.tooltip("edit.enter", ctx());
  ok(/^Edit\n/.test(t) && /Not available now: Select a subassembly first/.test(t), t);
  ok(/^Fit \(F\)\n/.test(Commands.tooltip("view.fit", ctx())), "Fit (F)");
});
test("View toggles read the same state as the status bar", () => {
  eq(true, Commands.active("view.c3d", ctx({ bar: { c3d: true } })), "c3d on");
  eq(true, Commands.active("view.design", ctx({ bar: { c3d: false } })), "design");
  eq(true, Commands.active("view.aux", ctx({ bar: { aux: true } })), "aux");
  eq(false, Commands.active("view.codes", ctx({ showCodes: false })), "codes off");
  eq(true, Commands.active("view.ve2", ctx({ ve: 2 })), "VE 2");
  eq(true, Commands.active("view.style", ctx({ bar: {} })), "style on by default (older stored bar)");
  eq(false, Commands.active("view.style", ctx({ bar: { style: false } })), "style off");
  eq(true, Commands.active("view.annot", ctx({ bar: {} })), "annotations on by default (older stored bar)");
  eq(false, Commands.active("view.annot", ctx({ bar: { annot: false } })), "annotations off");
  eq(false, Commands.active("view.ptnames", ctx({ bar: {} })), "point names off by default (M3)");
  eq(true, Commands.active("view.ptnames", ctx({ bar: { ptnames: true } })), "point names on");
  ok(Commands.RIBBON.find(t => t.id === "view").panels.find(p => p.title === "Show").items.some(x => (Array.isArray(x) ? x[0] : x) === "view.ptnames"), "in View › Show");
});
test("Annotate tab (round 18): Annotation / Format / Show panels; Dimension, Text, Leader, Slope enabled outside Edit, no keys; round 10 ids kept as aliases", () => {
  const tab = Commands.RIBBON.find(t => t.id === "annotate");
  eq("Annotation,Format,Show", tab.panels.map(p => p.title).join(","), "panels");
  const ids = p => tab.panels.find(x => x.title === p).items.map(x => x.widget ? "w:" + x.widget : Array.isArray(x) ? x[0] : x).join(",");
  eq("sel.tool,annot.dim,annot.text,annot.leader,annot.slope,annot.angle,annot.radius,annot.level", ids("Annotation"), "Annotation panel (round 18b: Angle, Radius, Level small)");
  eq("w:annfmt", ids("Format"), "Format panel");
  eq("view.annot,annot.deleteAll,pal.style,style.fromColours,style.open", ids("Show"), "Show panel");
  for (const id of ["annot.dim", "annot.text", "annot.leader", "annot.slope", "annot.angle", "annot.radius", "annot.level", "annot.deleteAll", "annot.note", "annot.noteL", "annot.dimH", "annot.dimV", "annot.dimA"]){
    const c = Commands.get(id);
    ok(c, id + " exists");
    eq(true, Commands.enabled(id, ctx()), id + " outside Edit");
    ok(!c.keys && !c.edit, id + ": no key, not contextual");
  }
  const all = Commands.RIBBON.flatMap(t => t.panels.flatMap(p => p.items.map(x => Array.isArray(x) ? x[0] : x)));
  for (const id of ["annot.note", "annot.noteL", "annot.dimH", "annot.dimV", "annot.dimA"]) ok(!all.includes(id), id + " not on the ribbon");
  eq(true, Commands.active("annot.dim", ctx({ annTool: "dim" })), "Dimension pressed");
  eq(false, Commands.active("annot.dimH", ctx({ annTool: "dim" })), "alias not pressed by the free tool");
  eq(true, Commands.active("annot.dimV", ctx({ annTool: "v" })), "locked Vertical pressed");
  eq(true, Commands.active("annot.text", ctx({ annTool: "text" })), "Text pressed");
  eq(true, Commands.active("annot.note", ctx({ annTool: "text" })), "alias Note = Text");
  eq(true, Commands.active("annot.leader", ctx({ annTool: "leader" })), "Leader pressed");
  eq(false, Commands.active("sel.tool", ctx({ annTool: "dim" })), "Select not pressed while a tool runs");
});
test("keyboard: contextual keys ignored outside Edit; X / B ignored during Move / Copy / Rotate", () => {
  eq(false, Commands.keyAllowed(Commands.forKey("p"), { editing: false }), "P outside Edit");
  eq(true, Commands.keyAllowed(Commands.forKey("p"), { editing: true }), "P in Edit");
  eq(true, Commands.keyAllowed(Commands.forKey("m"), { editing: false }), "M outside Edit (subassemblies)");
  eq(true, Commands.keyAllowed(Commands.forKey("r"), { editing: false }), "R outside Edit (banner says why)");
  eq(false, Commands.keyAllowed(Commands.forKey("x"), { editing: true, cmdRunning: true }), "X during Move");
});

console.log("? / F1 table");
test("generated from the registry: every command key is in the table, rows have key + Thai / English text", () => {
  globalThis.saHost = { present: true };   // the full table (inside the desktop shell)
  const rows = Commands.helpRows(), keys = new Set();
  delete globalThis.saHost;
  for (const [g, list] of rows){ ok(g && list.length, "empty group " + g); for (const [k, t] of list){ ok(k && t, `${g}: row ${k} / ${t}`); keys.add(k); } }
  const listed = rows.flatMap(([, list]) => list.map(r => r[0])).join(" / ");
  for (const c of Commands.LIST.filter(c => c.keys && c.keys.length)) ok(listed.includes(c.shortcut), `${c.id} (${c.shortcut}) not in the ? table`);
  ok(rows.some(([g]) => /Ribbon/.test(g)), "ribbon / palette group");
});

console.log("inventory (docs/prompts/prompt-9-design.md §1)");
// every entry point of the UI before round 9 (frozen list)
const OLD_ENTRIES = {
  "data-cmd": ["import", "new-cs", "open-proj", "save-proj", "save-proj-as", "new-proj", "pack", "export", "build", "sc-export", "sc-import", "settings"],
  "data-tool": ["point", "link", "shape", "polygon", "ngon", "arc", "fillet", "intersect", "offset", "array", "marked", "daylight", "follow", "extend",
                "clip", "level", "cutfill"],
  "data-tab": ["msg", "log", "pts", "logic", "ai"],
  "id": ["b-build", "b-edit", "edit-save", "edit-exit", "b-fit", "b-aux", "b-c3d", "dock-toggle", "drawer-hint", "ed-close", "ed-resize",
         "lw-resize", "rw-resize", "split-left"]
};
test("every old entry point maps to a command or is in the removed list", () => {
  for (const [kind, list] of Object.entries(OLD_ENTRIES)) for (const v of list){
    const to = (Commands.OLD[kind] || {})[v], rm = Commands.REMOVED[kind + ":" + v];
    ok(to || rm, `${kind}=${v}: no new place`);
    if (to) ok(Commands.get(to), `${kind}=${v} → unknown command ${to}`);
  }
  ok(Commands.REMOVED["my-shapes"], "My Shapes placeholder not listed");
  ok(Commands.REMOVED["fold:sc"], "Scenarios fold header not listed");
});
test("index.html: every data-cmd / data-tool still in the page has a command", () => {
  const html = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  for (const m of html.matchAll(/data-(cmd|tool)="([^"]+)"/g)){
    const to = Commands.OLD["data-" + m[1]][m[2]] || (m[1] === "cmd" && Commands.get(m[2]) && m[2]);
    ok(to || Commands.REMOVED[`data-${m[1]}:${m[2]}`], `data-${m[1]}="${m[2]}" has no command`);
  }
});

// ---------- round 12: editions (js/edition.js) ----------
console.log("editions");
const Edition = require("../../SA.Server/wwwroot/js/edition.js");
const WEB = { edition: "web", features: { build: false, ai: false, mcp: false }, appVersion: "0.12.0", product: "SA Drawing Studio" };
const idsOf = tabs => tabs.flatMap(t => t.panels.flatMap(p => p.items.filter(x => !x.widget).map(x => Array.isArray(x) ? x[0] : x)));
test("needs is build | ai | mcp | host | browser | underlay; Build, Chat, Proposals, Claude connect, Browser, Reference and their palettes carry it", () => {
  for (const c of Commands.LIST) if (c.needs) ok(["build", "ai", "mcp", "host", "browser", "underlay"].includes(c.needs), `${c.id}: needs ${c.needs}`);
  eq("browser", Commands.get("pal.browser").needs, "pal.browser");
  eq("underlay", Commands.get("pal.underlay").needs, "pal.underlay");
  eq("host", Commands.get("file.newWindow").needs, "new window");
  const n = id => Commands.get(id).needs;
  eq("build", n("build"), "build"); eq("ai", n("ai.chat"), "chat"); eq("ai", n("pal.chat"), "pal.chat");
  eq("mcp", n("ai.open"), "proposals"); eq("mcp", n("pal.ai"), "pal.ai"); eq("mcp", n("ai.connect"), "connect");
  for (const id of ["browser.open", "browser.addRoot", "browser.removeRoot", "browser.refresh", "browser.saveTo", "browser.update"]) eq("browser", n(id), id);
});
test("desktop shell (no meta / all on, window.saHost): every command shows — ribbon, menus and ? table are the full lists", () => {
  Edition.set(null);
  globalThis.saHost = { present: true };   // round 13: inside the desktop shell
  try{
  eq(JSON.stringify(ribbonIds()), JSON.stringify(idsOf(Commands.ribbon())), "ribbon");
  eq(Commands.RIBBON.length, Commands.ribbon().length, "tabs");
  eq(Commands.FILE_MENU.join(), Commands.fileMenu().join(), "file menu");
  eq(Commands.QUICK.join(), Commands.quick().join(), "quick");
  eq(JSON.stringify(Commands.HELP.map(([g, r]) => [g, r.length])), JSON.stringify(Commands.helpRows().map(([g, r]) => [g, r.length])), "? table");
  for (const c of Commands.LIST) ok(Commands.shown(c.id), c.id + " hidden");
  ok(Commands.forKey("ctrl+n") && Commands.forKey("ctrl+n").id === "file.newWindow", "Ctrl+N");
  } finally { delete globalThis.saHost; }
});
test("round 13: no window.saHost (any browser, the web app): New window is hidden in the ไฟล์ menu, keys and ? table; others stay", () => {
  Edition.set(null);
  ok(!Commands.shown("file.newWindow"), "shown");
  ok(!Commands.fileMenu().includes("file.newWindow"), "in ไฟล์ menu");
  eq("-", Commands.FILE_MENU[1], "separator after it in the full list");
  ok(Commands.fileMenu()[0] !== "-", "menu starts with a separator: " + Commands.fileMenu().join());
  eq(null, Commands.forKey("ctrl+n"), "Ctrl+N");
  ok(!Commands.helpRows().some(([, r]) => r.some(([k]) => k === "Ctrl+N")), "? table");
  for (const c of Commands.LIST) if (!c.needs) ok(Commands.shown(c.id), c.id + " hidden");
  eq(Commands.FILE_MENU.length - 3, Commands.fileMenu().length, "only New window, its separator and Copy diagnostics dropped");
  ok(Commands.fileMenu().includes("setup.check") && !Commands.fileMenu().includes("help.diagnostics"), "Setup check stays (desktop edition), Copy diagnostics needs the shell");
});
test("web: commands with needs are hidden everywhere (ribbon, AI tab, ไฟล์ menu, Quick Access, keys, palette toggles)", () => {
  Edition.set(WEB);
  try{
    const ids = idsOf(Commands.ribbon());
    for (const id of ["build", "ai.chat", "ai.open", "ai.connect", "pal.ai", "pal.chat", "setup.check", "help.diagnostics"]){ ok(!ids.includes(id), id + " in ribbon"); ok(!Commands.shown(id), id + " shown"); }
    ok(!Commands.ribbon().some(t => t.id === "ai"), "empty AI tab kept");
    ok(!Commands.ribbon().some(t => t.panels.some(p => !p.items.length)), "empty panel kept");
    ok(!Commands.ribbon().some(t => t.panels.some(p => p.items.some(x => x.widget === "aistatus"))), "Claude status widget");
    const fm = Commands.fileMenu();
    ok(!fm.includes("build"), "build in ไฟล์ menu");
    ok(fm[0] !== "-" && fm[fm.length - 1] !== "-" && !fm.some((x, i) => x === "-" && fm[i - 1] === "-"), "separators " + fm.join());
    ok(Commands.enabled("build", ctx({})) !== true, "build enabled");
    for (const c of Commands.LIST) if (!c.needs) ok(Commands.shown(c.id), c.id + " hidden");
    ok(!Commands.shown("file.newWindow"), "new window in the web app");
    ok(ids.includes("proj.pack") && ids.includes("code.edit") && ids.includes("pal.tree"), "other commands");
    ok(ids.includes("pal.browser") && Commands.shown("pal.browser"), "round 15: the Browser stays in the web edition");
    ok(Commands.forKey("ctrl+e") && Commands.forKey("p"), "keys of other commands");
  } finally { Edition.set(null); }
});
test("round 15: Browser tab = Palette / Folders / Library; enable rules of Remove folder, Save to library, Update from library", () => {
  const tab = Commands.RIBBON.find(t => t.id === "browser");
  eq("Palette,Folders,Library", tab.panels.map(p => p.title).join(","), "panels");
  eq("browser.open,browser.addRoot,browser.removeRoot,browser.refresh,browser.saveTo,browser.update", idsOf([tab]).join(","), "commands");
  ok(Commands.enabled("browser.removeRoot", ctx({})) !== true && Commands.enabled("browser.removeRoot", ctx({ brRoot: "r00000001" })) === true, "remove folder");
  ok(Commands.enabled("browser.saveTo", ctx({})) !== true && Commands.enabled("browser.saveTo", ctx({ itemFile: true })) === true, "save to");
  ok(Commands.enabled("browser.saveTo", ctx({ itemFile: true, editing: true })) !== true, "not in Edit");
  ok(Commands.enabled("browser.update", ctx({ originCount: 0 })) !== true && Commands.enabled("browser.update", ctx({ originCount: 2 })) === true, "update");
  ok(Commands.get("browser.open").active(ctx({ pals: ["browser"] })) && !Commands.get("browser.open").active(ctx({ pals: [] })), "toggle state");
});
test("edition.js: missing / broken data = desktop with everything on; web keeps product and version", () => {
  const d = Edition.from(undefined);
  eq("desktop", d.edition, "edition"); ok(d.features.build && d.features.ai && d.features.mcp, "features");
  ok(d.features.browser && Edition.from({ features: { browser: false } }).features.browser === false, "browser feature (round 15)");
  const w = Edition.from(WEB);
  eq("web", w.edition, "web"); eq("0.12.0", w.version, "version"); ok(!w.features.build && !w.features.ai && !w.features.mcp, "web features");
  eq("desktop", Edition.from({ edition: "other" }).edition, "unknown edition");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

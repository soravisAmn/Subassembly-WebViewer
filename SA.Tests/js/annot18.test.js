// Round 18: Annotate rework (docs/prompts/prompt-18-design.md).
//   M1: slope formats, dimension prefix / suffix / Format defaults, the Shift rule, floating Text / free Leader tip (Side Left),
//       visible / refs of the new shapes, Logic API fields (accept / reject, null clears), cascades, style file Format keys.
//   M2: the Annotate tab (Annotation / Format / Show panels, old ids kept as aliases).
// Run: node SA.Tests/js/annot18.test.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const js = f => fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js", f), "utf8");
const ctx = vm.createContext({ console, ...require("../../SA.Server/wwwroot/js/i18n.js") });
vm.runInContext(js("expr.js") + "\n" + js("spec.js") + "\n" + js("style.js") + "\n" + js("display.js") + "\n" + js("ops.js") + "\n" + js("logicops.js")
  + "\n" + js("grips.js") + "\nthis.Spec = Spec; this.Logic = Logic; this.Display = Display; this.Style = Style; this.Grips = Grips;", ctx);
const { Spec, Logic, Display, Style, Grips } = ctx;

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const eq = (exp, act, what) => { const a = JSON.stringify(act), b = JSON.stringify(exp); if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`); };
const ok = (c, what) => { if (!c) throw new Error(what); };
const good = (r, what) => { if (!r || r.ok !== true) throw new Error(`${what}: ${r && r.error}`); return r; };
function bad(s, fn, re, what){
  const before = JSON.stringify(s);
  const r = fn();
  if (!r || r.ok !== false) throw new Error(`${what}: must fail, got ${JSON.stringify(r)}`);
  if (re && !re.test(r.error)) throw new Error(`${what}: message "${r.error}" does not match ${re}`);
  if (JSON.stringify(s) !== before) throw new Error(`${what}: spec changed after an error`);
}
const run = (s, values) => Spec.evaluate(s, { values: values || {}, codeParams: [], codePoints: [], surface: null, extendEnds: true, layout: true });
// P1 origin, P2 = (W, 0), P3 = P2 + (2, -1) · L1 P1-P2, L2 P2-P3
function base(){
  const s = Logic.newSubassembly("Ann18").result;
  good(Logic.addParam(s, { name: "W", default: 3 }), "W");
  good(Logic.addPoint(s, { type: "delta", from: "P1", dx: "W", dy: "0" }), "P2");
  good(Logic.addPoint(s, { type: "delta", from: "P2", dx: "2", dy: "-1" }), "P3");
  good(Logic.addLink(s, "P1", "P2"), "L1"); good(Logic.addLink(s, "P2", "P3"), "L2");
  return s;
}

console.log("slope formats (M1)");
test("slopeText: ratio 1:n, ratioHV n:1, percent, degrees, auto; decimals override; ∞, vertical, zero rise", () => {
  const g = { dx: 2, dy: -1 };
  eq("1:2.00", Display.slopeText(g, "ratio"), "ratio V:H");
  eq("0.50:1", Display.slopeText(g, "ratioHV"), "ratio H:V");
  eq("50.0%", Display.slopeText(g, "percent"), "percent");
  eq("26.6°", Display.slopeText(g, "degrees"), "degrees");
  eq("1:2.00", Display.slopeText(g, "auto"), "auto steep = ratio");
  eq("2.0%", Display.slopeText({ dx: 50, dy: 1 }, "auto"), "auto flat = percent");
  eq("1:2.0", Display.slopeText(g, "ratio", 1), "ratio 1 decimal");
  eq("26.57°", Display.slopeText(g, "degrees", 2), "degrees 2 decimals");
  eq("50%", Display.slopeText(g, "percent", 0), "percent 0 decimals");
  eq("1:∞", Display.slopeText({ dx: 5, dy: 0 }, "ratio"), "flat ratio");
  eq("∞:1", Display.slopeText({ dx: 0, dy: 2 }, "ratioHV"), "vertical H:V");
  eq("∞%", Display.slopeText({ dx: 0, dy: 2 }, "percent"), "vertical %");
  eq("90.0°", Display.slopeText({ dx: 0, dy: 2 }, "degrees"), "vertical degrees");
  eq("0.0°", Display.slopeText({ dx: 3, dy: 0 }, "degrees"), "zero rise degrees");
  eq("0.0°", Display.slopeText({ dx: 0, dy: 0 }, "degrees"), "zero length");
  eq("1:2.00", Display.slopeText({ path: [{ x: 0, y: 0 }, { x: -2, y: 1 }] }, "ratio"), "from a path, no sign");
  eq("1:2.00", Display.slopeText(g, "bogus"), "unknown format = auto");
  eq("ratio", Display.slopeFormatOf({}, null), "built-in default 1:n");
  eq("degrees", Display.slopeFormatOf({}, { slopeFormat: "degrees" }), "Format default");
  eq("percent", Display.slopeFormatOf({ format: "percent" }, { slopeFormat: "degrees" }), "own format wins");
});

console.log("dimensions (M1)");
test("dimText: measured value, decimals from the dimension else the Format default, prefix / suffix, auto label kept", () => {
  const s = base(), r = run(s);
  eq("3.00 (W)", Display.dimText(s, r, { kind: "h", a: "P1", b: "P2", label: "auto" }), "no decimals stored = 2");
  const defs = Display.annDefaults({ dim: { decimals: 3, prefix: "W=", suffix: " m" } });
  eq("W=3.000 m (W)", Display.dimText(s, r, { kind: "h", a: "P1", b: "P2", label: "auto" }, defs), "Format defaults");
  eq("3.0 m (W)", Display.dimText(s, r, { kind: "h", a: "P1", b: "P2", label: "auto", decimals: 1, prefix: "" }, defs), "own decimals / empty prefix win");
  eq("L 5.10", Display.dimText(s, r, { kind: "aligned", a: "P1", b: "P3", label: null, prefix: "L " }), "aligned, no label");
  eq(null, Display.dimText(s, r, { kind: "h", a: "P1", b: "P9" }), "missing point");
  eq("x=10.00", Display.projDimText({ kind: "h", prefix: "x=" }, { x: 0, y: 0 }, { x: 10, y: 3 }), "project dimension with prefix");
  eq("10.00", Display.projDimText({ kind: "h", decimals: 2 }, { x: 0, y: 0 }, { x: 10, y: 3 }), "project dimension unchanged");
});
test("annDefaults / arrowOf / sizeOf / fracOf: built-in defaults, bad style values ignored", () => {
  eq({ decimals: 2, arrow: "arrow", prefix: "", suffix: "", slopeFormat: "ratio" }, Display.annDefaults(null), "no style");
  eq({ decimals: 2, arrow: "arrow", prefix: "", suffix: "", slopeFormat: "ratio" }, Display.annDefaults({ dim: { decimals: 9, arrow: "x" }, slope: { format: "deg" } }), "bad values");
  eq("tick", Display.arrowOf({}, { arrow: "tick" }), "default tick");
  eq("dot", Display.arrowOf({ arrow: "dot" }, { arrow: "tick" }), "own arrow");
  eq(11, Display.sizeOf({}, 11), "style size"); eq(20, Display.sizeOf({ size: 20 }, 11), "own size"); eq(11, Display.sizeOf({ size: 60 }, 11), "bad size");
  eq(0.5, Display.fracOf(undefined), "middle"); eq(1, Display.fracOf(3), "clamp high"); eq(0, Display.fracOf(-1), "clamp low"); eq(0.25, Display.fracOf(0.25), "fraction");
});
test("Shift rule: no Shift = aligned; Shift = h when the mouse moved more up / down from the middle, v when more sideways", () => {
  const A = { x: 0, y: 0 }, B = { x: 4, y: 2 };
  eq("aligned", Display.dimKindFor(A, B, { x: 2, y: 5 }, false), "no Shift");
  eq("h", Display.dimKindFor(A, B, { x: 2.5, y: 5 }, true), "up");
  eq("h", Display.dimKindFor(A, B, { x: 1, y: -3 }, true), "down");
  eq("v", Display.dimKindFor(A, B, { x: 9, y: 1.5 }, true), "right");
  eq("v", Display.dimKindFor(A, B, { x: -4, y: 2 }, true), "left");
  eq("h", Display.dimKindFor(A, B, { x: 2, y: 1 }, true), "on the middle = h");
});

console.log("Text and Leader (M1)");
test("floating Text and free Leader tip: Side Right / Left positions (x mirrored), text anchor never mirrored text", () => {
  const s = base();
  good(Logic.addNote(s, { text: "free", at: { x: 1.5, y: 2 } }), "N1");
  good(Logic.addNote(s, { text: "tip", at: { x: 4, y: 3 }, leader: { x: 2, y: 0.5 } }), "N2");
  const [n1, n2] = s.display.notes, R = run(s, { Side: 0 }), L = run(s, { Side: 1 });
  eq({ x: 1.5, y: 2 }, n1.at, "stored as given"); eq(null, n1.leader, "no leader");
  eq({ T: { x: 1.5, y: 2 }, anchor: "start", tip: null }, Display.notePlace(R, n1, R.flip), "Right");
  eq({ T: { x: -1.5, y: 2 }, anchor: "end", tip: null }, Display.notePlace(L, n1, L.flip), "Left mirrors x, grows to the left");
  eq({ T: { x: 4, y: 3 }, anchor: "start", tip: { x: 2, y: 0.5 } }, Display.notePlace(R, n2, R.flip), "leader Right: grows away from the tip");
  eq({ T: { x: -4, y: 3 }, anchor: "end", tip: { x: -2, y: 0.5 } }, Display.notePlace(L, n2, L.flip), "leader Left");
  eq({ x: 1.5, y: 2 }, Display.toStored(Display.fromStored(n1.at, -1), -1), "drag on Left reads back the Right frame");
  eq({ x: 0, y: 0 }, Display.toStored({ x: -0.0001, y: 0.0002 }, 1), "no -0");
});
test("Leader attached to a point follows it; a free tip stays; anchored notes as in round 10", () => {
  const s = base();
  good(Logic.addNote(s, { text: "crest", at: { point: "P2", dx: 1, dy: 1 }, leader: true }), "N1");
  good(Logic.addNote(s, { text: "free", at: { x: 1, y: 1 }, leader: { x: 0, y: -1 } }), "N2");
  const n1 = s.display.notes[0], n2 = s.display.notes[1];
  eq("P2", n1.leader, "leader = anchor point");
  const r3 = run(s, { W: 3 }), r5 = run(s, { W: 5 });
  eq({ x: 3, y: 0 }, Display.notePlace(r3, n1, 1).tip, "tip at P2 (W 3)");
  eq({ x: 5, y: 0 }, Display.notePlace(r5, n1, 1).tip, "tip follows P2 (W 5)");
  eq({ x: 6, y: 1 }, Display.notePlace(r5, n1, 1).T, "text follows P2");
  eq({ x: 0, y: -1 }, Display.notePlace(r5, n2, 1).tip, "free tip stays");
  eq({ x: 1, y: 1 }, Display.notePlace(r5, n2, 1).T, "floating text stays");
  // a leader on a point that does not occur now: no tip, the text stays
  eq(null, Display.leaderTip({ pts: {} }, { leader: "P2" }, 1), "missing leader point = no tip");
});
test("visible / refs never throw on the new and on odd shapes; floating text always visible (unless Show off / Civil 3D)", () => {
  const s = base(), r = run(s);
  eq(true, Display.visible(s, r, "note", { at: { x: 1, y: 2 } }, {}), "floating");
  eq(false, Display.visible(s, r, "note", { at: { x: 1, y: 2 } }, { annot: false }), "Show off");
  eq(false, Display.visible(s, r, "note", { at: { x: 1, y: 2 } }, { c3d: true }), "Civil 3D");
  eq(false, Display.visible(s, r, "note", { at: { point: "P9", dx: 0, dy: 0 } }, {}), "anchor missing");
  for (const odd of [{}, { at: null }, { at: "P1" }, { at: [1, 2] }, { at: { x: "1", y: 2 } }, null])
    eq(false, Display.visible(s, r, "note", odd, {}), "odd " + JSON.stringify(odd));
  eq({ points: [], links: [] }, Display.refs("note", { at: { x: 1, y: 2 }, leader: { x: 0, y: 0 } }), "floating refs nothing");
  eq({ points: ["P2", "P3"], links: [] }, Display.refs("note", { at: { point: "P2", dx: 0, dy: 0 }, leader: "P3" }), "anchored refs");
  eq({ points: ["P1"], links: [] }, Display.refs("note", { at: { x: 1, y: 2 }, leader: "P1" }), "floating text, tip on a point");
  eq({ points: [], links: [] }, Display.refs("note", { at: null }), "odd refs");
  eq(null, Display.notePlace(r, { at: "P1" }, 1), "odd place");
});

console.log("Logic API (M1)");
test("addDim: optional fields stored only when given; validation; updateAnnotation null clears; ids stable", () => {
  const s = base();
  eq("D1", good(Logic.addDim(s, { kind: "aligned", a: "P1", b: "P3", offset: 0.5 }), "D1").result, "D1");
  eq({ id: "D1", kind: "aligned", a: "P1", b: "P3", offset: 0.5, label: "auto" }, s.display.dims[0], "no decimals stored (Format default)");
  good(Logic.addDim(s, { kind: "h", a: "P1", b: "P2", offset: 1, decimals: 3, prefix: "W = ", suffix: " m", arrow: "tick", size: 14, textAt: 0.25 }), "D2");
  eq({ id: "D2", kind: "h", a: "P1", b: "P2", offset: 1, label: "auto", decimals: 3, prefix: "W = ", suffix: " m", arrow: "tick", size: 14, textAt: 0.25 }, s.display.dims[1], "all fields");
  good(Logic.updateAnnotation(s, "D2", { prefix: null, size: null, textAt: 1, arrow: "dot" }), "clear prefix / size");
  eq({ id: "D2", kind: "h", a: "P1", b: "P2", offset: 1, label: "auto", decimals: 3, suffix: " m", arrow: "dot", textAt: 1 }, s.display.dims[1], "after patch");
  good(Logic.updateAnnotation(s, "D2", { decimals: null }), "decimals back to default");
  ok(!("decimals" in s.display.dims[1]), "decimals removed");
  good(Logic.updateAnnotation(s, "D2", { label: null }), "label none");
  eq(null, s.display.dims[1].label, "label null keeps its meaning");
  bad(s, () => Logic.addDim(s, { kind: "h", a: "P1", b: "P2", prefix: "x".repeat(21) }), /prefix must be/, "prefix too long");
  bad(s, () => Logic.addDim(s, { kind: "h", a: "P1", b: "P2", suffix: 5 }), /suffix must be/, "suffix not a string");
  bad(s, () => Logic.addDim(s, { kind: "h", a: "P1", b: "P2", arrow: "open" }), /arrow must be/, "arrow");
  bad(s, () => Logic.addDim(s, { kind: "h", a: "P1", b: "P2", size: 5 }), /size must be/, "size too small");
  bad(s, () => Logic.addDim(s, { kind: "h", a: "P1", b: "P2", size: 12.5 }), /size must be/, "size not whole");
  bad(s, () => Logic.addDim(s, { kind: "h", a: "P1", b: "P2", textAt: 1.5 }), /textAt must be/, "textAt");
  bad(s, () => Logic.updateAnnotation(s, "D1", { at: 0.5 }), /not one of/, "slope field on a dimension");
  bad(s, () => Logic.updateAnnotation(s, "D1", { text: "x" }), /not one of/, "note field on a dimension");
  eq(["D1", "D2"], s.display.dims.map(d => d.id), "ids stable");
});
test("addSlopeLabel: default format 1:n, new formats, decimals / size / at; old auto / percent kept", () => {
  const s = base();
  good(Logic.addSlopeLabel(s, { link: "L2" }), "G1");
  eq({ id: "G1", link: "L2", format: "ratio" }, s.display.slopes[0], "default ratio");
  good(Logic.addSlopeLabel(s, { link: "L1", format: "degrees", decimals: 2, size: 12, at: 0.3 }), "G2");
  eq({ id: "G2", link: "L1", format: "degrees", decimals: 2, size: 12, at: 0.3 }, s.display.slopes[1], "fields");
  for (const f of ["auto", "ratio", "ratioHV", "percent", "degrees"]) good(Logic.updateAnnotation(s, "G1", { format: f }), f);
  good(Logic.updateAnnotation(s, "G2", { decimals: null, at: null }), "clear");
  eq({ id: "G2", link: "L1", format: "degrees", size: 12 }, s.display.slopes[1], "cleared");
  bad(s, () => Logic.addSlopeLabel(s, { link: "L1", format: "grade" }), /format must be one of/, "bad format");
  bad(s, () => Logic.addSlopeLabel(s, { link: "L1", decimals: 7 }), /decimals must be/, "decimals");
  bad(s, () => Logic.addSlopeLabel(s, { link: "L1", at: -0.1 }), /at must be/, "at");
  bad(s, () => Logic.updateAnnotation(s, "G1", { prefix: "x" }), /not one of/, "prefix not for slopes");
});
test("addNote: floating at { x, y }, free leader { x, y }, leader true needs an anchor, size / arrow; at patches", () => {
  const s = base();
  good(Logic.addNote(s, { text: "a\nb", at: { x: 1, y: 2 }, size: 16, arrow: "dot" }), "N1");
  eq({ id: "N1", text: "a\nb", at: { x: 1, y: 2 }, leader: null, size: 16, arrow: "dot" }, s.display.notes[0], "floating, two lines");
  good(Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, leader: { x: 0, y: 0 } }), "N2");
  eq({ x: 0, y: 0 }, s.display.notes[1].leader, "free tip");
  good(Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, leader: "P3" }), "N3 floating text, tip on P3");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, leader: true }), /floating text needs/, "leader true on floating");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1 } }), /at must be/, "x only");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1, y: 2, z: 0 } }), /no field z/, "extra key");
  bad(s, () => Logic.addNote(s, { text: "t", at: { point: "P1", x: 1 } }), /no field x/, "mixed shapes");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, leader: { x: 1 } }), /leader must be/, "bad tip");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, leader: { x: 1, y: 1, q: 1 } }), /leader has no field q/, "tip extra key");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, size: 49 }), /size must be/, "size");
  bad(s, () => Logic.addNote(s, { text: "t", at: { x: 1, y: 2 }, arrow: "big" }), /arrow must be/, "arrow");
  // patches: move a floating text, anchor it, float it again, move an anchored one by dx
  good(Logic.updateAnnotation(s, "N1", { at: { x: 5 } }), "move x");
  eq({ x: 5, y: 2 }, s.display.notes[0].at, "merged x");
  good(Logic.updateAnnotation(s, "N1", { at: { point: "P2" } }), "anchor");
  eq({ point: "P2", dx: 0, dy: 0 }, s.display.notes[0].at, "anchored, dx / dy 0");
  good(Logic.updateAnnotation(s, "N1", { at: { dx: 0.5 } }), "dx");
  eq({ point: "P2", dx: 0.5, dy: 0 }, s.display.notes[0].at, "dx merged");
  good(Logic.updateAnnotation(s, "N1", { at: { point: "P3" } }), "re-anchor keeps dx");
  eq({ point: "P3", dx: 0.5, dy: 0 }, s.display.notes[0].at, "kept dx");
  good(Logic.updateAnnotation(s, "N1", { at: { x: -1, y: 4 } }), "float again");
  eq({ x: -1, y: 4 }, s.display.notes[0].at, "floating replaces");
  bad(s, () => Logic.updateAnnotation(s, "N1", { at: { dx: 1 } }), /no field dx/, "dx on a floating text");
  good(Logic.updateAnnotation(s, "N1", { leader: { x: 2, y: 2 } }), "free tip");
  good(Logic.updateAnnotation(s, "N1", { size: null, arrow: null }), "clear size / arrow");
  eq({ id: "N1", text: "a\nb", at: { x: -1, y: 4 }, leader: { x: 2, y: 2 } }, s.display.notes[0], "after patches");
  good(Logic.updateAnnotation(s, "N1", { leader: null }), "no leader");
  eq(null, s.display.notes[0].leader, "leader off");
});
test("cascades: deleting a point removes anchored notes and dims, keeps floating texts and free tips, nulls a leader point", () => {
  const s = base();
  good(Logic.addNote(s, { text: "free", at: { x: 1, y: 1 }, leader: { x: 0, y: 0 } }), "N1");
  good(Logic.addNote(s, { text: "free on P3", at: { x: 1, y: 1 }, leader: "P3" }), "N2");
  good(Logic.addNote(s, { text: "on P3", at: { point: "P3", dx: 1, dy: 0 } }), "N3");
  good(Logic.addDim(s, { kind: "h", a: "P2", b: "P3", prefix: "x" }), "D1");
  good(Logic.addSlopeLabel(s, { link: "L2", format: "degrees" }), "G1");
  const r = good(Logic.removeObjects(s, ["P3"]), "remove P3");
  eq(["N1", "N2"], s.display.notes.map(n => n.id), "floating texts stay, anchored N3 goes");
  eq({ x: 0, y: 0 }, s.display.notes[0].leader, "free tip stays");
  eq(null, s.display.notes[1].leader, "leader point gone = no leader");
  ok(!s.display.dims && !s.display.slopes, "dimension and slope label go with P3 / L2");
  ok(JSON.stringify(r.warnings || []).includes("N3") && JSON.stringify(r.warnings).includes("D1"), "warned: " + JSON.stringify(r.warnings));
});
test("old file: round 10 notes / dims / slopes load and render unchanged (same text, same geometry)", () => {
  const s = base();
  s.display = { dims: [{ id: "D1", kind: "h", a: "P1", b: "P2", offset: -1.2, label: "auto", decimals: 2 }],
                slopes: [{ id: "G1", link: "L2", format: "auto" }, { id: "G2", link: "L1", format: "percent" }],
                notes: [{ id: "N1", text: "W={W}", at: { point: "P2", dx: 0.5, dy: 0.8 }, leader: "P2" }], seq: { D: 1, G: 2, N: 1 } };
  const before = JSON.stringify(s.display), r = run(s), defs = Display.annDefaults({ dim: { decimals: 4, prefix: "!" }, slope: { format: "degrees" } });
  eq("!3.00 (W)", Display.dimText(s, r, s.display.dims[0], defs), "stored decimals 2 win (a prefix from Format applies)");
  eq("3.00 (W)", Display.dimText(s, r, s.display.dims[0]), "no style: as round 10");
  eq("1:2.00", Display.slopeText(r.links.L2, Display.slopeFormatOf(s.display.slopes[0], defs)), "auto stays auto");
  eq("0.0%", Display.slopeText(r.links.L1, Display.slopeFormatOf(s.display.slopes[1], defs)), "percent stays");
  eq({ T: { x: 3.5, y: 0.8 }, anchor: "start", tip: { x: 3, y: 0 } }, Display.notePlace(r, s.display.notes[0], r.flip), "note as round 10");
  eq("W=3", Display.noteText(s, r, s.display.notes[0]), "expression");
  eq(before, JSON.stringify(s.display), "nothing written");
  eq("D2", Display.nextId(s, "dim"), "ids continue");
});

console.log("style file Format keys (M1)");
test("Style.parse keeps dim / slope keys, drops bad values with a warning; setAnn sets / clears; text.size", () => {
  const p = Style.parse({ text: { size: 12 }, dim: { decimals: 3, arrow: "tick", prefix: "W=", suffix: "m", future: 1 }, slope: { format: "ratioHV" } });
  ok(p.ok, "parsed"); eq([], p.warnings, "no warnings");
  eq({ decimals: 3, arrow: "tick", prefix: "W=", suffix: "m", future: 1 }, p.style.dim, "dim kept (unknown key too)");
  eq({ format: "ratioHV" }, p.style.slope, "slope kept");
  const q = Style.parse({ dim: { decimals: 8, arrow: "x" }, slope: "ratio" });
  eq({}, q.style.dim, "bad dim values dropped");
  ok(!("slope" in q.style), "slope not an object dropped");
  eq(3, q.warnings.length, "three warnings: " + q.warnings.join(" | "));
  const st = Style.empty();
  Style.setAnn(st, "dim", "arrow", "dot"); Style.setAnn(st, "slope", "format", "percent"); Style.setAnn(st, "text", "size", 14);
  eq({ arrow: "dot" }, st.dim, "set arrow"); eq({ format: "percent" }, st.slope, "set format"); eq(14, Style.textSize(st), "size");
  eq({ decimals: 2, arrow: "dot", prefix: "", suffix: "", slopeFormat: "percent" }, Display.annDefaults(st), "defaults from style");
  Style.setAnn(st, "dim", "arrow", null); Style.setAnn(st, "text", "size", null);
  ok(!("dim" in st), "empty group removed"); eq(Style.TEXT_SIZE, Style.textSize(st), "size back");
  let threw = 0;
  for (const [g, k, v] of [["dim", "arrow", "x"], ["dim", "nope", 1], ["text", "size", 99], ["slope", "format", "deg"]]) try{ Style.setAnn(st, g, k, v); }catch{ threw++; }
  eq(4, threw, "bad values throw");
  const back = Style.parse(Style.serialize(p.style));
  eq(p.style.dim, back.style.dim, "round trip");
});

console.log("grips of annotations (M3)");
test("annGrips: dimension = two end markers (not draggable, hint) + two offset grips on the line + the text grip at textAt", () => {
  const A = { x: 10, y: 0 }, B = { x: 13, y: 0 };
  const g = Grips.annGrips({ kind: "dim", ann: { id: "D1", kind: "h", a: "P1", b: "P2", offset: 1, textAt: 0.25 }, owner: "i1", F: 1, dim: { A, B } });
  eq(["annEnd", "annEnd", "annOff", "annOff", "annText"], g.map(x => x.kind), "kinds");
  eq(["ann:i1:D1:end:a", "ann:i1:D1:end:b", "ann:i1:D1:off1", "ann:i1:D1:off2", "ann:i1:D1:text"], g.map(x => x.key), "keys");
  eq([false, false, true, true, true], g.map(x => x.drag), "drag");
  ok(/P1/.test(g[0].hint) && /P2/.test(g[1].hint), "end hints name the points: " + g[0].hint);
  eq([{ x: 10, y: 1 }, { x: 13, y: 1 }], [g[2].at, g[3].at], "offset grips at the line ends");
  eq({ x: 10.75, y: 1 }, g[4].at, "text grip at 1/4");
  const p = Grips.annGrips({ kind: "dim", ann: { id: "D2", kind: "h", a: { item: "i1", point: "P1" }, b: { item: "i2", point: "P3" }, offset: 0 }, owner: "", F: 1, dim: { A, B } });
  ok(p[0].key === "ann::D2:end:a" && /P1/.test(p[0].hint), "project dimension: no owner, hint with the point");
  eq({ x: 11.5, y: 0 }, p[4].at, "text in the middle by default");
});
test("annGrips: slope = text grip along the link; Text = move (+ size); Leader = move + tip; nothing for bad input", () => {
  const s = Grips.annGrips({ kind: "slope", ann: { id: "G1", at: 0.8 }, owner: "i1", F: 1, slope: { a: { x: 0, y: 0 }, b: { x: 10, y: -5 } } });
  eq([["annSlope", { x: 8, y: -4 }]], s.map(x => [x.kind, x.at]), "slope");
  const t = Grips.annGrips({ kind: "note", ann: { id: "N1" }, owner: "i1", F: -1, note: { T: { x: 1, y: 2 }, tip: null, corner: { x: 3, y: 2.2 } } });
  eq(["annMove", "annSize"], t.map(x => x.kind), "text");
  eq(-1, t[0].F, "flip carried");
  const l = Grips.annGrips({ kind: "note", ann: { id: "N2" }, owner: "i1", F: 1, note: { T: { x: 1, y: 2 }, tip: { x: 0, y: 0 }, corner: null } });
  eq(["annMove", "annTip"], l.map(x => x.kind), "leader without a corner");
  eq([], Grips.annGrips({ kind: "dim", ann: { id: "D1" }, owner: "i1", dim: { A: null, B: { x: 0, y: 0 } } }), "missing point");
  eq([], Grips.annGrips({ kind: "note", ann: { id: "N1" }, owner: "i1", note: { T: { x: NaN, y: 0 } } }), "bad T");
  ok(Grips.isAnnGrip(t[0]) && !Grips.isAnnGrip({ kind: "point" }) && !Grips.isAnnGrip(null), "isAnnGrip");
});
test("drag maths: offset sign unchanged (Display.offsetAt), fraction clamp + 3 decimals, size from the drag 6-48 whole px", () => {
  const A = { x: 0, y: 0 }, B = { x: 4, y: 0 };
  eq(2, Display.offsetAt("h", A, B, 1, { x: 1, y: 2 }), "h up +");
  eq(-2, Display.offsetAt("v", A, B, -1, { x: 4, y: 0 }), "v on Left mirrored");
  eq(0.25, Grips.fracOnLine(A, B, { x: 1, y: 5 }), "projection");
  eq(0, Grips.fracOnLine(A, B, { x: -3, y: 0 }), "clamp 0");
  eq(1, Grips.fracOnLine(A, B, { x: 9, y: 0 }), "clamp 1");
  eq(0.333, Grips.fracOnLine(A, { x: 3, y: 0 }, { x: 1, y: 0 }), "3 decimals");
  eq(0.5, Grips.fracOnLine(A, A, { x: 1, y: 1 }), "zero-length line = middle");
  eq(11, Grips.sizeFromDrag(-5.6), "2 x 5.6 = 11 (rounded)");
  eq(6, Grips.sizeFromDrag(1), "min 6"); eq(48, Grips.sizeFromDrag(80), "max 48"); eq(6, Grips.sizeFromDrag(undefined), "no value");
});
test("Select state and Esc order unchanged by annotation grips; an annotation tool is not the Select state", () => {
  eq(true, Grips.isSelectState({}), "idle");
  eq(false, Grips.isSelectState({ annTool: "dim" }), "Dimension running");
  eq("grip", Grips.escStep({ gripDrag: true, picked: true }), "grip drag first");
  eq("clear", Grips.escStep({ picked: true }), "then clear");
});
test("a grip patch goes through updateAnnotation as one change: textAt, slope at, size, free tip -> point tip, floating move", () => {
  const s = base();
  good(Logic.addDim(s, { kind: "h", a: "P1", b: "P2", offset: 1 }), "D1");
  good(Logic.addSlopeLabel(s, { link: "L2" }), "G1");
  good(Logic.addNote(s, { text: "t", at: { x: 1, y: 1 }, leader: { x: 0, y: 0 } }), "N1");
  good(Logic.updateAnnotation(s, "D1", { textAt: Grips.fracOnLine({ x: 0, y: 1 }, { x: 3, y: 1 }, { x: 0.6, y: 5 }) }), "textAt");
  eq(0.2, s.display.dims[0].textAt, "textAt");
  good(Logic.updateAnnotation(s, "G1", { at: 1 }), "slope at");
  good(Logic.updateAnnotation(s, "N1", { size: Grips.sizeFromDrag(9) }), "size");
  good(Logic.updateAnnotation(s, "N1", { leader: "P3" }), "tip snapped to P3");
  good(Logic.updateAnnotation(s, "N1", { at: { x: 2, y: 3 } }), "move");
  eq({ id: "N1", text: "t", at: { x: 2, y: 3 }, leader: "P3", size: 18 }, s.display.notes[0], "note after the grips");
  eq({ id: "G1", link: "L2", format: "ratio", at: 1 }, s.display.slopes[0], "slope after the grip");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

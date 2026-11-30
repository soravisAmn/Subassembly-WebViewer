// Round 18b: Angle, Radius, Level annotations (docs/prompts/prompt-18-design.md sections 6 and 10).
//   M1: pure rules (values, text, geometry, Side Left, visible / refs), Logic API (accept / reject, null clears, ids, project doc),
//       cascades (delete point / link removes the annotation, Undo restores), describe.
//   M2-M3: the Annotate tab buttons, grips (Grips.annGrips) and their drag maths.
// Run: node SA.Tests/js/annot18b.test.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const js = f => fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js", f), "utf8");
const ctx = vm.createContext({ console, ...require("../../SA.Server/wwwroot/js/i18n.js") });
vm.runInContext(js("expr.js") + "\n" + js("spec.js") + "\n" + js("style.js") + "\n" + js("display.js") + "\n" + js("ops.js") + "\n" + js("logicops.js")
  + "\n" + js("grips.js") + "\n" + js("history.js").split("// ---------------- เอกสารของหน้าเว็บ")[0]
  + "\nthis.Spec = Spec; this.Logic = Logic; this.Display = Display; this.Grips = Grips; this.makeHistory = makeHistory;", ctx);
const { Spec, Logic, Display, Grips, makeHistory } = ctx;

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const eq = (exp, act, what) => { const a = JSON.stringify(act), b = JSON.stringify(exp); if (a !== b) throw new Error(`${what}: expected ${b}, got ${a}`); };
const ok = (c, what) => { if (!c) throw new Error(what); };
const near = (exp, act, what, tol = 1e-9) => { if (!(Math.abs(exp - act) <= tol)) throw new Error(`${what}: expected ${exp}, got ${act}`); };
const good = (r, what) => { if (!r || r.ok !== true) throw new Error(`${what}: ${r && r.error}`); return r; };
function bad(s, fn, re, what){
  const before = JSON.stringify(s);
  const r = fn();
  if (!r || r.ok !== false) throw new Error(`${what}: must fail, got ${JSON.stringify(r)}`);
  if (re && !re.test(r.error)) throw new Error(`${what}: message "${r.error}" does not match ${re}`);
  if (JSON.stringify(s) !== before) throw new Error(`${what}: spec changed after an error`);
}
const run = (s, values) => Spec.evaluate(s, { values: values || {}, codeParams: [], codePoints: [], surface: null, extendEnds: true, layout: true });
// P1 origin, P2 = (W, 0), P3 = P2 + (0, -H), P4 = P1 + (2, -2) · L1 P1-P2 straight, L2 P2-P4 arc radius R (arcR ccw), L3 P2-P3
function base(){
  const s = Logic.newSubassembly("Ann18b").result;
  good(Logic.addParam(s, { name: "W", default: 3 }), "W");
  good(Logic.addParam(s, { name: "H", default: 1.5 }), "H");
  good(Logic.addParam(s, { name: "R", default: 2.5 }), "R");
  good(Logic.addPoint(s, { type: "delta", from: "P1", dx: "W", dy: "0" }), "P2");
  good(Logic.addPoint(s, { type: "delta", from: "P2", dx: "0", dy: "-H" }), "P3");
  good(Logic.addPoint(s, { type: "delta", from: "P1", dx: "2", dy: "-2" }), "P4");
  good(Logic.addLink(s, "P1", "P2"), "L1");
  good(Logic.addLink(s, "P2", "P4", { type: "arcR", radius: "R", sweep: "ccw" }), "L2");
  good(Logic.addLink(s, "P2", "P3"), "L3");
  return s;
}

console.log("pure rules (M1)");
test("angle: the angle at the vertex 0-180, decimals (default 1), Side Left gives the same value, missing point = null", () => {
  const s = base(), R = run(s), L = run(s, { Side: 1 });
  const an = { a: "P1", v: "P2", b: "P3" };
  eq("90.0°", Display.angleText(R, an), "right angle");
  eq("90.0°", Display.angleText(L, an), "Side Left");
  eq("45.0°", Display.angleText(R, { a: "P2", v: "P1", b: "P4" }), "45");
  eq("45.00°", Display.angleText(R, { a: "P4", v: "P1", b: "P2", decimals: 2 }), "decimals (order a / b does not matter)");
  near(45, Display.angleValue(R, { a: "P4", v: "P1", b: "P2" }), "value");
  eq("180°", Display.angleText({ pts: { A: { x: -1, y: 0 }, V: { x: 0, y: 0 }, B: { x: 2, y: 0 } } }, { a: "A", v: "V", b: "B", decimals: 0 }), "straight");
  eq(null, Display.angleText(R, { a: "P1", v: "P2", b: "P9" }), "missing point");
  eq(null, Display.angleText({ pts: { A: { x: 0, y: 0 }, V: { x: 0, y: 0 }, B: { x: 1, y: 0 } } }, { a: "A", v: "V", b: "B" }), "zero length arm");
  eq(24, Display.angleR({}), "default r"); eq(40, Display.angleR({ r: 40 }), "own r"); eq(24, Display.angleR({ r: 3 }), "bad r");
});
test("angleGeom: the smaller sweep from v->a to v->b, signed, bisector in the middle", () => {
  const g = Display.angleGeom({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 });
  near(0, g.a1, "a1"); near(Math.PI / 2, g.sw, "ccw quarter"); near(Math.PI / 4, g.mid, "bisector");
  const h = Display.angleGeom({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 });
  near(-Math.PI / 2, h.sw, "cw quarter");
  const k = Display.angleGeom({ x: -1, y: 0.01 }, { x: 0, y: 0 }, { x: -1, y: -0.01 });
  ok(Math.abs(k.sw) < 0.03, "across the -x axis the short way: " + k.sw);
});
test("radius: arc radius with prefix R (default), Format decimals, own prefix / empty prefix, not an arc = null", () => {
  const s = base(), r = run(s);
  eq("R 2.50", Display.radiusText(r, { link: "L2" }), "default");
  eq("R 2.500", Display.radiusText(r, { link: "L2" }, Display.annDefaults({ dim: { decimals: 3 } })), "Format decimals");
  eq("Ø/2 2.5", Display.radiusText(r, { link: "L2", prefix: "Ø/2 ", decimals: 1 }), "own prefix / decimals");
  eq("2.50", Display.radiusText(r, { link: "L2", prefix: "" }), "no prefix");
  eq("R 4.00", Display.radiusText(run(s, { R: 4 }), { link: "L2" }), "follows the parameter");
  eq(null, Display.radiusText(r, { link: "L1" }), "straight link");
  eq(null, Display.radiusText(run(s, { R: 0.5 }), { link: "L2" }), "radius too small: falls back to straight, hidden");
  eq(null, Display.radiusText(r, { link: "L9" }), "missing link");
});
test("arcPointAt / arcFracAt: fraction along the sweep (both directions), clamped to the nearer end, 3 decimals", () => {
  const g = { cx: 0, cy: 0, r: 2, a1: 0, sw: Math.PI / 2 };
  const p = Display.arcPointAt(g, 0.5);
  near(Math.SQRT2, p.x, "x"); near(Math.SQRT2, p.y, "y");
  eq(0.5, Display.arcFracAt(g, { x: 1, y: 1 }), "middle");
  eq(1, Display.arcFracAt(g, { x: -1, y: 0.2 }), "past the end = 1");
  eq(0, Display.arcFracAt(g, { x: 1, y: -0.2 }), "before the start = 0");
  const c = { cx: 0, cy: 0, r: 2, a1: Math.PI / 2, sw: -Math.PI / 2 };
  eq(0.333, Display.arcFracAt(c, { x: Math.cos(Math.PI / 3), y: Math.sin(Math.PI / 3) }), "clockwise sweep");
  const q = Display.arcPointAt(c, 1); near(2, q.x, "cw end x"); near(0, q.y, "cw end y", 1e-12);
});
test("level: the point's Y with EL (default), Format decimals, own prefix, no -0, same for Side Left; text at point + (F·dx, dy)", () => {
  const s = base(), R = run(s), L = run(s, { Side: 1 });
  eq("EL -1.50", Display.levelText(R, { point: "P3" }), "Y of P3");
  eq("EL -1.50", Display.levelText(L, { point: "P3" }), "Side Left: same Y");
  eq("EL 0.00", Display.levelText(R, { point: "P1" }), "origin");
  eq("+0.0", Display.levelText({ pts: { A: { x: 0, y: -0.001 } } }, { point: "A", prefix: "+", decimals: 1 }), "no -0");
  eq("-1.500", Display.levelText(R, { point: "P3", prefix: "" }, Display.annDefaults({ dim: { decimals: 3 } })), "no prefix, Format decimals");
  eq(null, Display.levelText(R, { point: "P9" }), "missing point");
  eq({ P: { x: 3, y: -1.5 }, T: { x: 3.5, y: -1 }, anchor: "start" }, Display.levelPlace(R, { point: "P3", dx: 0.5, dy: 0.5 }, R.flip), "Right");
  eq({ P: { x: -3, y: -1.5 }, T: { x: -3.5, y: -1 }, anchor: "end" }, Display.levelPlace(L, { point: "P3", dx: 0.5, dy: 0.5 }, L.flip), "Left mirrors dx");
});
test("visible / refs: new kinds hidden when a point / the arc is missing, never throw on odd shapes; Show off / Civil 3D hide", () => {
  const s = base(), r = run(s);
  ok(Display.visible(s, r, "angle", { a: "P1", v: "P2", b: "P3" }), "angle visible");
  ok(!Display.visible(s, r, "angle", { a: "P1", v: "P2", b: "P9" }), "angle missing point");
  ok(Display.visible(s, r, "radius", { link: "L2" }), "radius visible");
  ok(!Display.visible(s, r, "radius", { link: "L1" }), "radius on a straight link hidden");
  ok(Display.visible(s, r, "level", { point: "P3", dx: 0, dy: 0 }), "level visible");
  ok(!Display.visible(s, r, "level", { point: "P3" }, { annot: false }), "Show off");
  ok(!Display.visible(s, r, "radius", { link: "L2" }, { c3d: true }), "Civil 3D preview");
  for (const k of ["angle", "radius", "level"]) for (const odd of [{}, { a: 5 }, { link: null }, { point: {} }]) eq(false, Display.visible(s, r, k, odd), `${k} odd ${JSON.stringify(odd)}`);
  eq({ points: ["P1", "P2", "P3"], links: [] }, Display.refs("angle", { a: "P1", v: "P2", b: "P3" }), "angle refs");
  eq({ points: [], links: ["L2"] }, Display.refs("radius", { link: "L2" }), "radius refs");
  eq({ points: ["P3"], links: [] }, Display.refs("level", { point: "P3" }), "level refs");
  eq({ points: [], links: [] }, Display.refs("level", {}), "odd refs");
});

console.log("Logic API (M1)");
test("addAngle / addRadius / addLevel: ids A1 / R1 / E1 (never reused), defaults, Display.all / find see them", () => {
  const s = base();
  eq("A1", good(Logic.addAngle(s, { a: "P1", v: "P2", b: "P3" }), "angle").result, "A1");
  eq("R1", good(Logic.addRadius(s, { link: "L2" }), "radius").result, "R1");
  eq("E1", good(Logic.addLevel(s, { point: "P3" }), "level").result, "E1");
  eq({ id: "A1", a: "P1", v: "P2", b: "P3" }, s.display.angles[0], "angle stored");
  eq({ id: "R1", link: "L2" }, s.display.radii[0], "radius stored");
  eq({ id: "E1", point: "P3", dx: 0, dy: 0 }, s.display.levels[0], "level stored (dx / dy default 0)");
  good(Logic.addAngle(s, { a: "P4", v: "P1", b: "P2", r: 40, decimals: 2, size: 14 }), "A2 with options");
  eq({ id: "A2", a: "P4", v: "P1", b: "P2", r: 40, decimals: 2, size: 14 }, s.display.angles[1], "A2 stored");
  good(Logic.addRadius(s, { link: "L2", prefix: "", decimals: 3, size: 10, at: 0.25 }), "R2");
  good(Logic.addLevel(s, { point: "P2", dx: 0.4, dy: 0.3, prefix: "+", decimals: 3 }), "E2");
  good(Logic.removeAnnotation(s, ["A2", "R2", "E2"]), "remove");
  eq("A3", good(Logic.addAngle(s, { a: "P4", v: "P1", b: "P2" }), "again").result, "A2 not reused");
  eq(3, s.display.seq.A, "seq");
  eq(["A1", "A3", "R1", "E1"], Display.all(s).map(x => x.ann.id), "Display.all");
  eq("level", Display.find(s, "E1").kind, "find");
  eq(Display.nextId(s, "radius"), "R3", "Display.nextId agrees with seq");
});
test("rejects: bad / repeated points, straight link, bad r / decimals / prefix / size / at / dx, unknown fields; spec unchanged", () => {
  const s = base();
  bad(s, () => Logic.addAngle(s, { a: "P1", v: "P2", b: "P9" }), /not a point/, "missing point");
  bad(s, () => Logic.addAngle(s, { a: "P1", v: "P1", b: "P3" }), /three different/, "same point twice");
  bad(s, () => Logic.addAngle(s, { a: "P1", v: "P2", b: "P1" }), /three different/, "a = b");
  bad(s, () => Logic.addAngle(s, { a: "P1", v: "P2", b: "P3", r: 4 }), /r must be/, "r too small");
  bad(s, () => Logic.addAngle(s, { a: "P1", v: "P2", b: "P3", r: 30.5 }), /r must be/, "r not whole");
  bad(s, () => Logic.addAngle(s, { a: "P1", v: "P2", b: "P3", decimals: 7 }), /decimals/, "decimals");
  bad(s, () => Logic.addRadius(s, { link: "L1" }), /not an arc/, "straight link");
  bad(s, () => Logic.addRadius(s, { link: "L9" }), /not a link/, "missing link");
  bad(s, () => Logic.addRadius(s, { link: "L2", prefix: "x".repeat(21) }), /prefix/, "long prefix");
  bad(s, () => Logic.addRadius(s, { link: "L2", at: 2 }), /at must be/, "at");
  bad(s, () => Logic.addRadius(s, { link: "L2", size: 60 }), /size/, "size");
  bad(s, () => Logic.addLevel(s, { point: "P9" }), /not a point/, "level point");
  bad(s, () => Logic.addLevel(s, { point: "P3", dx: "1" }), /dx must be a number/, "dx");
  bad(s, () => Logic.addLevel(s, { point: "P3", prefix: 5 }), /prefix/, "prefix type");
  good(Logic.addAngle(s, { a: "P1", v: "P2", b: "P3" }), "A1");
  good(Logic.addLevel(s, { point: "P3" }), "E1");
  bad(s, () => Logic.updateAnnotation(s, "A1", { link: "L2" }), /field link is not one of a, v, b, r, decimals, size/, "field of another kind");
  bad(s, () => Logic.updateAnnotation(s, "E1", { at: 0.5 }), /field at/, "level has no at");
  bad(s, () => Logic.updateAnnotation(s, "A1", { b: "P2" }), /three different/, "update to a repeated point");
});
test("updateAnnotation: every field, null clears an optional one, prefix \"\" is stored (no prefix); one change each", () => {
  const s = base();
  good(Logic.addAngle(s, { a: "P1", v: "P2", b: "P3" }), "A1");
  good(Logic.addRadius(s, { link: "L2" }), "R1");
  good(Logic.addLevel(s, { point: "P3" }), "E1");
  good(Logic.updateAnnotation(s, "A1", { a: "P4", r: 50, decimals: 0, size: 20 }), "angle fields");
  eq({ id: "A1", a: "P4", v: "P2", b: "P3", r: 50, decimals: 0, size: 20 }, s.display.angles[0], "angle");
  good(Logic.updateAnnotation(s, "A1", { r: null, decimals: null }), "clear");
  eq({ id: "A1", a: "P4", v: "P2", b: "P3", size: 20 }, s.display.angles[0], "angle cleared");
  good(Logic.updateAnnotation(s, "R1", { prefix: "", at: 0.8, decimals: 1 }), "radius fields");
  eq({ id: "R1", link: "L2", prefix: "", at: 0.8, decimals: 1 }, s.display.radii[0], "radius");
  eq("2.5", Display.radiusText(run(s), s.display.radii[0]), "no prefix shown");
  good(Logic.updateAnnotation(s, "R1", { prefix: null }), "prefix back to default");
  eq("R 2.5", Display.radiusText(run(s), s.display.radii[0]), "R again");
  good(Logic.updateAnnotation(s, "E1", { point: "P2", dx: 1, dy: -0.5, prefix: "Lv ", size: 9 }), "level fields");
  eq({ id: "E1", point: "P2", dx: 1, dy: -0.5, prefix: "Lv ", size: 9 }, s.display.levels[0], "level");
  eq("Lv 0.00", Display.levelText(run(s), s.display.levels[0]), "level text");
});
test("project doc: Angle / Radius / Level belong to one subassembly (refused); a project dimension still works", () => {
  const s = base();
  const doc = Display.projDoc(null, [{ id: "i1", spec: s }, { id: "i2", spec: base() }]);
  bad(doc, () => Logic.addAngle(doc, { a: "P1", v: "P2", b: "P3" }), /only dimensions can span two/, "angle");
  bad(doc, () => Logic.addRadius(doc, { link: "L2" }), /only dimensions can span two/, "radius");
  bad(doc, () => Logic.addLevel(doc, { point: "P3" }), /only dimensions can span two/, "level");
  good(Logic.addDim(doc, { kind: "h", a: { item: "i1", point: "P2" }, b: { item: "i2", point: "P1" }, offset: 1 }), "project dimension");
});
test("cascade: removing a point / link removes the bound angle / radius / level (warning); Undo restores both", () => {
  const s = base();
  good(Logic.addAngle(s, { a: "P1", v: "P2", b: "P3" }), "A1");
  good(Logic.addAngle(s, { a: "P2", v: "P1", b: "P4" }), "A2");
  good(Logic.addRadius(s, { link: "L2" }), "R1");
  good(Logic.addLevel(s, { point: "P3" }), "E1");
  good(Logic.addLevel(s, { point: "P4" }), "E2");
  const doc = { spec: s };
  const h = makeHistory(() => { const f = JSON.stringify(doc.spec); return { full: f, key: f }; }, full => { doc.spec = JSON.parse(full); }, 50);
  h.reset();
  h.act("remove P3");
  const r = good(Logic.removeObjects(doc.spec, ["P3"]), "remove P3");
  h.track();
  ok(r.warnings.some(w => /Annotations removed with them: A1, E1/.test(w)), "warning: " + JSON.stringify(r.warnings));
  eq(["A2"], doc.spec.display.angles.map(x => x.id), "A2 stays");
  eq(["E2"], doc.spec.display.levels.map(x => x.id), "E2 stays");
  eq("remove P3", h.step(false), "undo");
  eq(["A1", "A2"], doc.spec.display.angles.map(x => x.id), "A1 back");
  eq(["E1", "E2"], doc.spec.display.levels.map(x => x.id), "E1 back");
  h.act("remove L2");
  const r2 = good(Logic.removeObjects(doc.spec, ["L2"]), "remove L2");
  h.track();
  ok(r2.warnings.some(w => /R1/.test(w)), "radius warning");
  ok(!doc.spec.display.radii, "empty list removed (cleanDisplay)");
  eq("remove L2", h.step(false), "undo L2");
  eq(["R1"], doc.spec.display.radii.map(x => x.id), "R1 back");
  // removing the last annotation of each new list leaves no empty list behind
  good(Logic.removeAnnotation(doc.spec, ["A1", "A2", "R1", "E1", "E2"]), "remove all");
  ok(!doc.spec.display.angles && !doc.spec.display.radii && !doc.spec.display.levels, "lists gone");
  ok(doc.spec.display.seq && doc.spec.display.seq.A === 2, "seq kept");
});
test("an arc changed to straight (editLink) keeps the radius label, hidden; Spec.pruneDisplay keeps unknown future lists", () => {
  const s = base();
  good(Logic.addRadius(s, { link: "L2" }), "R1");
  const l = s.links.find(x => x.id === "L2");
  delete l.type; delete l.radius; delete l.sweep;          // as a hand edit would leave it
  eq(["R1"], s.display.radii.map(x => x.id), "kept");
  ok(!Display.visible(s, run(s), "radius", s.display.radii[0]), "hidden while straight");
  s.display.future = [{ id: "Z1" }];
  Spec.pruneDisplay(s);
  eq([{ id: "Z1" }], s.display.future, "unknown list kept");
});
test("describe lists angles / radius labels / levels with their values; catalog lists the new functions", () => {
  const s = base();
  good(Logic.addAngle(s, { a: "P1", v: "P2", b: "P3", r: 30 }), "A1");
  good(Logic.addRadius(s, { link: "L2" }), "R1");
  good(Logic.addLevel(s, { point: "P3", dx: 0.5, dy: 0.5, prefix: "" }), "E1");
  const d = Logic.describe(s, run(s));
  const an = d.annotations;
  eq({ id: "A1", angle: ["P1", "P2", "P3"], r: 30, value: "90.0°" }, an.find(x => x.id === "A1"), "angle");
  eq({ id: "R1", radius: "L2", value: "R 2.50" }, an.find(x => x.id === "R1"), "radius");
  eq({ id: "E1", level: "P3", dx: 0.5, dy: 0.5, prefix: "", value: "-1.50" }, an.find(x => x.id === "E1"), "level");
  const fns = Logic.catalog().functions.map(f => f.fn);
  for (const f of ["addAngle", "addRadius", "addLevel"]) ok(fns.includes(f), "catalog " + f);
  const r = Logic.applyBatch(s, [{ fn: "addLevel", args: [{ point: "P2" }], as: "e" }, { fn: "updateAnnotation", args: ["${e.result}", { dy: 1 }] }]);
  good(r, "applyBatch");
  eq({ id: "E2", point: "P2", dx: 0, dy: 1 }, s.display.levels[1], "batch result");
});

console.log("grips (M3)");
test("annGrips: angle = three point markers (hint) + arc grip; radius = text grip on the arc; level = point marker + move grip", () => {
  const A = { x: 1, y: 0 }, V = { x: 0, y: 0 }, B = { x: 0, y: 1 };
  const ag = Grips.annGrips({ kind: "angle", ann: { id: "A1", a: "P1", v: "P2", b: "P3" }, owner: "i1", angle: { A, V, B, arcAt: { x: 0.5, y: 0.5 } } });
  eq(["annEnd", "annEnd", "annEnd", "annArc"], ag.map(g => g.kind), "angle kinds");
  eq(["ann:i1:A1:end:a", "ann:i1:A1:end:v", "ann:i1:A1:end:b", "ann:i1:A1:arc"], ag.map(g => g.key), "angle keys");
  eq([false, false, false, true], ag.map(g => g.drag), "only the arc drags");
  ok(/P2/.test(ag[1].hint), "vertex hint names the point");
  eq(V, ag[3].V, "arc grip knows the vertex");
  eq(["annEnd", "annEnd", "annEnd"], Grips.annGrips({ kind: "angle", ann: { id: "A1" }, owner: "i1", angle: { A, V, B } }).map(g => g.kind), "no arcAt = no arc grip");
  const arc = { cx: 0, cy: 0, r: 2, a1: 0, sw: Math.PI / 2 };
  const rg = Grips.annGrips({ kind: "radius", ann: { id: "R1", link: "L2", at: 1 }, owner: "i1", radius: { arc } });
  eq(["annRad"], rg.map(g => g.kind), "radius kind");
  near(0, rg[0].at.x, "at = 1: end of the sweep x", 1e-12); near(2, rg[0].at.y, "end y");
  const lg = Grips.annGrips({ kind: "level", ann: { id: "E1", point: "P3" }, owner: "i1", level: { P: { x: 3, y: -1 }, T: { x: 3.5, y: -0.5 } } });
  eq(["annEnd", "annLevel"], lg.map(g => g.kind), "level kinds");
  eq("ann:i1:E1:move", lg[1].key, "level move key (double press edits notes only)");
  eq([], Grips.annGrips({ kind: "level", ann: { id: "E1" }, owner: "i1", level: { P: null, T: { x: 0, y: 0 } } }), "missing point");
  eq([], Grips.annGrips({ kind: "radius", ann: { id: "R1" }, owner: "i1", radius: {} }), "no arc");
  ok(ag.every(Grips.isAnnGrip) && rg.every(Grips.isAnnGrip) && lg.every(Grips.isAnnGrip), "isAnnGrip");
});
test("drag maths: arc radius from the drag (whole px 8-200), radius text fraction, level dx / dy (Side Left mirrored); patches pass the Logic API", () => {
  eq(31, Grips.angleRFromDrag(30.6), "rounded"); eq(8, Grips.angleRFromDrag(2), "min 8"); eq(200, Grips.angleRFromDrag(900), "max 200"); eq(8, Grips.angleRFromDrag(undefined), "no value");
  const s = base(), r = run(s), L = run(s, { Side: 1 });
  good(Logic.addAngle(s, { a: "P1", v: "P2", b: "P3" }), "A1");
  good(Logic.addRadius(s, { link: "L2" }), "R1");
  good(Logic.addLevel(s, { point: "P3" }), "E1");
  good(Logic.updateAnnotation(s, "A1", { r: Grips.angleRFromDrag(55.2) }), "arc grip");
  const g = Display.radiusArc(r, s.display.radii[0]), M = Display.arcPointAt(g, 0.25);
  good(Logic.updateAnnotation(s, "R1", { at: Display.arcFracAt(g, M) }), "radius grip");
  eq(0.25, s.display.radii[0].at, "fraction back");
  const P = L.pts.P3, o = Display.noteOffsetAt(P, L.flip, { x: P.x - 1, y: P.y + 0.5 });
  eq({ dx: 1, dy: 0.5 }, o, "Left: moving the text outward (to -x) is dx +");
  good(Logic.updateAnnotation(s, "E1", o), "level grip");
  eq({ id: "A1", a: "P1", v: "P2", b: "P3", r: 55 }, s.display.angles[0], "angle after");
  eq({ id: "E1", point: "P3", dx: 1, dy: 0.5 }, s.display.levels[0], "level after");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

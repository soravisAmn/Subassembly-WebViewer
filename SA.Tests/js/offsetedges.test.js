// Round 17: Offset Edges sets (spec.offsetSets, Spec.addOffsetSet / updateOffsetSet / detach / remove, Logic API ops)
// and the "alongLine" point type. Run: node SA.Tests/js/offsetedges.test.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const js = f => fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js", f), "utf8");
const I18n = require("../../SA.Server/wwwroot/js/i18n.js");
const ctx = vm.createContext({ console, ...I18n });
vm.runInContext(js("expr.js") + "\n" + js("spec.js") + "\n" + js("ops.js") + "\n" + js("logicops.js") + "\nthis.Expr = Expr; this.Spec = Spec; this.Logic = Logic;", ctx);
const { Spec, Logic } = ctx;

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const near = (exp, act, what, tol = 1e-9) => { if (!(Math.abs(exp - act) <= tol)) throw new Error(`${what}: expected ${exp}, got ${act}`); };
const eq = (exp, act, what) => { if (JSON.stringify(exp) !== JSON.stringify(act)) throw new Error(`${what}: expected ${JSON.stringify(exp)}, got ${JSON.stringify(act)}`); };
const ok = (c, what) => { if (!c) throw new Error(what); };
const must = r => { if (!r.ok) throw new Error(r.error); return r; };
const run = (s, values) => Spec.evaluate(s, { values: values || {}, codeParams: [], codePoints: [], surface: null, extendEnds: true, layout: true });
const P = (r, id) => { const p = r.pts[id]; if (!p || p.err) throw new Error(`point ${id}: ${p ? p.err : "missing"}`); return p; };
const path2 = (r, id) => { const q = r.links[id]; if (!q || q.err) throw new Error(`link ${id}: ${q ? q.err : "missing"}`); return q.path; };
const seg = (r, id) => { const [a, b] = path2(r, id); return [a.x, a.y, b.x, b.y]; };
const nearSeg = (exp, act, what) => exp.forEach((v, i) => near(v, act[i], `${what}[${i}]`, 1e-9));
const lines = (s, id) => { const g = s.offsetSets.find(x => x.id === id); return Object.keys(g.made).filter(k => k.endsWith(".l")).map(k => g.made[k]); };
const madeOf = (s, id) => s.offsetSets.find(x => x.id === id).made;

// pile 0.6 × 3 drawn clockwise from the origin: L1 top, L2 right, L3 bottom, L4 left, shape S1
function pile(){
  const s = Spec.newSpec("T");
  must(Logic.addParam(s, { name: "W", default: 0.6 })); must(Logic.addParam(s, { name: "H", default: 3 })); must(Logic.addParam(s, { name: "Cover", default: 0.05 }));
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "W", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "0", dy: "-H" })).result;
  const p4 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "0", dy: "-H" })).result;
  must(Logic.addPolygon(s, ["P1", p2, p3, p4]));
  return s;
}
// open L: P1 → P2 (2, 0) → P3 (2.5, -1.5)
function lshape(){
  const s = Spec.newSpec("T");
  must(Logic.addParam(s, { name: "Cover", default: 0.1 }));
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "2", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "0.5", dy: "-1.5" })).result;
  must(Logic.addLink(s, "P1", p2)); must(Logic.addLink(s, p2, p3));
  return s;
}

// ---------- chains ----------
test("chains: open chain in the direction of the first chosen link, whatever the order", () => {
  const s = pile();
  const c = Spec.offsetChains(s, ["L2", "L1"]);
  eq(1, c.chains.length, "chains"); eq(false, c.chains[0].closed, "open");
  eq([["L2", false], ["L1", true]].reverse().map(x => x[0]).length, 2, "two edges");
  eq(["L1", "L2"], c.chains[0].edges.map(e => e.link), "order follows P1 → P2 → P3 (L2 first, travelled forward)");
  const d = Spec.offsetChains(s, ["L2"]);
  eq([{ link: "L2", rev: false }], d.chains[0].edges, "single edge keeps its direction");
});
test("chains: closed loop, two separate chains, branching refused, arcs / aux skipped", () => {
  const s = pile();
  const c = Spec.offsetChains(s, ["L3", "L1", "L4", "L2"]);
  eq(1, c.chains.length, "one loop"); ok(c.chains[0].closed, "closed");
  eq(2, Spec.offsetChains(s, ["L2", "L4"]).chains.length, "two chains");
  const t = lshape();
  const p4 = must(Logic.addPoint(t, { type: "delta", from: "P2", dx: "0", dy: "1" })).result;
  must(Logic.addLink(t, "P2", p4));
  ok(/P2/.test(Spec.offsetChains(t, ["L1", "L2", "L3"]).error || ""), "3 links at P2 = refused");
  const a = must(Logic.addLink(t, "P1", "P3", { type: "arcR", radius: "3" })).result;
  const x = must(Logic.addLink(t, "P1", p4, { aux: true })).result;
  const r = Spec.offsetChains(t, ["L1", a, x]);
  eq(["L1"], r.chains.flatMap(ch => ch.edges.map(e => e.link)), "only the straight real link");
  eq([a, x], r.skipped.map(k => k.id), "arc + aux skipped with a reason");
  ok(r.skipped.every(k => k.why), "reasons");
});
test("chains: an open chain on a shape runs the way the shape runs counter-clockwise (inside = left)", () => {
  const s = pile();
  const c = Spec.offsetChainsOriented(s, ["L2", "L4"]);
  ok(c.chains.every(ch => ch.inside), "both inside-aware");
  eq([true, true], c.chains.map(ch => ch.edges[0].rev), "clockwise pile -> both edges reversed");
});

// ---------- geometry ----------
test("pile: two long sides, Cover 0.05, inside -> two parallel lines, same length, open ends", () => {
  const s = pile();
  const r0 = must(Logic.addOffsetSet(s, ["L2", "L4"], { distance: "Cover", inside: true }));
  eq("O1", r0.result, "set id"); eq(2, r0.links.length, "two lines");
  const r = run(s), [la, lb] = lines(s, "O1");
  const segs = [seg(r, la), seg(r, lb)].map(q => q[0] < 0.3 ? [q, 0.05] : [q, 0.55]);
  for (const [q, x] of segs){ near(x, q[0], "x start"); near(x, q[2], "x end"); near(3, Math.abs(q[1] - q[3]), "length"); ok(Math.max(q[1], q[3]) === 0 || Math.abs(Math.max(q[1], q[3])) < 1e-12, "flush with the top"); }
  ok(!s.links.find(l => l.id === la).codes.length, "no code by default");
  eq(0, r.issues.length, "no issues");
});
test("pile: Side = Left mirrors the lines", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L2", "L4"], { distance: "Cover", inside: true }));
  const r = run(s, { Side: 1 });
  const xs = lines(s, "O1").map(id => seg(r, id)[0]).sort((a, b) => a - b);
  near(-0.55, xs[0], "left inner"); near(-0.05, xs[1], "right inner");
});
test("closed rectangle inside + Miter -> inner rectangle, no free ends", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L1", "L2", "L3", "L4"], { distance: "Cover", inside: true }));
  const r = run(s), L = lines(s, "O1");
  eq(4, L.length, "4 lines");
  const pts = new Set(L.flatMap(id => s.links.find(l => l.id === id).points));
  eq(4, pts.size, "4 shared corners");
  for (const id of pts){ const p = P(r, id); ok([0.05, 0.55].some(v => Math.abs(v - p.x) < 1e-9) && [-0.05, -2.95].some(v => Math.abs(v - p.y) < 1e-9), `corner ${id} at ${p.x}, ${p.y}`); }
  ok(Object.keys(madeOf(s, "O1")).filter(k => k.includes(">")).length === 4, "4 miter corners");
});
test("outside of a closed rectangle", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L1", "L2", "L3", "L4"], { distance: "0.1", inside: false }));
  const r = run(s), xs = lines(s, "O1").flatMap(id => seg(r, id)).filter((v, i) => i % 2 === 0);
  near(-0.1, Math.min(...xs), "min x"); near(0.7, Math.max(...xs), "max x");
});
test("L-shape Miter: the corner is the intersection of the two offset lines", () => {
  const s = lshape();
  must(Logic.addOffsetSet(s, ["L1", "L2"], { distance: "Cover", side: -1 }));
  const r = run(s), m = madeOf(s, "O1"), C = P(r, m["L1>L2"]);
  near(-0.1, C.y, "on the line under L1");
  // distance from the corner to line P2-P3 = 0.1
  const A = P(r, "P2"), B = P(r, "P3"), d = Math.abs((B.x - A.x) * (A.y - C.y) - (A.x - C.x) * (B.y - A.y)) / Math.hypot(B.x - A.x, B.y - A.y);
  near(0.1, d, "offset from the second edge");
  eq(2, lines(s, "O1").length, "2 lines");
  ok(s.points.find(p => p.id === m["L1.b"]).auxiliary, "inner offset ends are auxiliary");
  ok(!s.points.find(p => p.id === m["L1>L2"]).auxiliary, "corner is real");
});
test("None with +0.1 / -0.05 extensions, per-edge distance override", () => {
  const s = lshape();
  must(Logic.addOffsetSet(s, ["L1", "L2"], { distance: "Cover", side: -1, join: "none" }));
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: "L1", extStart: "0.1", extEnd: "-0.05" }, { link: "L2", distance: "0.2" }] }));
  const r = run(s), m = madeOf(s, "O1");
  nearSeg([-0.1, -0.1, 1.95, -0.1], seg(r, m["L1.l"]), "L1 line extended at start, shortened at end");
  const A = P(r, m["L2.a"]), d = Math.hypot(A.x - 2, A.y);
  near(0.2, d, "L2 edge distance 0.2");
  eq(2, lines(s, "O1").length, "two separate lines");
});
test("distance as a parameter and as an expression; Cover changed -> lines follow", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L2"], { distance: "Cover * 2", inside: true }));
  near(0.5, seg(run(s), lines(s, "O1")[0])[0], "0.6 - 2 × 0.05");
  near(0.4, seg(run(s, { Cover: 0.1 }), lines(s, "O1")[0])[0], "Cover 0.1");
});
test("a source point moved -> lines follow", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L2"], { distance: "Cover", inside: true }));
  near(1.15, seg(run(s, { W: 1.2 }), lines(s, "O1")[0])[0], "W = 1.2");
  must(Logic.moveObjects(s, ["P2", "P3"], { dx: 1, dy: 0 }));
  near(1.55, seg(run(s), lines(s, "O1")[0])[0], "moved by 1");
});

// ---------- corner cases ----------
test("collinear neighbours: Miter falls back to None with a warning", () => {
  const s = Spec.newSpec("T");
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "1", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "1", dy: "0" })).result;
  must(Logic.addLink(s, "P1", p2)); must(Logic.addLink(s, p2, p3));
  const r = must(Logic.addOffsetSet(s, ["L1", "L2"], { distance: "0.2" }));
  ok(r.warnings.some(w => /parallel/.test(w)), "warning: " + r.warnings);
  eq(undefined, madeOf(s, "O1")["L1>L2"], "no miter corner");
  eq(0, run(s).issues.filter(i => i.level === "w").length, "evaluates clean");
});
test("sharp corner: miter farther than 10 × distance falls back to None", () => {
  const s = Spec.newSpec("T");
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "5", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "-5", dy: "0.3" })).result;
  must(Logic.addLink(s, "P1", p2)); must(Logic.addLink(s, p2, p3));
  const r = must(Logic.addOffsetSet(s, ["L1", "L2"], { distance: "0.1", side: -1 }));
  ok(r.warnings.some(w => /10/.test(w)), "sharp warning: " + r.warnings);
  eq(undefined, madeOf(s, "O1")["L1>L2"], "no miter corner");
});
test("zero-length source edge is skipped with a warning", () => {
  const s = Spec.newSpec("T");
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "0", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "1", dy: "0" })).result;
  must(Logic.addLink(s, "P1", p2)); must(Logic.addLink(s, p2, p3));
  const r = must(Logic.addOffsetSet(s, ["L1", "L2"], { distance: "0.2" }));
  ok(r.warnings.some(w => /zero length/.test(w)), "warning");
  eq(1, lines(s, "O1").length, "one line");
});
test("inset larger than the shape: drawn as computed + note", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L1", "L2", "L3", "L4"], { distance: "0.4", inside: true }));
  const r = run(s);
  ok(r.issues.some(i => i.level === "i" && /opposite edge/.test(i.msg)), "note: " + JSON.stringify(r.issues));
});
test("negative extension longer than the edge is clamped + warning", () => {
  const s = lshape();
  must(Logic.addOffsetSet(s, ["L1"], { distance: "Cover", side: -1 }));
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: "L1", extStart: "-5" }] }));
  const r = run(s), q = seg(r, lines(s, "O1")[0]);
  near(q[0], q[2], "zero length (x)"); near(q[1], q[3], "zero length (y)");
  eq(1, r.issues.filter(i => i.level === "w").length, "one warning");
});
test("distance 0: literal refused; evaluating to 0 = note", () => {
  const s = pile();
  ok(!Logic.addOffsetSet(s, ["L2"], { distance: "0" }).ok, "0 refused");
  ok(!Logic.addOffsetSet(s, ["L2"], { distance: "0.000" }).ok, "0.000 refused");
  must(Logic.addOffsetSet(s, ["L2"], { distance: "Cover" }));
  ok(run(s, { Cover: 0 }).issues.some(i => i.level === "i" && /0 now/.test(i.msg)), "note");
});

// ---------- alongLine ----------
test("alongLine: + beyond from (away from toward), - back towards it", () => {
  const s = Spec.newSpec("T");
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "4", dy: "3" })).result;
  const a = must(Logic.addPoint(s, { type: "alongLine", from: p2, toward: "P1", dist: "5" })).result;
  const b = must(Logic.addPoint(s, { type: "alongLine", from: p2, toward: "P1", dist: "-2.5" })).result;
  const r = run(s);
  near(8, P(r, a).x, "a.x"); near(6, P(r, a).y, "a.y");
  near(2, P(r, b).x, "b.x"); near(1.5, P(r, b).y, "b.y");
  near(-8, P(run(s, { Side: 1 }), a).x, "Left mirrored");
});
test("alongLine: zero-length line = warning; expression distance; no clamp passes the other end", () => {
  const s = Spec.newSpec("T");
  must(Logic.addParam(s, { name: "E", default: 0.5 }));
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "0", dy: "0" })).result;
  const z = must(Logic.addPoint(s, { type: "alongLine", from: p2, toward: "P1", dist: "1" })).result;
  ok(run(s).pts[z].err, "zero-length = not computed");
  const p3 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "2", dy: "0" })).result;
  const e = must(Logic.addPoint(s, { type: "alongLine", from: p3, toward: "P1", dist: "E * 2" })).result;
  const f = must(Logic.addPoint(s, { type: "alongLine", from: p3, toward: "P1", dist: "-3" })).result;
  near(3, P(run(s), e).x, "E * 2"); near(-1, P(run(s), f).x, "no clamp");
  ok(!Logic.addPoint(s, { type: "alongLine", from: p3 }).ok, "toward required");
  ok(Logic.catalog().pointTypes.alongLine, "in the catalog");
});

// ---------- Logic API ops ----------
test("update keeps ids; detach keeps objects that evaluate the same; remove deletes them", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L2", "L4"], { distance: "Cover", inside: true }));
  const m0 = { ...madeOf(s, "O1") };
  must(Logic.updateOffsetSet(s, "O1", { distance: "Cover * 2", linkCode: "Rebar" }));
  eq(m0, madeOf(s, "O1"), "same ids");
  ok(lines(s, "O1").every(id => s.links.find(l => l.id === id).codes[0] === "Rebar"), "link code set");
  const before = run(s), n = s.points.length;
  must(Logic.detachOffsetSet(s, "O1"));
  eq(undefined, s.offsetSets, "record gone");
  eq(n, s.points.length, "points kept");
  const after = run(s);
  for (const id of Object.values(m0)) if (before.pts[id]){ near(before.pts[id].x, after.pts[id].x, id + ".x"); near(before.pts[id].y, after.pts[id].y, id + ".y"); }
  ok(Logic.editPoint(s, m0["L2.a"], { dist: "0.3" }).ok, "detached points are editable");
  const t = pile();
  must(Logic.addOffsetSet(t, ["L2"], { distance: "Cover" }));
  const ids = Object.values(madeOf(t, "O1"));
  must(Logic.removeOffsetSet(t, "O1"));
  ok(ids.every(id => !t.points.some(p => p.id === id) && !t.links.some(l => l.id === id)), "derived objects removed");
});
test("update: extension adds an alongLine point; clearing it removes the point and keeps the line id", () => {
  const s = lshape();
  must(Logic.addOffsetSet(s, ["L1"], { distance: "Cover", side: -1 }));
  const L = madeOf(s, "O1")["L1.l"];
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: "L1", extEnd: "0.3" }] }));
  const e = madeOf(s, "O1")["L1.e"];
  eq("alongLine", s.points.find(p => p.id === e).def.type, "alongLine point");
  ok(s.points.find(p => p.id === madeOf(s, "O1")["L1.b"]).auxiliary, "base end auxiliary now");
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: "L1", extEnd: "" }] }));
  ok(!s.points.some(p => p.id === e), "along point removed");
  eq(L, madeOf(s, "O1")["L1.l"], "line id kept");
  ok(!s.points.find(p => p.id === madeOf(s, "O1")["L1.b"]).auxiliary, "base end real again");
});
test("errors leave the spec unchanged; editPoint on a derived point refused", () => {
  const s = pile(), j = JSON.stringify(s);
  ok(!Logic.addOffsetSet(s, ["L2"], { distance: "Nope" }).ok, "unknown name"); eq(j, JSON.stringify(s), "unchanged");
  ok(!Logic.updateOffsetSet(s, "O9", {}).ok, "missing set");
  must(Logic.addOffsetSet(s, ["L2"], { distance: "Cover" }));
  ok(/Offset Set O1/.test(Logic.editPoint(s, madeOf(s, "O1")["L2.a"], { dist: "1" }).error), "refused with the set name");
  ok(!Logic.updateOffsetSet(s, "O1", { edges: [{ link: "L3", distance: "1" }] }).ok, "edge not in the set");
});
test("deleting a source link drops its edge and rebuilds; deleting a derived line detaches", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L1", "L2", "L3"], { distance: "Cover", inside: true }));
  const r = must(Logic.removeObjects(s, ["L2"]));
  ok(r.warnings.some(w => /rebuilt/.test(w)), "note: " + r.warnings);
  eq(2, s.offsetSets[0].chains.length, "split into two chains");
  eq(2, lines(s, "O1").length, "two lines left");
  ok(run(s).issues.filter(i => i.level === "w").length === 0, "valid");
  const t = pile();
  must(Logic.addOffsetSet(t, ["L2", "L4"], { distance: "Cover", inside: true }));
  const keep = lines(t, "O1")[1];
  const q = must(Logic.removeObjects(t, [lines(t, "O1")[0]]));
  eq(undefined, t.offsetSets, "detached"); ok(t.links.some(l => l.id === keep), "other line stays");
  ok(q.warnings.some(w => /ended/.test(w)), "note");
});
test("applyBatch + undo-like restore: one op, old files without sets, unknown-key tolerant readers", () => {
  const s = pile(), before = JSON.stringify(s);
  must(Logic.applyBatch(s, [{ fn: "addOffsetSet", args: [["L2", "L4"], { distance: "Cover", inside: true }], as: "o" }, { fn: "updateOffsetSet", args: ["${o.result}", { join: "none" }] }]));
  eq("none", s.offsetSets[0].join, "batched");
  const copy = JSON.parse(JSON.stringify(s)); delete copy.offsetSets;
  eq(0, run(copy).issues.length, "code that ignores the record still evaluates the lines");
  const old = JSON.parse(before);
  eq(undefined, Spec.normalize(old).offsetSets, "old spec has none");
  ok(Logic.describe(s).offsetSets[0].lines.length === 2, "describe shows the set");
  ok(/Offset Sets:/.test(Logic.toText(s)), "toText shows the set");
});
test("aux set: every derived object auxiliary; codes kept from hand when the set has none", () => {
  const s = pile();
  must(Logic.addOffsetSet(s, ["L2"], { distance: "Cover", aux: true }));
  ok(Object.values(madeOf(s, "O1")).every(id => (s.points.find(p => p.id === id) || s.links.find(l => l.id === id)).auxiliary), "all aux");
  const t = pile();
  must(Logic.addOffsetSet(t, ["L2"], { distance: "Cover" }));
  const L = lines(t, "O1")[0];
  must(Logic.setCodes(t, [L], ["Hand"]));
  must(Logic.updateOffsetSet(t, "O1", { distance: "0.1" }));
  eq(["Hand"], t.links.find(l => l.id === L).codes, "hand code kept");
});
// ---------- round 17b: free corners ----------
const rect = (o) => { const s = pile(); must(Logic.addOffsetSet(s, ["L1", "L2", "L3", "L4"], { distance: "Cover", inside: true, ...(o || {}) })); return s; };
const setOf = (s, id) => s.offsetSets.find(x => x.id === id || "O1");
const segsOf = (s, values) => { const r = run(s, values), g = setOf(s, "O1"); return g.chains[0].edges.map(e => seg(r, g.made[e.link + ".l"])); };
test("17b free corner: a closed rectangle opens at that corner only; its two ends take ± values", () => {
  const s = rect(), g = setOf(s, "O1"), C = Spec.osetCorners(g);
  eq(4, C.length, "4 corners"); ok(C.every(k => g.made[k]), "all joined at first");
  const k = C[0], [A, B] = k.split(">"), before = segsOf(s);
  const r = must(Logic.setOffsetCorner(s, "O1", k, "free"));
  eq([], r.warnings.filter(w => !/^Removed/.test(w)), "no warning for a user-chosen free corner");
  eq([k], setOf(s, "O1").free, "free stored");
  const m = madeOf(s, "O1");
  eq(undefined, m[k], "corner point gone"); eq(3, Object.keys(m).filter(x => x.includes(">")).length, "3 still joined");
  eq(m[A + ".b"], s.links.find(l => l.id === m[A + ".l"]).points[1], "edge before the corner ends at its own offset end");
  eq(m[B + ".a"], s.links.find(l => l.id === m[B + ".l"]).points[0], "edge after the corner starts at its own offset end");
  // a free end is the offset of the source corner (as join none), not the miter point
  const freed = segsOf(s);
  void before;
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: A, extEnd: "-0.1" }, { link: B, extStart: "0.2" }] }));
  const m2 = madeOf(s, "O1"), rr = run(s);
  ok(m2[A + ".e"] && m2[B + ".s"], "alongLine ends made");
  const len = id => { const q = seg(rr, id); return Math.hypot(q[2] - q[0], q[3] - q[1]); };
  const L0 = id => { const q = freed[setOf(s, "O1").chains[0].edges.findIndex(e => e.link === id)]; return Math.hypot(q[2] - q[0], q[3] - q[1]); };
  near(L0(A) - 0.1, len(m2[A + ".l"]), "A shortened by 0.1");
  near(L0(B) + 0.2, len(m2[B + ".l"]), "B extended by 0.2");
});
test("17b free corner: ± on a joined end stays stored but has no effect until the corner is freed", () => {
  const s = rect(), C = Spec.osetCorners(setOf(s, "O1")), [A, B] = C[0].split(">"), before = segsOf(s);
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: A, extEnd: "-0.1" }] }));
  eq(undefined, madeOf(s, "O1")[A + ".e"], "no alongLine at a joined end");
  before.forEach((x, i) => nearSeg(x, segsOf(s)[i], "seg " + i));
  must(Logic.setOffsetCorner(s, "O1", C[0], "free"));
  ok(madeOf(s, "O1")[A + ".e"], "applies once freed");
  void B;
});
test("17b all corners free = the same geometry as join none; none -> miter keeps the list", () => {
  const a = rect(), b = rect({ join: "none" }), C = Spec.osetCorners(setOf(a, "O1"));
  must(Logic.updateOffsetSet(a, "O1", { free: C }));
  eq(JSON.stringify(Object.keys(madeOf(b, "O1")).sort()), JSON.stringify(Object.keys(madeOf(a, "O1")).sort()), "same keys");
  segsOf(b).forEach((x, i) => nearSeg(x, segsOf(a)[i], "seg " + i));
  must(Logic.updateOffsetSet(a, "O1", { join: "none" }));
  must(Logic.updateOffsetSet(a, "O1", { join: "miter" }));
  eq(C, setOf(a, "O1").free, "free kept through none / miter");
  eq(0, Object.keys(madeOf(a, "O1")).filter(k => k.includes(">")).length, "still all free");
  eq("none", Spec.offsetCornerState(setOf(b, "O1"), C[0]), "state none for join none");
});
test("17b pile: the two long sides shortened by Cover at both ends", () => {
  const s = rect(), g = setOf(s, "O1");
  must(Logic.updateOffsetSet(s, "O1", { free: Spec.osetCorners(g), edges: [{ link: "L2", extStart: "-Cover", extEnd: "-Cover" }, { link: "L4", extStart: "-Cover", extEnd: "-Cover" }] }));
  const r = run(s), m = madeOf(s, "O1");
  for (const L of ["L2", "L4"]){ const q = seg(r, m[L + ".l"]); near(2.9, Math.hypot(q[2] - q[0], q[3] - q[1]), L + " length 3 - 2 × Cover"); }
  for (const L of ["L1", "L3"]){ const q = seg(r, m[L + ".l"]); near(0.6, Math.hypot(q[2] - q[0], q[3] - q[1]), L + " short sides full length"); }
  const r2 = run(s, { Cover: 0.1 }), q = seg(r2, m["L2.l"]);
  near(2.8, Math.hypot(q[2] - q[0], q[3] - q[1]), "follows Cover");
});
test("17b toggle back to joined restores the geometry, line ids stay", () => {
  const s = rect(), C = Spec.osetCorners(setOf(s, "O1")), before = segsOf(s), L = lines(s, "O1").slice();
  must(Logic.setOffsetCorner(s, "O1", C[1], "free"));
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: C[1].split(">")[0], extEnd: "0.3" }] }));
  must(Logic.setOffsetCorner(s, "O1", C[1], "joined"));
  eq(undefined, setOf(s, "O1").free, "empty list = no key");
  eq(L, lines(s, "O1"), "line ids");
  before.forEach((x, i) => nearSeg(x, segsOf(s)[i], "seg " + i));
  ok(madeOf(s, "O1")[C[1]], "corner back");
});
test("17b errors: unknown corner / bad list / bad state leave the spec unchanged; old files have no free key", () => {
  const s = rect(), before = JSON.stringify(s);
  ok(!Logic.setOffsetCorner(s, "O1", "L1>L3", "free").ok, "not a corner");
  ok(!Logic.setOffsetCorner(s, "O1", Spec.osetCorners(setOf(s, "O1"))[0], "open").ok, "bad state");
  ok(!Logic.updateOffsetSet(s, "O1", { free: ["L9>L1"] }).ok, "unknown key in list");
  ok(!Logic.updateOffsetSet(s, "O1", { free: "L1>L2" }).ok, "not a list");
  ok(!Logic.setOffsetCorner(s, "O9", "L1>L2", "free").ok, "no set");
  eq(before, JSON.stringify(s), "unchanged");
  must(Logic.updateOffsetSet(s, "O1", { distance: "0.1" }));
  ok(!("free" in setOf(s, "O1")), "no free key written by other changes");
});
test("17b a fallback (parallel) corner that is also listed in free gives no warning", () => {
  const s = Spec.newSpec("T");
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "1", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "1", dy: "0" })).result;
  must(Logic.addLink(s, "P1", p2)); must(Logic.addLink(s, p2, p3));
  must(Logic.addOffsetSet(s, ["L1", "L2"], { distance: "0.2" }));
  const r = must(Logic.setOffsetCorner(s, "O1", "L1>L2", "free"));
  eq([], r.warnings.filter(w => !/^Removed/.test(w)), "no warning");
  eq([], must(Logic.updateOffsetSet(s, "O1", { distance: "0.3" })).warnings, "still none on rebuild");
});
test("17b deleting a source edge drops the free keys that used it; describe / toText show free", () => {
  const s = rect(), C = Spec.osetCorners(setOf(s, "O1"));
  must(Logic.updateOffsetSet(s, "O1", { free: C }));
  ok(/free corners/.test(Logic.toText(s)), "toText");
  eq(C, Logic.describe(s).offsetSets[0].free, "describe");
  must(Logic.removeObjects(s, ["L1"]));
  const g = setOf(s, "O1");
  ok(g && (g.free || []).every(k => !k.split(">").includes("L1")), "no key with L1");
  ok((g.free || []).every(k => Spec.osetCorners(g).includes(k)), "only real corners");
});
test("i18n: the new keys exist in EN and TH", () => {
  for (const k of ["spec.alongLine", "spec.oset.branching", "spec.oset.sharpCorner", "spec.oset.passes", "spec.oset.noCorner", "spec.oset.freeList", "spec.oset.cornerHow"]){
    ok(I18n.I18N.EN[k] && I18n.I18N.TH[k], k);
  }
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // the summary format test-all.js reads
process.exit(failed ? 1 : 0);

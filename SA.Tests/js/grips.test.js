// Round 17b: Select tool + grips, pure part (SA.Server/wwwroot/js/grips.js) with the Logic API / underlay model it drives.
// Run: node SA.Tests/js/grips.test.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const js = f => fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js", f), "utf8");
const I18n = require("../../SA.Server/wwwroot/js/i18n.js");
const ctx = vm.createContext({ console, ...I18n });
vm.runInContext(["expr.js", "spec.js", "ops.js", "logicops.js", "underlay.js", "grips.js"].map(js).join("\n") +
  "\nthis.Expr = Expr; this.Spec = Spec; this.Ops = Ops; this.Logic = Logic; this.M = UnderlayMath; this.U = UnderlayModel; this.Grips = Grips;", ctx);
const { Spec, Ops, Logic, M, U, Grips } = ctx;
const Commands = require("../../SA.Server/wwwroot/js/commands.js");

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
const pos = s => { const r = run(s), p = {}; for (const k in r.pts) if (!r.pts[k].err) p[k] = { x: r.pts[k].x, y: r.pts[k].y }; return p; };
const kinds = g => g.grips.map(x => x.kind + (x.drag ? "" : "-")).join(",");

// P2 delta from P1 (2, 0) · P3 between P1-P2 · L1 P1-P2, L2 P2-P4 (P4 polar from P2)
function base(){
  const s = Spec.newSpec("T");
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "2", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "between", a: "P1", b: p2, t: "0.5" })).result;
  const p4 = must(Logic.addPoint(s, { type: "polar", from: p2, length: "1", angle: "90" })).result;
  must(Logic.addLink(s, "P1", p2)); must(Logic.addLink(s, p2, p4));
  return { s, p2, p3, p4 };
}
// pile 0.6 x 3 + closed inside set
function pileSet(){
  const s = Spec.newSpec("T");
  must(Logic.addParam(s, { name: "Cover", default: 0.05 }));
  const p2 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "0.6", dy: "0" })).result;
  const p3 = must(Logic.addPoint(s, { type: "delta", from: p2, dx: "0", dy: "-3" })).result;
  const p4 = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "0", dy: "-3" })).result;
  must(Logic.addPolygon(s, ["P1", p2, p3, p4]));
  must(Logic.addOffsetSet(s, ["L1", "L2", "L3", "L4"], { distance: "Cover", inside: true }));
  return s;
}

// ---------- Select state, Esc order, the command ----------
test("Select state: nothing running", () => {
  ok(Grips.isSelectState({}), "idle");
  for (const k of ["tool", "cmdRunning", "annTool", "ulTool", "ulCal", "addMode"]) ok(!Grips.isSelectState({ [k]: "x" }), k);
});
test("Esc order: grip drag → intersect → Offset Edges side → chain → tool → add mode → box → clear → nothing", () => {
  const all = { gripDrag: 1, ix: 1, oeSide: 1, tool: "link", chain: 1, addMode: 1, box: 1, picked: 1 };
  const order = [];
  let c = { ...all };
  for (const [step, key] of [["grip", "gripDrag"], ["intersect", "ix"], ["oedges", "oeSide"], ["chain", "chain"], ["tool", "tool"], ["addMode", "addMode"], ["box", "box"], ["clear", "picked"]]){
    order.push(Grips.escStep(c)); eq(step, order[order.length - 1], "step " + step); delete c[key];
  }
  eq(null, Grips.escStep(c), "nothing left");
});
test("command sel.tool: key V, no collision, first in Home and in Draw › Draw, active in the Select state", () => {
  const x = Commands.get("sel.tool");
  ok(x, "registered"); eq(["v"], x.keys, "key V"); eq("sel.tool", Commands.forKey("v").id, "V runs it");
  const owners = Commands.LIST.filter(c => (c.keys || []).includes("v")); eq(1, owners.length, "no other command on V");
  eq("sel.tool", Commands.RIBBON.find(t => t.id === "home").panels[0].items[0], "Home first");
  const d = Commands.RIBBON.find(t => t.id === "draw").panels[0].items[0];
  eq("sel.tool", Array.isArray(d) ? d[0] : d, "Draw › Draw first");
  ok(Commands.active("sel.tool", {}), "active idle"); ok(!Commands.active("sel.tool", { tool: "link" }), "not while drawing");
  eq(true, Commands.enabled("sel.tool", {}), "enabled outside Edit");
  ok(I18n.I18N.EN["cmd.sel.tool"] && I18n.I18N.TH["cmd.sel.tool.tip"], "label + tip");
});

// ---------- grips per object ----------
test("free point = one draggable grip; derived point = grey grip with a hint; origin refused", () => {
  const { s, p2, p3 } = base();
  const g = Grips.gripsFor([{ type: "dpt", id: p2 }, { type: "dpt", id: p3 }, { type: "dpt", id: "P1" }], { spec: s, pos: pos(s) });
  eq("point,point-,point-", kinds(g), "kinds");
  ok(g.grips[1].hint && g.grips[1].hint.includes(p3), "hint names the point");
  near(2, g.grips[0].at.x, "grip at the point");
});
test("straight link: two end grips + mid; mid draggable only when both ends are", () => {
  const { s, p2, p4 } = base();
  const g = Grips.gripsFor([{ type: "dlink", id: "L2" }], { spec: s, pos: pos(s) });
  eq("point,point,mid", kinds(g), "L2 ends free (delta, polar)");
  near(2, g.grips[2].at.x, "mid x"); near(0.5, g.grips[2].at.y, "mid y");
  eq([p2, p4], g.grips[2].ends, "ends");
  const g1 = Grips.gripsFor([{ type: "dlink", id: "L1" }], { spec: s, pos: pos(s) });
  eq("point-,point,mid-", kinds(g1), "L1 from the origin: mid blocked");
  ok(g1.grips[2].hint, "mid hint");
});
test("a shared point gets one grip; a selection of many grips gives none", () => {
  const { s } = base();
  const g = Grips.gripsFor([{ type: "dlink", id: "L1" }, { type: "dlink", id: "L2" }], { spec: s, pos: pos(s) });
  eq(1, g.grips.filter(x => x.key === "pt:P2").length, "P2 once");
  for (let i = 0; i < 40; i++) must(Logic.addLink(s, "P1", must(Logic.addPoint(s, { type: "delta", from: "P1", dx: String(i + 3), dy: "1" })).result));
  const many = Grips.gripsFor(s.links.map(l => ({ type: "dlink", id: l.id })), { spec: s, pos: pos(s) });
  ok(many.tooMany && !many.grips.length && many.notes.length, "too many");
});
test("Offset Edges line: grips at free ends only, joined ends give a hint; points of a set are grey", () => {
  const s = pileSet(), g = s.offsetSets[0], C = Spec.osetCorners(g), E = g.chains[0].edges[0].link, line = g.made[E + ".l"];
  let r = Grips.gripsFor([{ type: "dlink", id: line }], { spec: s, pos: pos(s) });
  eq(0, r.grips.length, "closed + miter: no grip"); eq(2, r.notes.length, "two joined-end hints");
  must(Logic.setOffsetCorner(s, "O1", C.find(k => k.startsWith(E + ">")), "free"));
  r = Grips.gripsFor([{ type: "dlink", id: line }], { spec: s, pos: pos(s) });
  eq(["oeEnd"], r.grips.map(x => x.kind), "end grip"); eq("extEnd", r.grips[0].field, "End ±"); eq(E, r.grips[0].edge, "edge");
  const pt = Grips.gripsFor([{ type: "dpt", id: g.made[E + ".b"] }], { spec: s, pos: pos(s) });
  ok(!pt.grips[0].drag && /O1/.test(pt.grips[0].hint), "set point refers to the set");
});
test("Offset Edges end grip: drag along the line -> End ± (+ extends), snapped, applied through updateOffsetSet", () => {
  const s = pileSet(), g = s.offsetSets[0], E = g.chains[0].edges[0].link;
  must(Logic.setOffsetCorner(s, "O1", Spec.osetCorners(g).find(k => k.startsWith(E + ">")), "free"));
  const p = pos(s), gr = Grips.gripsFor([{ type: "dlink", id: s.offsetSets[0].made[E + ".l"] }], { spec: s, pos: p }).grips[0];
  const cur = { x: gr.base.x + gr.dir.x * 0.123 + gr.dir.y * 0.4, y: gr.base.y + gr.dir.y * 0.123 - gr.dir.x * 0.4 };   // off the line too
  eq("0.1", Grips.extFromDrag(gr, cur, 0.05), "projected, rounded to 0.05");
  eq("-0.25", Grips.extFromDrag(gr, { x: gr.base.x - gr.dir.x * 0.26, y: gr.base.y - gr.dir.y * 0.26 }, 0.05), "shorten");
  eq("", Grips.extFromDrag(gr, gr.base, 0.05), "back to the base = no extension");
  eq("0.123", Grips.extFromDrag(gr, { x: gr.base.x + gr.dir.x * 0.1234, y: gr.base.y + gr.dir.y * 0.1234 }, 0), "no snap = 3 decimals");
  const before = run(s), L = s.offsetSets[0].made[E + ".l"];
  must(Logic.updateOffsetSet(s, "O1", { edges: [{ link: E, [gr.field]: "0.1" }] }));
  const len = r => { const q = r.links[L].path; return Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y); };
  near(len(before) + 0.1, len(run(s)), "line 0.1 longer");
  eq("+0.100", Grips.fmtExt("0.1"), "tooltip"); eq("0", Grips.fmtExt(""), "tooltip 0");
});
test("underlay: 4 corners + centre; locked = none + hint; hidden = none", () => {
  const list = U.add([], { name: "a.png", m: [0.01, 0, 0, -0.01, 1, 2], w: 400, h: 200 }).list;
  const g = Grips.gripsFor([{ type: "ul", id: list[0].id }], { underlays: list });
  eq("ulCorner,ulCorner,ulCorner,ulCorner,ulCentre", kinds(g), "grips");
  near(5, g.grips[2].at.x, "far corner x"); near(0, g.grips[2].at.y, "far corner y");
  near(3, g.grips[4].at.x, "centre x");
  const locked = U.setLocked(list, list[0].id, true).list;
  const gl = Grips.gripsFor([{ type: "ul", id: list[0].id }], { underlays: locked });
  eq(0, gl.grips.length, "locked"); ok(gl.notes[0].includes("a.png"), "hint names it");
  eq(0, Grips.gripsFor([{ type: "ul", id: list[0].id }], { underlays: U.setVisible(list, list[0].id, false).list }).grips.length, "hidden");
});
test("underlay corner: scale about the opposite corner, aspect kept; free only when asked; centre moves", () => {
  const u = U.add([], { name: "a.png", m: [0.01, 0, 0, -0.01, 0, 2], w: 400, h: 200 }).list[0];   // 4 x 2 m, top-left (0, 2)
  const g = Grips.gripsFor([{ type: "ul", id: u.id }], { underlays: [u] }).grips;
  // drag corner 2 (bottom-right, world (4, 0)) to (8, -1): opposite corner (0, 2) stays, factor 2 (projected)
  const m = Grips.underlayGripMatrix(u, g[2], g[2].at, { x: 8, y: -1 }, 400, 200, false);
  const c = M.corners(m, 400, 200);
  near(0, c[0].x, "opposite x"); near(2, c[0].y, "opposite y");
  near(c[2].x / 8, 1, "far corner on the diagonal x", 0.2);
  near(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]), "aspect kept");
  const mf = Grips.underlayGripMatrix(u, g[2], g[2].at, { x: 8, y: -1 }, 400, 200, true), cf = M.corners(mf, 400, 200);
  near(8, cf[2].x, "free x"); near(-1, cf[2].y, "free y");
  const mm = Grips.underlayGripMatrix(u, g[4], g[4].at, { x: g[4].at.x + 1, y: g[4].at.y - 0.5 }, 400, 200, false);
  near(1, mm[4], "moved x"); near(1.5, mm[5], "moved y");
  eq(null, Grips.underlayGripMatrix(u, g[2], g[2].at, { x: -5, y: 5 }, 400, 200, false), "through the opposite corner = refused");
});
test("underlay grip commit: one model step; a calibrated image becomes stale (manual), not silently lost; Delete removes it", () => {
  let list = U.add([], { name: "a.png", m: [0.01, 0, 0, -0.01, 0, 2], w: 400, h: 200 }).list;
  const id = list[0].id;
  list = U.calibrate(list, id, [0.01, 0, 0, -0.01, 0, 2], [{ px: 0, py: 0, x: 0, y: 2 }, { px: 400, py: 0, x: 4, y: 2 }], "aspect").list;
  const u = list[0], g = Grips.gripsFor([{ type: "ul", id }], { underlays: list }).grips;
  const m2 = Grips.underlayGripMatrix(u, g[2], g[2].at, { x: 8, y: -2 }, 400, 200, false);
  const r = U.transform(list, id, Grips.worldTransform(u.m, m2), "Scale image");
  ok(r.list[0].stale, "stale = calibration manual"); eq(2, r.list[0].points.length, "points kept");
  M.corners(r.list[0].m, 400, 200).forEach((p, i) => { const q = M.corners(m2, 400, 200)[i]; near(q.x, p.x, "c" + i + "x", 1e-9); near(q.y, p.y, "c" + i + "y", 1e-9); });
  eq(0, U.remove(list, id).list.length, "Delete");
  ok(U.transform(U.setLocked(list, id, true).list, id, [1, 0, 0, 1, 1, 0], "x").error, "locked refuses");
});
test("free point drag = the Move op: meaning kept, dependants follow; generated code unchanged by a zero drag", () => {
  const { s, p2, p3, p4 } = base();
  const v = Grips.dragPointVector({ x: 2, y: 0 }, { x: 2.5, y: 0.25 });
  const pl = Ops.plan(s, [p2], false), r0 = run(s);
  eq(0, pl.blocked.length, "movable");
  const before = JSON.stringify(s);
  Ops.apply(s, pl, { x: 0, y: 0 }, 1, pos(s), r0.raw);
  eq(before, JSON.stringify(s).replace(/"dx":"2"/, '"dx":"2"'), "zero drag keeps the spec text");
  Ops.apply(s, Ops.plan(s, [p2], false), v, 1, pos(s), run(s).raw);
  const r = run(s);
  near(2.5, r.pts[p2].x, "moved x"); near(0.25, r.pts[p2].y, "moved y");
  near(1.25, r.pts[p3].x, "between follows"); near(1.25, r.pts[p4].y, "polar from it follows");
  eq("delta", s.points.find(p => p.id === p2).def.type, "still a delta (meaning kept)");
});
test("underlayAt: the top visible picture under the point; none outside / hidden", () => {
  let list = U.add([], { name: "a.png", m: [0.01, 0, 0, -0.01, 0, 2], w: 400, h: 200 }).list;          // 0..4 x 0..2
  list = U.add(list, { name: "b.png", m: [0.01, 0, 0, -0.01, 3, 3], w: 200, h: 200 }).list;            // 3..5 x 1..3, drawn above
  const [a, b] = list.map(u => u.id);
  eq(a, Grips.underlayAt(list, 1, 1), "only a"); eq(b, Grips.underlayAt(list, 3.5, 1.5), "overlap = top (b)");
  eq(null, Grips.underlayAt(list, -1, 1), "outside");
  eq(a, Grips.underlayAt(U.setVisible(list, b, false).list, 3.5, 1.5), "hidden b skipped");
  eq(a, Grips.underlayAt(U.reorder(list, b, -1).list, 3.5, 1.5), "b moved under a");
  eq(null, Grips.underlayAt(list, 4.5, 0.5, () => ({ w: 100, h: 100 })), "size from the loaded picture");
});
test("click vs drag, step rounding", () => {
  ok(Grips.isClick(2, 2), "2 px = click"); ok(!Grips.isClick(3, 0), "3 px = drag");
  eq(0.15, Grips.roundStep(0.1499, 0.05), "0.05"); eq(0, Grips.roundStep(-0.01, 0.05), "no -0"); eq(1.235, Grips.roundStep(1.23456, 0), "3 decimals");
});
test("i18n: grip hints in EN and TH", () => {
  for (const k of ["grip.hint.setPoint", "grip.hint.derived", "grip.hint.joined", "grip.hint.locked", "grip.hint.midBlocked", "grip.hint.tooMany", "grip.undo.move", "grip.undo.oe", "grip.tip.scale", "grip.tip.type", "grip.typeHead"])
    ok(I18n.I18N.EN[k] && I18n.I18N.TH[k], k);
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // the summary format test-all.js reads
process.exit(failed ? 1 : 0);

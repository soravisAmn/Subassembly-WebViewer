// Round 16: image underlays, pure part (SA.Server/wwwroot/js/underlay.js): calibration fits, frames, transforms, model, history.
// Run: node SA.Tests/js/underlay.test.js
"use strict";
const path = require("path"), fs = require("fs"), vm = require("vm");
const { t, I18N } = require("../../SA.Server/wwwroot/js/i18n.js");
const { UnderlayMath: M, UnderlayModel: U } = require("../../SA.Server/wwwroot/js/underlay.js");
const makeHistory = (() => {
  const src = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/history.js"), "utf8").split("// ---------------- เอกสารของหน้าเว็บ")[0];
  const ctx = vm.createContext({ console, t });
  vm.runInContext(src + "\nthis.makeHistory = makeHistory;", ctx);
  return ctx.makeHistory;
})();

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const eq = (exp, act, what) => { if (exp !== act) throw new Error(`${what}: expected ${exp}, got ${act}`); };
const near = (exp, act, what, tol = 1e-9) => { if (!(Math.abs(exp - act) <= tol)) throw new Error(`${what}: expected ${exp}, got ${act}`); };
const noNaN = r => JSON.stringify(r).includes("NaN") || JSON.stringify(r).includes("null,") && false;

// a known picture -> world map: scale s (m / px), rotation rot (deg CCW), shift; y flip included
function known(s, rot, e, f){
  const r = rot * Math.PI / 180, c = Math.cos(r) * s, n = Math.sin(r) * s;
  return [c, n, n, -c, e, f];
}
const ptsOf = (m, pix) => pix.map(([px, py]) => ({ px, py, ...M.apply(m, px, py) }));

console.log("Calibration fits");
test("2 points: exact similarity (scale, rotation, shift) with the y flip", () => {
  const m0 = known(0.02, 30, 5, 100);
  const r = M.fitAspect(ptsOf(m0, [[100, 200], [900, 650]]));
  ok(r.ok, "fit ok");
  for (let i = 0; i < 6; i++) near(m0[i], r.m[i], "m[" + i + "]", 1e-9);
  near(0, r.rms, "rms", 1e-9);
  const d = M.describe(r.m);
  near(0.02, d.scaleX, "scale"); near(30, d.rotation, "rotation", 1e-9); near(0, d.shear, "shear", 1e-9); eq(false, d.mirrored, "not mirrored");
});
test("y flip: a point picked at the top of the picture is higher in the world", () => {
  const r = M.fitAspect([{ px: 0, py: 0, x: 0, y: 10 }, { px: 100, py: 0, x: 1, y: 10 }]);
  ok(r.ok, "fit ok");
  const top = M.apply(r.m, 50, 0), bottom = M.apply(r.m, 50, 400);
  ok(top.y > bottom.y, `top ${top.y} must be above bottom ${bottom.y}`);
  near(6, bottom.y, "400 px down at 0.01 m/px");
});
test("3+ points with noise: least squares, per-point errors and RMS, the bad point is marked", () => {
  const m0 = known(0.01, -12, 2, 3);
  const pts = ptsOf(m0, [[0, 0], [1000, 0], [1000, 800], [0, 800]]);
  pts[0].x += 0.001; pts[1].y -= 0.001; pts[2].x -= 0.0005;
  const r = M.fit(pts, "aspect");
  ok(r.ok, "fit ok");
  eq(4, r.errors.length, "one error per point");
  ok(r.rms > 0 && r.rms < 0.002, "small rms " + r.rms);
  near(Math.sqrt(r.errors.reduce((s, e) => s + e * e, 0) / 4), r.rms, "rms = root mean square of the errors");
  eq(-1, r.worst, "no point much worse than the others");
  pts[3].y += 0.5;                       // a typo in X4
  const r2 = M.fit(pts, "aspect");
  eq(3, r2.worst, "X4 is marked");
});
test("free mode: exact on 3 points (X scale ≠ Y scale), least squares on 4", () => {
  const m0 = [0.01, 0, 0, -0.05, 10, 200];          // vertical exaggeration 5 in the sketch
  const r = M.fitFree(ptsOf(m0, [[0, 0], [500, 0], [0, 300]]));
  ok(r.ok, "fit ok");
  for (let i = 0; i < 6; i++) near(m0[i], r.m[i], "m[" + i + "]", 1e-9);
  const d = M.describe(r.m);
  near(0.01, d.scaleX, "scale X"); near(0.05, d.scaleY, "scale Y"); near(0, d.shear, "no shear", 1e-9);
  const p4 = ptsOf(m0, [[0, 0], [500, 0], [0, 300], [500, 300]]); p4[3].x += 0.01;
  const r4 = M.fitFree(p4);
  ok(r4.ok && r4.rms > 0 && r4.rms < 0.01, "least squares on 4 " + r4.rms);
  const a = M.fitAspect(ptsOf(m0, [[0, 0], [500, 0], [0, 300]]));
  ok(a.ok && a.rms > 1, "keep aspect cannot follow the exaggeration (large error)");
});
test("degenerate input gives a message, never NaN", () => {
  const same = M.fitAspect([{ px: 5, py: 5, x: 0, y: 0 }, { px: 5, py: 5, x: 1, y: 1 }]);
  eq(false, same.ok, "identical pixels"); eq("ul.fit.samePixel", same.msg, "message");
  const pos = M.fitAspect([{ px: 0, py: 0, x: 3, y: 3 }, { px: 9, py: 9, x: 3, y: 3 }]);
  eq(false, pos.ok, "identical positions"); eq("ul.fit.samePos", pos.msg, "message");
  const lin = M.fitFree([{ px: 0, py: 0, x: 0, y: 0 }, { px: 10, py: 10, x: 1, y: 1 }, { px: 20, py: 20, x: 2, y: 2 }]);
  eq(false, lin.ok, "collinear"); eq("ul.fit.collinear", lin.msg, "message");
  eq("ul.fit.need2", M.fitAspect([{ px: 0, py: 0, x: 0, y: 0 }]).msg, "1 point");
  eq("ul.fit.need3", M.fitFree([{ px: 0, py: 0, x: 0, y: 0 }, { px: 1, py: 0, x: 1, y: 0 }]).msg, "free needs 3");
  for (const r of [same, pos, lin]) ok(!/NaN|Infinity/.test(JSON.stringify(r)), "no NaN in " + JSON.stringify(r));
  for (const k of ["ul.fit.need2", "ul.fit.need3", "ul.fit.samePixel", "ul.fit.samePos", "ul.fit.collinear"]) ok(I18N.EN[k] && I18N.TH[k], "message " + k);
});
test("relative-offset entry equals absolute entry; frame conversion (status bar and Edit origin -> world)", () => {
  const bar = { kind: "bar", bx: 4, oe: 100 };
  const abs = M.rowsToPoints([{ px: 0, py: 0, X: 1, Y: 101 }, { px: 100, py: 0, X: 3, Y: 102, rel: false }], bar).points;
  const rel = M.rowsToPoints([{ px: 0, py: 0, X: 1, Y: 101 }, { px: 100, py: 0, X: 2, Y: 1, rel: true }], bar).points;
  eq(JSON.stringify(abs.map(p => [p.x, p.y])), JSON.stringify(rel.map(p => [p.x, p.y])), "same world points");
  near(5, abs[0].x, "Offset 1 from a baseline at 4 = world x 5"); near(1, abs[0].y, "Elev 101 with origin elevation 100 = world y 1");
  const edit = { kind: "edit", ox: 10, oy: -2 };
  const w = M.toWorld(edit, 0, 0); near(10, w.x, "edit origin x"); near(-2, w.y, "edit origin y");
  const back = M.fromWorld(bar, 5, 1); near(1, back.X, "back X"); near(101, back.Y, "back Y");
  const rows = M.pointsToRows(rel.map(p => ({ ...p })), bar);
  near(2, rows[1].X, "saved points shown again as offsets"); eq(true, rows[1].rel, "rel");
  eq(1, M.rowsToPoints([{ px: 0, py: 0, X: 0, Y: 0 }, { px: 1, py: 1, X: NaN, Y: 0 }], bar).skipped[0], "row without a number skipped");
});

console.log("Transforms");
test("apply / inverse", () => {
  const m = known(0.03, 47, -3, 8), inv = M.inverse(m);
  const w = M.apply(m, 123, 456), p = M.apply(inv, w.x, w.y);
  near(123, p.x, "px", 1e-9); near(456, p.y, "py", 1e-9);
  eq(null, M.inverse([0, 0, 0, 0, 1, 1]), "singular");
});
test("Rotate 90° / 180° about the centre keeps the centre, quarter turns exact", () => {
  const list = U.add([], { name: "a.png", path: "a.png", m: known(0.01, 0, 0, 0), w: 1000, h: 500 }).list, id = list[0].id;
  const c0 = M.centre(list[0].m, 1000, 500);
  const r = U.rotateQuarter(list, id, -90, 1000, 500);
  eq(t("ul.h.rot90cw"), r.label, "label");
  const c1 = M.centre(r.list[0].m, 1000, 500);
  near(c0.x, c1.x, "centre x", 1e-12); near(c0.y, c1.y, "centre y", 1e-12);
  near(-90, M.describe(r.list[0].m).rotation, "rotation -90");
  const r2 = U.rotateQuarter(r.list, id, 180, 1000, 500);
  near(90, M.describe(r2.list[0].m).rotation, "then 180 = 90");
  const q = M.rotateAbout(0, 0, 90); eq(0, q[0], "cos 90 exact"); eq(1, q[1], "sin 90 exact");
});
test("Scale about a point keeps that point; keep aspect unless Free mode", () => {
  const list = U.add([], { name: "a.png", path: "a.png", m: known(0.01, 20, 1, 1) }).list, id = list[0].id;
  const fix = M.apply(list[0].m, 300, 200);
  const r = U.scale(list, id, fix.x, fix.y, 2.5, 4);
  const after = M.apply(r.list[0].m, 300, 200);
  near(fix.x, after.x, "fixed x", 1e-12); near(fix.y, after.y, "fixed y", 1e-12);
  const d = M.describe(r.list[0].m); near(d.scaleX, d.scaleY, "aspect kept (ky ignored)", 1e-12); near(0.025, d.scaleX, "factor 2.5");
  ok(U.scale(list, id, 0, 0, 0).error, "factor 0 refused");
  ok(U.scale(list, id, 0, 0, -2).error, "negative refused");
});
test("handle hit test and bounds", () => {
  const pts = [{ x: 10, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 80 }, { x: 10, y: 80 }];
  eq(1, M.hitHandle(pts, 103, 12), "near corner 2"); eq(-1, M.hitHandle(pts, 50, 50), "middle = none");
  eq(2, M.hitHandle(pts, 100, 79, 3), "nearest");
  const b = M.bounds([0.01, 0, 0, -0.01, 0, 0], 1000, 500);
  near(0, b.x0, "x0"); near(10, b.x1, "x1"); near(-5, b.y0, "y0"); near(0, b.y1, "y1");
  const pv = M.provisional({ cx: 3, cy: 4, scale: 50, W: 1000 }, 1200, 600);
  const c = M.centre(pv, 1200, 600); near(3, c.x, "centred x"); near(4, c.y, "centred y");
  near(12, M.bounds(pv, 1200, 600).x1 - M.bounds(pv, 1200, 600).x0, "60 % of a 20 m wide view");
});

console.log("Model");
test("project round trip: normalise, unknown fields kept, ids, order", () => {
  const file = [{ id: "U2", name: "b.jpg", path: "..\\photos\\b.jpg", m: [0.01, 0, 0, -0.01, 0, 0], opacity: 140, future: { x: 1 }, order: 1 },
                { id: "U2", path: "underlay\\a.png", m: "bad", order: 0 }, { path: "c.webp" }];
  const l = U.normalize(file);
  eq(3, l.length, "3 entries");
  eq("underlay\\a.png", l[0].path, "sorted by order");
  eq(3, new Set(l.map(u => u.id)).size, "ids unique");
  eq(100, l.find(u => u.name === "b.jpg").opacity, "opacity clamped");
  eq(1, l.find(u => u.name === "b.jpg").future.x, "unknown field kept");
  eq(55, l[0].opacity, "default opacity"); eq(true, l[0].visible, "visible"); eq(false, l[0].locked, "unlocked"); eq("aspect", l[0].mode, "mode");
  const json = JSON.parse(JSON.stringify(U.toProject(l)));
  eq(JSON.stringify(l), JSON.stringify(U.normalize(json)), "round trip unchanged");
  eq(undefined, U.toProject([]), "no underlays = no key");
  eq("U4", U.nextId(["U1", "U3", "x"]), "next id after the highest");
  const a = U.add(l, { name: "d.png", path: "d.png" });
  eq(3, a.list.find(u => u.id === a.id).order, "new image on top");
  ok(U.isImageName("A.JPEG") && !U.isImageName("a.gif") && !U.isImageName(".png"), "extensions");
});
test("locked image: geometry refused, display settings allowed; tools mark the calibration stale", () => {
  let l = U.add([], { name: "a.png", path: "a.png" }).list; const id = l[0].id;
  l = U.calibrate(l, id, known(0.01, 0, 0, 0), [{ px: 0, py: 0, x: 0, y: 0 }, { px: 100, py: 0, x: 1, y: 0 }], "aspect").list;
  l = U.move(l, id, 1, 0).list;
  eq(true, l[0].stale, "stale after Move");
  l = U.calibrate(l, id, l[0].m, l[0].points, "aspect").list;
  eq(undefined, l[0].stale, "Calibrate clears it");
  l = U.setLocked(l, id, true).list;
  ok(U.move(l, id, 1, 1).error, "Move refused");
  ok(U.rotateQuarter(l, id, 90, 10, 10).error, "Rotate refused");
  ok(U.calibrate(l, id, l[0].m, [], "aspect").error, "Calibrate refused");
  ok(U.setOpacity(l, id, 30).list, "opacity allowed");
  ok(U.setVisible(l, id, false).list, "hide allowed");
});

test("page project file (ProjectV3.content): underlays written only when there is one, read back unchanged", () => {
  const ctx = vm.createContext({ console, ...require("../../SA.Server/wwwroot/js/i18n.js") });
  const src = fs.readFileSync(path.join(__dirname, "../../SA.Server/wwwroot/js/project.js"), "utf8").split("// ---------------- page")[0];
  vm.runInContext(src + "\nthis.ProjectV3 = ProjectV3;", ctx);
  const ws = { assemblies: [], scenarios: [] }, st = { originElevation: 100, surface: [], surfaceOn: true, layout: false, extendEnds: true, bar: {} };
  ok(!("underlays" in ctx.ProjectV3.content(ws, st, () => false)), "no key without images");
  ws.underlays = U.add([], { name: "a.png", path: "underlay\\a.png", m: known(0.01, 5, 1, 2), w: 10, h: 20 }).list;
  const c = JSON.parse(JSON.stringify(ctx.ProjectV3.content(ws, st, () => false)));
  eq(JSON.stringify(ws.underlays), JSON.stringify(U.normalize(c.underlays)), "same list back");
  ws.underlays = [];
  ok(!("underlays" in ctx.ProjectV3.content(ws, st, () => false)), "empty list = no key");
});
console.log("History");
test("each tool is one undo step with its label; undo / redo restore m, opacity, visible, locked", () => {
  const doc = { underlays: U.add([], { name: "a.png", path: "a.png", m: known(0.01, 0, 0, 0) }).list };
  const id = doc.underlays[0].id;
  const h = makeHistory(() => { const s = JSON.stringify(doc); return { full: s, key: s }; }, full => { Object.assign(doc, JSON.parse(full)); });
  h.reset();
  const step = r => { ok(r.list, "op ok"); h.act(r.label); doc.underlays = r.list; ok(h.track(), "one step " + r.label); };
  const m0 = JSON.stringify(doc.underlays[0].m);
  step(U.move(doc.underlays, id, 2, 3));
  step(U.setOpacity(doc.underlays, id, 20));
  step(U.setVisible(doc.underlays, id, false));
  step(U.setLocked(doc.underlays, id, true));
  eq(4, h.size.undo, "4 steps");
  eq(t("ul.h.lock"), h.step(false), "undo Lock"); eq(false, doc.underlays[0].locked, "unlocked again");
  eq(t("ul.h.hide"), h.step(false), "undo Hide"); eq(true, doc.underlays[0].visible, "visible again");
  eq(t("ul.h.opacity"), h.step(false), "undo opacity"); eq(55, doc.underlays[0].opacity, "opacity back");
  eq(t("ul.h.move"), h.step(false), "undo Move"); eq(m0, JSON.stringify(doc.underlays[0].m), "m back");
  eq(t("ul.h.move"), h.step(true), "redo Move"); ok(m0 !== JSON.stringify(doc.underlays[0].m), "m moved again");
  const r = U.remove(doc.underlays, id); step(r);
  eq(0, doc.underlays.length, "removed"); h.step(false); eq(1, doc.underlays.length, "undo Remove brings it back");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);
if (typeof process === "object") process.exitCode = failed ? 1 : 0;

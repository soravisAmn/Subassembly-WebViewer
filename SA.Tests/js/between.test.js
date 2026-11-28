// Round 17b Part C: "On the line between 2 points" Mode ratio t / distance dl (spec.js evaluator, Spec.betweenMode, Logic.editPoint { mode }).
// JS = C# on the shim: drawing-cases.json "Round 17b between dl". Run: node SA.Tests/js/between.test.js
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

// a = P2 (1, 0), b = P3 (4, 4): length 5, unit (0.6, 0.8)
function line(){
  const s = Spec.newSpec("T");
  must(Logic.addParam(s, { name: "Length", default: 5 })); must(Logic.addParam(s, { name: "Cover", default: 0.5 }));
  const a = must(Logic.addPoint(s, { type: "delta", from: "P1", dx: "1", dy: "0" })).result;
  const b = must(Logic.addPoint(s, { type: "delta", from: a, dx: "3", dy: "4" })).result;
  const c = must(Logic.addPoint(s, { type: "between", a, b, t: "0.5" })).result;
  return { s, a, b, c };
}
const def = (s, id) => s.points.find(p => p.id === id).def;

test("ratio t: old points have no mode and evaluate as before", () => {
  const { s, c } = line();
  eq(undefined, def(s, c).mode, "no mode key");
  const q = P(run(s), c); near(2.5, q.x, "x"); near(2, q.y, "y");
});
test("dl: + toward b, − beyond a, more than the length passes b", () => {
  const { s, a, b, c } = line();
  must(Logic.editPoint(s, c, { mode: "dl", dl: "1" }));
  eq({ type: "between", a, b, mode: "dl", dl: "1" }, def(s, c), "def shape (t dropped)");
  let q = P(run(s), c); near(1.6, q.x, "x +1"); near(0.8, q.y, "y +1");
  must(Logic.editPoint(s, c, { dl: "-0.5" })); q = P(run(s), c); near(0.7, q.x, "x -0.5"); near(-0.4, q.y, "y -0.5");
  must(Logic.editPoint(s, c, { dl: "6" })); q = P(run(s), c); near(4.6, q.x, "x beyond b"); near(4.8, q.y, "y beyond b");
  must(Logic.editPoint(s, c, { dl: "0" })); q = P(run(s), c); near(1, q.x, "0 = at a");
});
test("dl: expression Length - Cover, parameters follow; points a / b kept by the switch", () => {
  const { s, a, b, c } = line();
  must(Logic.editPoint(s, c, { mode: "dl", dl: "Length - Cover" }));
  near(1 + 0.6 * 4.5, P(run(s), c).x, "4.5 along");
  near(1 + 0.6 * 3, P(run(s, { Cover: 2 }), c).x, "Cover 2");
  eq([a, b], [def(s, c).a, def(s, c).b], "a / b kept");
});
test("mode switch converts plain numbers both ways", () => {
  const { s, c } = line();
  must(Logic.editPoint(s, c, { mode: "dl" }));
  eq("2.5", def(s, c).dl, "t 0.5 × 5"); eq(undefined, def(s, c).t, "t gone");
  must(Logic.editPoint(s, c, { dl: "1" }));
  must(Logic.editPoint(s, c, { mode: "t" }));
  eq({ t: "0.2", mode: undefined, dl: undefined }, { t: def(s, c).t, mode: def(s, c).mode, dl: def(s, c).dl }, "dl 1 / 5");
});
test("mode switch keeps an expression as typed + note", () => {
  const { s, c } = line();
  must(Logic.editPoint(s, c, { mode: "dl", dl: "Length - Cover" }));
  const r = must(Logic.editPoint(s, c, { mode: "t" }));
  eq("Length - Cover", def(s, c).t, "text kept");
  ok((r.warnings || []).some(w => /not converted/.test(w)), "note: " + JSON.stringify(r.warnings));
});
test("zero-length line in dl mode = the alongLine error (C# AlongLine warns the same way)", () => {
  const { s, a, c } = line();
  must(Logic.editPoint(s, c, { b: a, mode: "dl", dl: "1" }));
  const q = run(s).pts[c];
  ok(q && q.err && /zero length/.test(q.err), "error: " + (q && q.err));
});
test("dl checked as an expression; rename of a parameter reaches dl", () => {
  const { s, c } = line();
  ok(!Logic.editPoint(s, c, { mode: "dl", dl: "Nope + 1" }).ok, "unknown name refused");
  must(Logic.editPoint(s, c, { mode: "dl", dl: "Cover * 2" }));
  must(Logic.editParam(s, "Cover", { name: "Cov" }));
  eq("Cov * 2", def(s, c).dl, "renamed");
});
test("Spec.betweenMode is pure and keeps other fields", () => {
  const d = { type: "between", a: "P2", b: "P3", t: "0.25" };
  const r = Spec.betweenMode(d, "dl", 8);
  eq({ type: "between", a: "P2", b: "P3", mode: "dl", dl: "2" }, r.def, "converted"); ok(r.converted, "flag");
  eq("0.25", d.t, "input untouched");
  ok(!Spec.betweenMode(d, "dl", null).converted, "unknown length = not converted");
});
test("i18n keys in EN and TH", () => {
  for (const k of ["ui.btw.mode", "ui.btw.ratio", "ui.btw.dist", "ui.btw.dlHint", "ui.btw.undo", "logicops.betweenNotConverted"]) ok(I18n.I18N.EN[k] && I18n.I18N.TH[k], k);
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // the summary format test-all.js reads
process.exit(failed ? 1 : 0);

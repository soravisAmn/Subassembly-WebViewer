// Logic API (รอบ 5 M1) — ฟังก์ชันล้วนชุดเดียวสำหรับแก้ logic / object ของส่วนที่วาด (ไม่แตะ DOM / state · ใช้ได้ทั้งเว็บและ node)
//   UI ทุกที่ (ต้นไม้ Conditions, แท็บ Logic, "เกิดเมื่อ", Daylight Cut/Fill, ปุ่มรอบ 4c, B) เรียกชุดนี้ผ่าน specEdit — prompt-6 ห่อเป็นเครื่องมือ MCP
//   ผล: { ok: true, ...ผล, warnings? } หรือ { ok: false, error: "ข้อความไทย" } — error = spec ไม่เปลี่ยนเลย (ทำบนสำเนาก่อน ผ่านแล้วค่อยแทน)
//   opts (ตัวสุดท้าย ไม่ใส่ก็ได้) = { codeParams } — parameter ของโค้ดเดิม (ไฟล์ที่ import) ที่นิพจน์ใช้ได้
//   รูปแบบ spec.logic เดิมไม่เปลี่ยน (conditions / decisions / branches — ดู docs/prompts/prompt-4-design.md) · รายละเอียด / ตัวอย่างใน docs/logic-api.md
"use strict";
// round 14: tx() of js/i18n.js (node tests that require this file get it from there; the page and vm tests already have it)
if (typeof tx !== "function" && typeof require === "function") ({ tx: globalThis.tx, tAll: globalThis.tAll } = require("./i18n.js"));
const Logic = (() => {
  // ชื่อที่โค้ด C# ที่สร้างใช้เอง (ตรงกับ CodeGenerator.Reserved) — ตั้งเป็นชื่อ parameter / เงื่อนไข / variable ไม่ได้
  const RESERVED = new Set(("cs F Deg Pt Measure Source surface Math Point Link Shape ObjectId " +
    "Seg Arc Delta Polar SlopeLength SlopeToSurface OnSurface Between Intersect Offset AlongLine ExtendToGround Opt FollowClipped Tangent Rotate Arc3 ArcR Fillet Join AddPoint AddLink AddShape " +
    "i FollowSurface Check Warn TargetSurface GetLong GetDouble Elevation Ground Exists PX PY Eq Try Cond Val V VN FirstOf Severe abstract as base bool break byte case catch char checked class const continue " +
    "decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal " +
    "is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc " +
    "static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while var").split(" "));

  // ---------- ตัวช่วย ----------
  class LogicError extends Error {}
  const fail = msg => { throw new LogicError(msg); };
  // ทำบนสำเนา: fn(สำเนา) คืนผล (object) → แทน key บนสุดของ spec เดิมด้วยของสำเนา (spec ตัวเดิม UI / History ยังถือได้)
  function txn(spec, fn){   // round 14: was tx(); the name tx() is now the string table (js/i18n.js)
    if (!spec || typeof spec !== "object") return { ok: false, error: tx("logicops.noSpec") };
    const work = JSON.parse(JSON.stringify(spec));
    let r;
    try{ r = fn(work); }
    catch(e){ return { ok: false, error: e instanceof LogicError ? e.message : (e && e.message) || String(e) }; }
    if (r && r.ok === false) return r;
    for (const k of Object.keys(spec)) if (!(k in work)) delete spec[k];
    for (const k of Object.keys(work)) spec[k] = work[k];
    return Object.assign({ ok: true }, r && typeof r === "object" && !Array.isArray(r) ? r : { result: r });
  }
  const LG = spec => { const lg = spec.logic = spec.logic || {}; for (const k of ["conditions", "decisions", "branches"]) lg[k] = lg[k] || []; return lg; };
  const byId = (list, id) => (list || []).find(o => o.id === id);
  const nextId = (list, pre) => { let k = 0; for (const x of list){ const m = new RegExp(`^${pre}(\\d+)$`).exec(x.id); if (m) k = Math.max(k, +m[1]); } return pre + (k + 1); };
  const cond = (spec, name) => ((spec.logic || {}).conditions || []).find(c => c.name === name);
  const needCond = (spec, name) => cond(spec, name) || fail(tx("logicops.noCondition", { name }));
  const needDec = (spec, id) => byId((spec.logic || {}).decisions, id) || fail(tx("logicops.noDecision", { id }));
  const needBr = (spec, id) => byId((spec.logic || {}).branches, id) || fail(tx("logicops.noBranch", { id }));
  const brsOf = (spec, did) => LG(spec).branches.filter(b => b.decision === did);
  const isElse = b => b.case === "else";

  // ชื่อใช้ได้ไหม — ห้ามซ้ำ parameter / เงื่อนไข / จุด, ห้ามชื่อที่โค้ดใช้เอง / คำสงวน / ชื่อฟังก์ชัน (except = ชื่อเดิมของตัวที่เปลี่ยนชื่อ)
  function nameError(spec, name, opts, except){
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return tx("logicops.theNameCannotBe", { name });
    if (RESERVED.has(name) || /^([PpLlSsBbDdCcVvRrAa]\d+|surface\d+)$/.test(name)) return tx("logicops.cannotBeUsedAs", { name });
    if (Expr.KEYWORDS.has(name.toLowerCase()) || Expr.FUNCS[name.toLowerCase()]) return tx("logicops.cannotBeUsedAs2", { name });
    const used = new Set(Spec.names(spec, (opts || {}).codeParams).concat(((spec.logic || {}).conditions || []).map(c => c.name), spec.points.map(p => p.id)));
    if (name !== except && used.has(name)) return tx("logicops.theNameExistsAlready", { name });
    return null;
  }
  // ตรวจนิพจน์: want = "bool" | "num" → โยน error ไทย
  function checkExpr(spec, src, want, opts, what){
    const s = String(src ?? "").trim();
    if (!s) fail(tx("logicops.empty", { v1: what || tx("logicops.expression") }));
    const r = Expr.check(s, Spec.names(spec, (opts || {}).codeParams), { ...Spec.exprOpts(spec), want, allowI: what && /^A\d+ d[xy]$/.test(what) });
    if (!r.ok) fail(`${what || tx("logicops.expression")}: ${r.error}`);
    return s;
  }
  // เงื่อนไข / variable อ้างกันเป็นวง (ผ่านชื่อในนิพจน์ — variable: expr + rules)
  function condCycle(spec){
    const lg = spec.logic || {}, by = {};
    for (const c of lg.conditions || []) by[c.name] = [c.expr];
    for (const v of lg.variables || []) by[v.name] = [v.expr, ...(v.rules || []).flatMap(r => [r.when, r.value])];
    const state = {};
    const names = src => { const r = Expr.check(String(src || "0"), [], {}); return r.ast ? [...Expr.vars(r.ast)] : []; };
    const visit = (n, path) => {
      if (state[n] === 2) return null;
      if (state[n] === 1) return path.concat(n);
      state[n] = 1;
      const refs = by[n].flatMap(names).filter(v => by[v]);
      for (const m of refs){ const c = visit(m, path.concat(n)); if (c) return c; }
      state[n] = 2; return null;
    };
    for (const n of Object.keys(by)){ const cyc = visit(n, []); if (cyc) return cyc; }
    return null;
  }
  // variable อ้างจุดที่ (ทางตรง / อ้อม) ใช้ variable นั้นในนิพจน์ = วนผ่านจุด
  function varPointCycle(spec){
    const vars = (spec.logic || {}).variables || [];
    const usesName = (p, n) => (Spec.EXPR_FIELDS[p.def.type] || []).some(k => p.def[k] != null && new RegExp(`\\b${n}\\b`).test(String(p.def[k])));
    const exprsOf = v => [v.expr, ...(v.rules || []).flatMap(r => [r.when, r.value])];
    const refsOf = v => exprsOf(v).flatMap(e => { const r = Expr.check(String(e || "0"), [], {}); return r.ast ? [...Expr.vars(r.ast)] : []; });
    // variable ที่พึ่ง v (ทางตรง / อ้อม ผ่าน variable อื่น) รวม v เอง
    const dependents = v => {
      const out = new Set([v.name]);
      for (let more = true; more; ){ more = false; for (const w of vars) if (!out.has(w.name) && refsOf(w).some(n => out.has(n))){ out.add(w.name); more = true; } }
      return out;
    };
    for (const v of vars){
      const pts = exprsOf(v).flatMap(e => Expr.pointRefsOf(e)), dep = dependents(v);
      for (const P of pts) for (const q of spec.points)
        for (const n of dep) if (usesName(q, n) && Spec.dependsOn(spec, P, q.id)) return [v.name, P, ...(P === q.id ? [] : [q.id]), ...(n === v.name ? [] : [n]), v.name];
    }
    return null;
  }
  const noCycle = spec => { const c = condCycle(spec) || varPointCycle(spec); if (c) fail(tx("logicops.circularReference", { v1: c.join(" → ") })); };
  // object ในกิ่งเหล่านี้ (Set ของ id กิ่ง)
  const objsIn = (spec, B) => [...spec.points, ...spec.links, ...spec.shapes].filter(o => B.has(o.branch));
  const HOW = { parent: 1, always: 1, remove: 1 };
  const needHow = how => { const h = how || "parent"; if (!HOW[h]) fail(tx("logicops.howMustBeParent", { how })); return h; };
  // ชื่อเริ่มต้น Cond1, Cond2, ...
  function freeCondName(spec, opts, base = "Cond"){
    for (let i = 1; ; i++){ const n = base + i; if (!nameError(spec, n, opts)) return n; }
  }
  // ค่า case ของ switch → ตัวเลข
  function caseNum(v){
    const n = typeof v === "number" ? v : Number(String(v ?? "").trim());
    if (String(v ?? "").trim() === "" || !isFinite(n)) fail(tx("logicops.aCaseValueMust", { v }));
    return n;
  }
  const sameCase = (a, b) => Math.abs(a - b) <= Expr.EPS;
  const risksOf = (spec, ids) => { const s = ids ? new Set(ids) : null; return Spec.branchRisks(spec).filter(r => !s || s.has(r.id)); };

  // ---------- เงื่อนไข ----------
  // o = { name?, expr, note?, parentBranch?, decision (ค่าเริ่ม true), label?, yes?, no? }
  //   decision = true: ได้ decision if + กิ่ง ใช่ / ไม่ใช่ ด้วย (parentBranch = กิ่ง "ไม่ใช่" ของ decision อื่น = elif)
  function addCondition(spec, o, opts){
    return txn(spec, s => {
      o = o || {};
      const name = o.name == null || o.name === "" ? freeCondName(s, opts) : String(o.name).trim();
      const bad = nameError(s, name, opts); if (bad) fail(bad);
      const expr = checkExpr(s, o.expr, "bool", opts, tx("logicops.condition", { name }));
      if (o.parentBranch) needBr(s, o.parentBranch);
      if (o.decision === false){
        const lg = LG(s), id = nextId(lg.conditions, "C");
        lg.conditions.push(o.note ? { id, name, expr, note: o.note } : { id, name, expr });
        return { cond: id, name };
      }
      const r = Spec.addIf(s, { name, expr, note: o.note, parent: o.parentBranch || null, label: o.label, yes: o.yes, no: o.no });
      return { ...r, name };
    });
  }
  function editCondition(spec, name, ch, opts){
    return txn(spec, s => {
      const c = needCond(s, name);
      if (ch && "expr" in ch) c.expr = checkExpr(s, ch.expr, "bool", opts, tx("logicops.condition", { name }));
      if (ch && "note" in ch){ if (ch.note) c.note = String(ch.note); else delete c.note; }
      noCycle(s);
      return { cond: c.id };
    });
  }
  function renameCondition(spec, oldName, name, opts){
    return txn(spec, s => {
      needCond(s, oldName);
      name = String(name ?? "").trim();
      if (name === oldName) return {};
      const bad = nameError(s, name, opts, oldName); if (bad) fail(bad);
      Spec.renameCond(s, oldName, name);
      return { name };
    });
  }
  // decision ที่ใช้เงื่อนไขนี้ (test = ชื่อ) ลบด้วยตาม how · นิพจน์อื่นยังใช้ = ไม่ยอม (บอกรายการ)
  function removeCondition(spec, name, o){
    return txn(spec, s => {
      needCond(s, name);
      const how = needHow(o && o.how);
      const users = Spec.condUses(s, name);
      if (users.length) fail(tx("logicops.cannotBeDeletedIt", { name, v2: users.join(", ") }));
      const touched = [], an0 = annIds(s);
      for (const d of [...LG(s).decisions]) if (d.test === name && byId(LG(s).decisions, d.id)) touched.push(...removeDecisionIn(s, d.id, how));
      const lg = LG(s); lg.conditions = lg.conditions.filter(c => c.name !== name);
      return { touched, ...annLostWarn(s, an0) };
    });
  }

  // ---------- decision ----------
  // o = { parentBranch?, kind: "if" | "switch", test, label?, cases?: [{ value, label? }], elseLabel? }
  function addDecision(spec, o, opts){
    return txn(spec, s => {
      o = o || {};
      const kind = o.kind === "switch" ? "switch" : o.kind == null || o.kind === "if" ? "if" : fail(tx("logicops.kindMustBeIf", { kind: o.kind }));
      const test = checkExpr(s, o.test, kind === "switch" ? "num" : "bool", opts, kind === "switch" ? tx("logicops.switchExpressionNumber") : tx("logicops.ifExpressionTrueFalse"));
      if (o.parentBranch) needBr(s, o.parentBranch);
      const lg = LG(s), id = nextId(lg.decisions, "D");
      lg.decisions.push({ id, parent: o.parentBranch || null, kind, test, label: o.label || test });
      const branches = [];
      const add = (c, label) => { const b = nextId(lg.branches, "B"); lg.branches.push({ id: b, decision: id, case: c, label }); branches.push(b); };
      if (kind === "if"){ add(true, o.yes || tx("logic.yes")); add(false, o.no || tx("logic.no")); }
      else {
        const seen = [];
        for (const c of o.cases || []){
          const v = caseNum(c.value);
          if (seen.some(x => sameCase(x, v))) fail(tx("logicops.caseValueIsRepeated", { v }));
          seen.push(v); add(v, c.label || `= ${v}`);
        }
        add("else", o.elseLabel || tx("logic.else"));
      }
      return { decision: id, branches };
    });
  }
  // ch = { test?, label?, kind? } — เปลี่ยน kind: if → switch = ใช่ → case 1, ไม่ใช่ → else · switch → if ได้เมื่อมี case เดียว (+ else)
  function editDecision(spec, id, ch, opts){
    return txn(spec, s => {
      const d = needDec(s, id); ch = ch || {};
      const kind = ch.kind == null ? d.kind || "if" : ch.kind === "switch" || ch.kind === "if" ? ch.kind : fail(tx("logicops.kindMustBeIf", { kind: ch.kind }));
      if (kind !== (d.kind || "if")){
        const bs = brsOf(s, id);
        if (kind === "switch"){ for (const b of bs){ if (b.case === true || b.case === "true") b.case = 1; else b.case = "else"; } }
        else {
          const cs = bs.filter(b => !isElse(b));
          if (cs.length > 1) fail(tx("logicops.switchHasCasesIt", { v1: d.label || id, n: cs.length }));
          for (const b of bs) b.case = !isElse(b);
          if (!bs.some(b => b.case === true)){ const n = nextId(LG(s).branches, "B"); LG(s).branches.push({ id: n, decision: id, case: true, label: tx("logic.yes") }); }
          if (!bs.some(b => b.case === false)){ const n = nextId(LG(s).branches, "B"); LG(s).branches.push({ id: n, decision: id, case: false, label: tx("logic.no") }); }
        }
        d.kind = kind;
      }
      const test = "test" in ch ? ch.test : d.test;
      d.test = checkExpr(s, test, kind === "switch" ? "num" : "bool", opts, kind === "switch" ? tx("logicops.switchExpressionNumber") : tx("logicops.ifExpressionTrueFalse"));
      if ("label" in ch) d.label = String(ch.label || "").trim() || d.test;
      return { decision: id };
    });
  }
  // ลบ decision + ที่ซ้อนอยู่ข้างใน (ใช้ภายใน — s = สำเนาใน tx แล้ว) — how: parent (กิ่งแม่) · always (เกิดเสมอ) · remove (ลบ object ด้วย)
  function removeDecisionIn(s, id, how){
    const t = Spec.decisionTree(s, id), moved = [];
    if (how === "always") for (const o of objsIn(s, new Set(t.branches))){ delete o.branch; moved.push(o.id); }
    return moved.concat(Spec.removeDecision(s, id, how === "remove" ? "remove" : "move"));
  }
  function removeDecision(spec, id, o){
    return txn(spec, s => { needDec(s, id); const an0 = annIds(s); return { touched: removeDecisionIn(s, id, needHow(o && o.how)), ...annLostWarn(s, an0) }; });
  }
  // ย้าย decision ทั้งก้อนไปซ้อนในกิ่งอื่น (null = ระดับบนสุด) — ห้ามย้ายเข้ากิ่งของตัวเอง / ที่ซ้อนอยู่ข้างใน
  function moveDecision(spec, id, parentBranch){
    return txn(spec, s => {
      const d = needDec(s, id);
      if (parentBranch){
        needBr(s, parentBranch);
        if (Spec.decisionTree(s, id).branches.includes(parentBranch)) fail(tx("logicops.cannotMoveIntoIts", { v1: d.label || id }));
      }
      d.parent = parentBranch || null;
      return { warnings: risksOf(s) };
    });
  }

  // ---------- case ของ switch ----------
  const needSwitch = (s, did) => { const d = needDec(s, did); if (d.kind !== "switch") fail(tx("logicops.isNotASwitch", { v1: d.label || did })); return d; };
  function addCase(spec, did, o){
    return txn(spec, s => {
      needSwitch(s, did); o = o || {};
      const v = caseNum(o.value), bs = brsOf(s, did);
      if (bs.some(b => !isElse(b) && sameCase(+b.case, v))) fail(tx("logicops.caseValueIsRepeated", { v }));
      const lg = LG(s), id = nextId(lg.branches, "B"), nb = { id, decision: did, case: v, label: o.label || `= ${v}` };
      const el = bs.find(isElse);
      if (el) lg.branches.splice(lg.branches.indexOf(el), 0, nb); else lg.branches.push(nb);
      return { branch: id };
    });
  }
  function editCase(spec, bid, o){
    return txn(spec, s => {
      const b = needBr(s, bid); needSwitch(s, b.decision); o = o || {};
      if ("value" in o){
        if (isElse(b)) fail(tx("logicops.theElseBranchHas"));
        const v = caseNum(o.value);
        if (brsOf(s, b.decision).some(x => x !== b && !isElse(x) && sameCase(+x.case, v))) fail(tx("logicops.caseValueIsRepeated", { v }));
        b.case = v;
      }
      if ("label" in o){ const l = String(o.label ?? "").trim(); if (!l) fail(tx("logicops.aBranchNameCannot")); b.label = l; }
      return { branch: bid };
    });
  }
  // ลบ case: object ในกิ่ง (+ decision ที่ซ้อนในกิ่งนี้) ตาม how · else ลบไม่ได้
  function removeCase(spec, bid, o){
    return txn(spec, s => {
      const b = needBr(s, bid), d = needSwitch(s, b.decision), how = needHow(o && o.how);
      if (isElse(b)) fail(tx("logicops.theElseBranchCannot"));
      const lg = LG(s), touched = [], an0 = annIds(s);
      for (const x of [...lg.decisions]) if (x.parent === bid && byId(lg.decisions, x.id)) touched.push(...removeDecisionIn(s, x.id, how));
      for (const ob of objsIn(s, new Set([bid]))){
        if (how === "remove"){
          const kind = s.points.includes(ob) ? "point" : s.links.includes(ob) ? "link" : "shape";
          if ((s[kind + "s"] || []).includes(ob)) touched.push(...Spec.removeCascade(s, kind, ob.id));
        } else { if (how === "parent" && d.parent) ob.branch = d.parent; else delete ob.branch; touched.push(ob.id); }
      }
      lg.branches = lg.branches.filter(x => x.id !== bid);
      return { touched, ...annLostWarn(s, an0) };
    });
  }
  // เรียง case: index = ลำดับใหม่ในบรรดา case ที่มีค่า (else อยู่ท้ายเสมอ)
  function moveCase(spec, bid, index){
    return txn(spec, s => {
      const b = needBr(s, bid); needSwitch(s, b.decision);
      if (isElse(b)) fail(tx("logicops.theElseBranchIs"));
      const lg = LG(s), cs = brsOf(s, b.decision).filter(x => !isElse(x)), el = brsOf(s, b.decision).filter(isElse);
      const i = Math.max(0, Math.min(cs.length - 1, Math.round(+index)));
      if (!isFinite(i)) fail(tx("logicops.indexMustBeA"));
      const order = cs.filter(x => x !== b); order.splice(i, 0, b);
      const rest = lg.branches.filter(x => x.decision !== b.decision), at = lg.branches.findIndex(x => x.decision === b.decision);
      rest.splice(at, 0, ...order, ...el);
      lg.branches = rest;
      return { branch: bid, index: i };
    });
  }
  function renameBranch(spec, bid, label){
    return txn(spec, s => {
      const b = needBr(s, bid), l = String(label ?? "").trim();
      if (!l) fail(tx("logicops.aBranchNameCannot"));
      b.label = l;
      return { branch: bid };
    });
  }

  // ---------- object เข้ากิ่ง ----------
  // ids = id ของ point / link / shape · กลุ่มหมุน (R#) / Array (A#) = สมาชิกทั้งกลุ่ม · branchId null = เกิดเสมอ
  function setBranch(spec, ids, branchId){
    return txn(spec, s => {
      if (branchId) needBr(s, branchId);
      const list = Array.isArray(ids) ? ids : [ids], moved = [];
      const put = o => { if (branchId) o.branch = branchId; else delete o.branch; if (!moved.includes(o.id)) moved.push(o.id); };
      for (const id of list){
        const o = byId(s.points, id) || byId(s.links, id) || byId(s.shapes, id);
        if (o){ put(o); continue; }
        const g = byId(s.rotations, id);
        if (g){ for (const p of g.points) { const q = byId(s.points, p); if (q) put(q); } continue; }
        const a = byId(s.arrays, id);
        if (a){
          for (const set of [a.source, ...a.members]) for (const [k, list2] of [["points", s.points], ["links", s.links], ["shapes", s.shapes]])
            for (const x of set[k] || []){ const q = byId(list2, x); if (q) put(q); }
          continue;
        }
        fail(tx("logicops.noObject", { id }));
      }
      return { moved, warnings: risksOf(s, moved) };
    });
  }

  // ---------- Variables (รอบ 5 M3) ----------
  // spec.logic.variables = [{ id: "V1", name, kind: "double", unit?, expr, rules: [{ when, value, warn?, error? }], note? }]
  //   kind "bool" = เงื่อนไขที่ตั้งชื่อ (เก็บใน logic.conditions เดิม — คำตอบ M0 ข้อ 3) · เผื่อ Loop: kind อื่น / scope เพิ่มได้ภายหลัง
  //   rules = if / elif ตามลำดับ ตัวแรกที่จริงชนะ · warn ใช้ {ชื่อ} แทนค่า · error = CorridorError ของข้อความเตือน (ค่าเริ่ม: มี < = ValueTooSmall, มี > = ValueTooLarge, อื่นๆ = Failure)
  const VAR_ERRORS = ["ValueTooSmall", "ValueTooLarge", "Failure", "ValueShouldNotBeLessThanOrEqualToZero", "ValueShouldNotBeLessThanZero", "ValueShouldNotBeZero", "ValueInABadPosition"];
  const guessError = when => /</.test(when || "") ? "ValueTooSmall" : />/.test(when || "") ? "ValueTooLarge" : "Failure";
  const VARS = s => { const lg = LG(s); lg.variables = lg.variables || []; return lg.variables; };
  const needVar = (s, name) => VARS(s).find(v => v.name === name) || fail(tx("logicops.noVariable", { name }));
  // ตรวจ + จัดรูป variable (v = ของเดิมใน spec · ch = ค่าที่แก้) — ชื่อ placeholder ใน warn ต้องเป็น parameter / variable
  function fixVar(s, v, ch, opts){
    if ("unit" in ch){ if (ch.unit && ch.unit !== "number" && !Spec.UNITS[ch.unit]) fail(tx("logicops.noValueType", { unit: ch.unit })); if (ch.unit && ch.unit !== "number") v.unit = ch.unit; else delete v.unit; }
    if ("kind" in ch && ch.kind && ch.kind !== "double") fail(tx("logicops.variableTypeIsNot", { kind: ch.kind }));
    if ("note" in ch){ if (ch.note) v.note = String(ch.note); else delete v.note; }
    if ("expr" in ch) v.expr = checkExpr(s, ch.expr, "num", opts, tx("logicops.normalValue", { name: v.name }));
    if ("rules" in ch){
      const names = new Set(Spec.names(s, (opts || {}).codeParams));
      v.rules = (ch.rules || []).map((r, i) => {
        const when = checkExpr(s, r.when, "bool", opts, tx("logicops.ifRule", { name: v.name, v2: i + 1 })), value = checkExpr(s, r.value, "num", opts, tx("logicops.valueRule", { name: v.name, v2: i + 1 }));
        const o = { when, value };
        if (r.warn){
          const w = String(r.warn).trim();
          for (const m of w.matchAll(/\{([^}]*)\}/g)) if (!names.has(m[1])) fail(tx("logicops.warningTextRuleIs", { name: v.name, v2: i + 1, v3: m[1] }));
          if (/["\\]/.test(w)) fail(tx("logicops.warningTextRuleOr", { name: v.name, v2: i + 1 }));
          const e = r.error || guessError(when);
          if (!VAR_ERRORS.includes(e)) fail(tx("logicops.corridorerrorIsNotIn", { name: v.name, e, v3: VAR_ERRORS.join(", ") }));
          o.warn = w; o.error = e;
        }
        return o;
      });
    }
    noCycle(s);
    return v;
  }
  // o = { name, kind ("double"), unit?, expr, rules?, note?, index? }
  function addVariable(spec, o, opts){
    return txn(spec, s => {
      o = o || {};
      if (o.kind === "bool"){
        if (o.rules && o.rules.length) fail(tx("logicops.aBoolVariableDoes"));
        const r = addCondition(s, { name: o.name, expr: o.expr, note: o.note, decision: false }, opts);
        if (!r.ok) fail(r.error);
        return { variable: r.cond, name: r.name, kind: "bool" };
      }
      const name = String(o.name ?? "").trim();
      const bad = nameError(s, name, opts); if (bad) fail(bad);
      const list = VARS(s), v = { id: nextId(list, "V"), name, kind: "double" };
      list.push(v);                                   // ใส่ก่อนตรวจ: นิพจน์ใน rules อ้างชื่อตัวเองไม่ได้ (วนกัน)
      fixVar(s, v, { expr: o.expr, rules: o.rules || [], ...(o.unit ? { unit: o.unit } : {}), ...(o.note ? { note: o.note } : {}), kind: o.kind }, opts);
      if (o.index != null){ list.splice(list.indexOf(v), 1); list.splice(Math.max(0, Math.min(list.length, Math.round(+o.index))), 0, v); }
      return { variable: v.id, name };
    });
  }
  function editVariable(spec, name, ch, opts){
    return txn(spec, s => { const v = needVar(s, name); fixVar(s, v, ch || {}, opts); return { variable: v.id }; });
  }
  function renameVariable(spec, oldName, name, opts){
    return txn(spec, s => {
      needVar(s, oldName); name = String(name ?? "").trim();
      if (name === oldName) return {};
      const bad = nameError(s, name, opts, oldName); if (bad) fail(bad);
      const re = new RegExp(`\\b${oldName}\\b`, "g");
      for (const sl of Spec.exprSlots(s)) if (typeof sl.obj[sl.key] === "string") sl.obj[sl.key] = sl.obj[sl.key].replace(re, name);
      Spec.renameInNotes(s, oldName, name);                // {expression} in note text (round 10 M3)
      needVar(s, oldName).name = name;
      return { name };
    });
  }
  // ใช้อยู่ = ไม่ยอม (บอกรายการ — คำตอบ M0 ข้อ 8)
  function variableUses(spec, name){
    const re = new RegExp(`\\b${name}\\b`), out = [];
    for (const sl of Spec.exprSlots(spec)) if (sl.id !== name && typeof sl.obj[sl.key] === "string" && re.test(sl.obj[sl.key]) && !out.includes(sl.id)) out.push(sl.id);
    return out;
  }
  function removeVariable(spec, name){
    return txn(spec, s => {
      needVar(s, name);
      const users = variableUses(s, name);
      if (users.length) fail(tx("logicops.cannotBeDeletedIt", { name, v2: users.join(", ") }));
      LG(s).variables = VARS(s).filter(v => v.name !== name);
      return {};
    });
  }
  function moveVariable(spec, name, index){
    return txn(spec, s => {
      const list = VARS(s), v = needVar(s, name), i = Math.round(+index);
      if (!isFinite(i)) fail(tx("logicops.indexMustBeA"));
      list.splice(list.indexOf(v), 1); list.splice(Math.max(0, Math.min(list.length, i)), 0, v);
      return { index: list.indexOf(v) };
    });
  }

  // ---------- ห่อฟังก์ชันสร้าง / แก้ของรอบ 4c ให้คืน { ok, error } รูปแบบเดียวกัน ----------
  const wrap = fn => (spec, ...args) => txn(spec, s => {
    const r = fn(s, ...args);
    if (r && typeof r === "object" && !Array.isArray(r) && r.error) fail(r.error);
    return r && typeof r === "object" && !Array.isArray(r) ? r : { result: r };
  });
  const addCutFill = wrap((s, o) => Spec.addCutFill(s, o));
  const addIntersect = wrap((s, l1, l2, o) => Spec.addIntersect(s, l1, l2, o));
  const addOffset = wrap((s, id, dist, side, o) => Spec.addOffset(s, id, dist, side, o));
  // ---------- Offset Edges sets (round 17) ----------
  // o / patch expressions are checked like other number fields · opts.ctx = evaluation context for the Miter fallbacks (default Layout, default values)
  const needSet = (s, id) => (s.offsetSets || []).find(g => g.id === id) || fail(`No Offset Set ${id}.`);
  const osetExprs = (s, o, opts) => {
    for (const k of ["distance", "extStart", "extEnd"]) if (o[k] != null && String(o[k]).trim() !== "") o[k] = checkExpr(s, o[k], "num", opts, k);
    for (const k of ["linkCode", "pointCode"]) if (o[k] != null && /[\s"\\]/.test(String(o[k]).trim())) fail(`${k} "${o[k]}" cannot contain spaces or quotes.`);
  };
  function addOffsetSet(spec, links, o, opts){
    return txn(spec, s => {
      o = { ...(o || {}) };
      osetExprs(s, o, opts);
      const r = Spec.addOffsetSet(s, asList(links), o, opts && opts.ctx);
      if (r.error) fail(r.error);
      const g = needSet(s, r.set);
      return { result: r.set, points: Object.values(g.made).filter(id => byId(s.points, id)), links: Object.keys(g.made).filter(k => k.endsWith(".l")).map(k => g.made[k]), skipped: r.skipped, warnings: r.warnings };
    });
  }
  function updateOffsetSet(spec, id, patch, opts){
    return txn(spec, s => {
      needSet(s, id);
      patch = JSON.parse(JSON.stringify(patch || {}));
      osetExprs(s, patch, opts);
      for (const e of patch.edges || []) osetExprs(s, e, opts);
      const r = Spec.updateOffsetSet(s, id, patch, opts && opts.ctx);
      if (r.error) fail(r.error);
      return { result: id, removed: r.removed, warnings: r.warnings.concat(r.removed.length ? [`Removed with the change: ${r.removed.join(", ")}`] : []) };
    });
  }
  // round 17b: one corner of a set joined (miter) / free (its two line ends take Start ± / End ±)
  function setOffsetCorner(spec, id, corner, how, opts){
    return txn(spec, s => {
      needSet(s, id);
      const r = Spec.setOffsetCorner(s, id, String(corner || ""), how, opts && opts.ctx);
      if (r.error) fail(r.error);
      return { result: id, removed: r.removed, warnings: r.warnings.concat(r.removed.length ? [`Removed with the change: ${r.removed.join(", ")}`] : []) };
    });
  }
  const detachOffsetSet = (spec, id) => txn(spec, s => { needSet(s, id); Spec.detachOffsetSet(s, id); return { result: id }; });
  function removeOffsetSet(spec, id){
    return txn(spec, s => { needSet(s, id); const an0 = annIds(s); const r = Spec.removeOffsetSet(s, id); return { result: id, removed: r.removed, ...annLostWarn(s, an0) }; });
  }
  const addExtendToGround = wrap((s, id, end, o) => Spec.addExtendToGround(s, id, end, o));
  const addFollowClipped = wrap((s, from, to, o) => Spec.addFollowClipped(s, from, to, o));
  const addArray = wrap((s, sel, o) => Spec.addArray(s, sel, o));
  // จุด "ชุดสุดท้าย" (lastOf · รอบ 5b) ของจุด pointId ในชุดต้นฉบับของ Array — คืน { result: id ใหม่ }
  const addLastOf = wrap((s, arrayId, pointId, o) => Spec.addLastOf(s, arrayId, pointId, o));
  const needArr = (s, id) => byId(s.arrays, id) || fail(tx("logicops.noArray", { id }));
  // สร้างสมาชิกใหม่ (n / nMax / Loop เปิด-ปิด) — มีของนอก Array อ้างสมาชิกอยู่ = ไม่ยอม (บอกรายการ)
  const rebuild = (s, g, o) => { const r = Spec.rebuildArray(s, g, o); if (r.error) fail(r.error); if (r.block && r.block.length) fail(tx("logicops.theNumberOfSets", { id: g.id, v2: r.block.join(", ") })); return r; };
  // annotations on Array members that a rebuild removed (fewer sets): { warnings } like removeObjects (round 10 M3)
  const lostWarn = lost => lost && lost.length ? { warnings: [`Annotations removed with them: ${lost.join(", ")}`] } : {};
  // o = { dx?, dy?, n?, nMax?, nRound? } — Loop: n = นิพจน์ / nRound แก้ได้เลย · nMax = สร้างสมาชิกใหม่ · Array N คงที่: n = ตัวเลข (สร้างใหม่)
  function updateArray(spec, id, o, opts){
    return txn(spec, s => {
      const g = needArr(s, id); o = o || {};
      let lost = null;
      if ("dx" in o || "dy" in o){
        for (const k of ["dx", "dy"]) if (k in o) checkExpr(s, String(o[k]).trim() || "0", "num", opts, `${id} ${k}`);
        Spec.updateArray(s, g, o);
      }
      if (g.loop){
        if ("n" in o) g.loop.n = checkExpr(s, o.n, "num", opts, `${id} N`);
        if ("nRound" in o){ if (o.nRound && !Spec.LOOP_ROUND.includes(o.nRound)) fail(tx("logicops.roundNMustBe")); if (o.nRound) g.loop.nRound = o.nRound; else delete g.loop.nRound; }
        if ("nMax" in o && Math.round(+o.nMax) !== g.loop.nMax) lost = rebuild(s, g, { loop: { ...g.loop, nMax: o.nMax } }).lostDisplay;
      } else {
        if ("nMax" in o || "nRound" in o) fail(tx("logicops.isNotALoop", { id }));
        if ("n" in o && Math.round(+o.n) !== g.n) lost = rebuild(s, g, { n: o.n }).lostDisplay;
      }
      return { array: id, ...lostWarn(lost) };
    });
  }
  const rebuildArray = wrap((s, id, o) => { const g = needArr(s, id), r = Spec.rebuildArray(s, g, o); return r.error ? r : { ...r, ...lostWarn(r.lostDisplay) }; });
  // เปิด Loop (loop = { n, nMax?, nRound? }) / ปิด (null = Array N คงที่ เท่าจำนวนชุดที่สร้างไว้)
  function setArrayLoop(spec, id, loop, opts){
    return txn(spec, s => {
      const g = needArr(s, id);
      let lost = null;
      if (loop){ checkExpr(s, loop.n, "num", opts, `${id} N`); lost = rebuild(s, g, { loop }).lostDisplay; }
      else if (g.loop) lost = rebuild(s, g, { loop: null, n: g.n }).lostDisplay;
      return { array: id, loop: g.loop || null, ...lostWarn(lost) };
    });
  }
  // เลิกเป็น Array: object ทุกชิ้นอยู่ต่อ (Loop: ชุดที่เคยไม่เกิดจะเกิดทั้งหมด — แจ้งใน warnings)
  function removeArray(spec, id){
    return txn(spec, s => {
      const g = needArr(s, id);
      s.arrays = s.arrays.filter(x => x !== g);
      return { warnings: g.loop ? [tx("logicops.wasALoopNow", { id, n: g.n })] : [] };
    });
  }
  const setParamBounds = wrap((s, name, b) => { Spec.setParamBounds(s, name, b); return { param: name }; });
  const setParamUnit = wrap((s, name, unit) => { Spec.setParamUnit(s, name, unit); return { param: name }; });

  // ---------- describe: สรุปโครงให้ MCP / AI อ่าน ----------
  // evalResult = ผลของ Spec.evaluate (ไม่ส่ง = โครงอย่างเดียว)
  function describe(spec, evalResult){
    const lg = spec.logic || {}, L = evalResult && evalResult.logic;
    // round 18b: the evaluated result for the value of angle / radius / level annotations (Display is not loaded in every test context)
    const R = evalResult && evalResult.pts && typeof Display !== "undefined" ? evalResult : null;
    const objs = b => [...spec.points, ...spec.links, ...spec.shapes].filter(o => o.branch === b).map(o => o.id);
    const decs = (lg.decisions || []).map(d => ({
      id: d.id, kind: d.kind || "if", test: d.test, label: d.label, parent: d.parent || null,
      ...(L ? { value: L.decisions[d.id] ?? null } : {}),
      branches: (lg.branches || []).filter(b => b.decision === d.id).map(b => ({ id: b.id, case: b.case, label: b.label, objects: objs(b.id), ...(L ? { active: !!L.branches[b.id] } : {}) }))
    }));
    const always = o => !o.branch;
    return {
      className: spec.className,
      params: spec.params.map(p => ({ name: p.name, kind: p.kind, default: p.default, unit: Spec.unitOf(p), ...(p.min != null ? { min: p.min } : {}), ...(p.max != null ? { max: p.max } : {}), ...(p.positive ? { positive: true } : {}) })),
      variables: (lg.variables || []).map(v => ({ name: v.name, kind: v.kind || "double", unit: v.unit || "number", expr: v.expr, ...(v.rules && v.rules.length ? { rules: v.rules } : {}), ...(v.note ? { note: v.note } : {}), ...(L && L.vars ? { value: L.vars[v.name] ?? null } : {}) })),
      conditions: (lg.conditions || []).map(c => ({ name: c.name, expr: c.expr, ...(c.note ? { note: c.note } : {}), ...(L && L.conds ? { value: L.conds[c.name] ?? null } : {}) })),
      decisions: decs,
      ...(spec.offsetSets && spec.offsetSets.length ? { offsetSets: spec.offsetSets.map(osetDesc) } : {}),
      arrays: (spec.arrays || []).map(g => ({ id: g.id, sets: g.n, dx: g.dx, dy: g.dy, source: [...g.source.points, ...g.source.links, ...g.source.shapes],
        ...(g.loop ? { loop: { n: g.loop.n, nMax: g.loop.nMax, nRound: g.loop.nRound || "floor" }, ...(L && L.loops ? { value: L.loops[g.id] } : {}) } : {}) })),
      always: { points: spec.points.filter(always).map(o => o.id), links: spec.links.filter(always).map(o => o.id), shapes: spec.shapes.filter(always).map(o => o.id) },
      // web-only annotations (round 10): ids and what they are bound to; edit with addDim / addSlopeLabel / addNote / updateAnnotation / removeAnnotation
      ...(spec.display && Object.values(ANN).some(k => spec.display[k]) ? { annotations: [
        ...(spec.display.dims || []).map(d => ({ id: d.id, dim: d.kind, a: d.a, b: d.b, label: d.label, ...annOpt(d, ["decimals", ...DIM_OPT]) })),
        ...(spec.display.slopes || []).map(g => ({ id: g.id, slope: g.link, format: g.format, ...annOpt(g, SLOPE_OPT) })),
        // round 18: at = the anchor point id, or { x, y } for a floating text; leader = a point id, a free tip { x, y } or null
        ...(spec.display.notes || []).map(n => ({ id: n.id, note: n.text, at: n.at && (typeof n.at.point === "string" ? n.at.point : n.at), leader: n.leader ?? null, ...annOpt(n, NOTE_OPT) })),
        // round 18b: angle [a, vertex, b], radius label on an arc link, level of a point (+ the value shown now when evaluated)
        ...(spec.display.angles || []).map(g => ({ id: g.id, angle: [g.a, g.v, g.b], ...annOpt(g, ANGLE_OPT), ...(R ? { value: Display.angleText(R, g) } : {}) })),
        ...(spec.display.radii || []).map(g => ({ id: g.id, radius: g.link, ...annOpt(g, RADIUS_OPT), ...(R ? { value: Display.radiusText(R, g, null) } : {}) })),
        ...(spec.display.levels || []).map(g => ({ id: g.id, level: g.point, dx: g.dx, dy: g.dy, ...annOpt(g, LEVEL_OPT), ...(R ? { value: Display.levelText(R, g, null) } : {}) })) ] } : {}),
      risks: Spec.branchRisks(spec)
    };
  }

  // Offset Edges set for describe / toText (round 17)
  const osetDesc = g => ({ id: g.id, distance: g.distance, side: g.side, join: g.join, ...(g.linkCode ? { linkCode: g.linkCode } : {}), ...(g.pointCode ? { pointCode: g.pointCode } : {}), ...(g.aux ? { aux: true } : {}), ...(g.free && g.free.length ? { free: g.free.slice() } : {}),
    chains: g.chains.map(c => ({ closed: !!c.closed, edges: c.edges.map(e => ({ link: e.link, ...(e.rev ? { rev: true } : {}), ...(e.distance ? { distance: e.distance } : {}), ...(e.extStart ? { extStart: e.extStart } : {}), ...(e.extEnd ? { extEnd: e.extEnd } : {}) })) })),
    lines: Object.keys(g.made).filter(k => k.endsWith(".l")).map(k => g.made[k]), points: Object.keys(g.made).filter(k => !k.endsWith(".l")).map(k => g.made[k]) });
  const osetText = g => `${g.id}: Offset Edges ${g.chains.map(c => c.edges.map(e => e.link + (e.distance ? `(d=${e.distance})` : "") + (e.extStart ? `(start ${e.extStart})` : "") + (e.extEnd ? `(end ${e.extEnd})` : "")).join("-") + (c.closed ? " closed" : "")).join(" + ")}`
    + ` · distance ${g.distance} · ${g.side === -1 ? "right" : "left"} · ${g.join}${g.linkCode ? " · link code " + g.linkCode : ""}${g.aux ? " · aux" : ""}${g.free && g.free.length ? " · free corners " + g.free.join(", ") : ""} → ${Object.keys(g.made).filter(k => k.endsWith(".l")).map(k => g.made[k]).join(", ")}`;

  // ---------- มุมมองข้อความ (รอบ 5 M4) ----------
  // toText: pseudo-code ภาษาไทยของ variables / เงื่อนไข / object เกิดเสมอ / decision → กิ่ง (ซ้อน = elif) · evalResult (ผลของ Spec.evaluate) = ต่อท้าย "← ตอนนี้: …"
  const COL = 44;
  const pad = (s, note) => note ? (s.length < COL ? s + " ".repeat(COL - s.length) : s + "  ") + note : s;
  // สมาชิกชุดที่ 2.. ของ Array = ย่อเป็น "สมาชิก A1 (ชุด 2–5)" (รอบ 5b)
  const memberIds = spec => { const m = new Map(); for (const g of spec.arrays || []) for (const mem of g.members) for (const id of [...mem.points, ...mem.links, ...mem.shapes]) m.set(id, g.id); return m; };
  const objList = (spec, b) => {
    const mem = memberIds(spec), arr = new Set();
    const pick = (list, aux) => list.filter(x => (x.branch || null) === b).filter(x => !(mem.has(x.id) && arr.add(mem.get(x.id)))).map(x => x.id + (aux && Spec.isAux(x) ? " (aux)" : ""));
    const o = [...pick(spec.points, true), ...pick(spec.links, true), ...pick(spec.shapes, false)];
    for (const id of arr){ const g = byId(spec.arrays, id); o.push(tx("logicops.membersOfSets2", { id, n: g.n })); }
    return o.length ? o.join(", ") : tx("logicops.empty2");
  };
  const ROUND_TH = { floor: tx("logicops.roundDown"), ceil: tx("logicops.roundUp"), round: tx("logicops.roundToNearest") };
  // Array / Loop เป็นบรรทัดเดียว (toText / diffText)
  function arrText(g){
    const src = [...g.source.points, ...g.source.links, ...g.source.shapes].join(", ");
    const n = g.loop ? tx("logicops.nMax", { n: g.loop.n, nMax: g.loop.nMax, v3: ROUND_TH[g.loop.nRound || "floor"], v4: g.loop.nRound ? "" : tx("logicops.default") }) : tx("logicops.setsFixed", { n: g.n });
    const j = g.join ? tx("logicops.joinsSetsBy", { v1: g.join.mode === "share" ? tx("logicops.sharedPoint") : "link", from: g.join.from, to: g.join.to }) : "";
    return tx("logicops.repeatDxDy", { id: g.id, src, n, dx: g.dx, dy: g.dy, j });
  }
  const fmtVal = (v, unit) => v === undefined ? tx("logicops.parentBranchNotMade") : v === null ? tx("logicops.unknown") : typeof v === "boolean" ? (v ? tx("logicops.true") : tx("logicops.false")) : Spec.fmtUnit(unit || "number", Expr.num(v));
  function varText(v){
    const rs = v.rules || [];
    if (!rs.length) return `${v.name} = ${v.expr}`;
    return `${v.name} = ` + rs.map((r, i) => `${i ? tx("logicops.elseIf") : tx("logicops.if")} ${r.when} → ${r.value}${r.warn ? tx("logicops.warning") : ""}`).join(" · ") + tx("logicops.else", { expr: v.expr });
  }
  function toText(spec, evalResult){
    const lg = spec.logic || {}, L = evalResult && evalResult.logic, out = [];
    const decs = lg.decisions || [], brs = lg.branches || [];
    const now = v => L ? tx("logicops.now", { v }) : "";
    out.push("Variables:" + ((lg.variables || []).length ? "" : tx("logicops.none")));
    for (const v of lg.variables || []) out.push(pad("  " + varText(v), L && L.vars ? now(fmtVal(L.vars[v.name], v.unit)) : ""));
    out.push("Conditions:" + ((lg.conditions || []).length ? "" : tx("logicops.none")));
    for (const c of lg.conditions || []) out.push(pad(`  ${c.name} = ${c.expr}`, L ? now(fmtVal(L.conds[c.name])) : ""));
    if ((spec.arrays || []).length){
      out.push("Arrays:");
      for (const g of spec.arrays) out.push(pad("  " + arrText(g), g.loop && L && L.loops && L.loops[g.id] != null ? now(tx("logicops.sets", { v1: L.loops[g.id] })) : ""));
    }
    if ((spec.offsetSets || []).length){ out.push("Offset Sets:"); for (const g of spec.offsetSets) out.push("  " + osetText(g)); }
    out.push(tx("logicops.alwaysMade", { v1: objList(spec, null) }));
    const walk = (parent, ind) => {
      const sp = " ".repeat(ind);
      for (const d of decs.filter(x => (x.parent || null) === parent)){
        const mine = brs.filter(b => b.decision === d.id), tag = `[${d.id}${d.label && d.label !== d.test ? " " + d.label : ""}]`;
        const on = b => L && L.branches[b.id] ? tx("logicops.madeNow") : "";
        if (d.kind === "switch"){
          out.push(pad(`${sp}switch ${d.test}:`, tag + (L ? "   " + now(fmtVal(L.decisions[d.id])) : "")));
          for (const b of mine){
            out.push(pad(`${sp}    ${b.case === "else" ? tx("logic.else") : "= " + b.case}  ${b.label || ""} (${b.id}): ${objList(spec, b.id)}`, on(b)));
            walk(b.id, ind + 8);
          }
          continue;
        }
        const yes = mine.find(b => b.case === true || b.case === "true"), no = mine.find(b => !(b.case === true || b.case === "true"));
        out.push(pad(tx("logicops.if2", { sp, test: d.test }), tag));
        if (yes){ out.push(pad(`${sp}    ${yes.label || tx("logic.yes")} (${yes.id}): ${objList(spec, yes.id)}`, on(yes))); walk(yes.id, ind + 4); }
        if (no){ out.push(tx("logicops.else2", { sp })); out.push(pad(`${sp}    ${no.label || tx("logic.no")} (${no.id}): ${objList(spec, no.id)}`, on(no))); walk(no.id, ind + 4); }
      }
    };
    walk(null, 0);
    return out.join("\n");
  }

  // diffText: สิ่งที่เปลี่ยนระหว่าง spec สองชุด เป็นบรรทัดภาษาไทย (+ เพิ่ม · - ลบ · ~ แก้) — ไว้ให้ผู้ใช้ดูก่อนยืนยันสิ่งที่ AI แก้ (prompt-6)
  function diffText(before, after){
    const A = before || {}, B = after || {}, la = A.logic || {}, lb = B.logic || {}, out = [];
    const by = (list, k) => { const m = new Map(); for (const x of list || []) m.set(x[k], x); return m; };
    const brName = (lg, id) => { const b = (lg.branches || []).find(x => x.id === id); return b ? `${b.label || b.id} (${b.id})` : tx("logicops.alwaysMade2"); };
    // parameter
    const pa = by(A.params, "name"), pb = by(B.params, "name");
    for (const [n, p] of pb) if (!pa.has(n)) out.push(`+ parameter ${n} = ${Spec.fmtParam(p, p.default)}`);
    for (const [n] of pa) if (!pb.has(n)) out.push(`- parameter ${n}`);
    for (const [n, p] of pb){ const q = pa.get(n); if (!q) continue;
      const ch = ["default", "min", "max", "positive", "unit", "kind"].filter(k => JSON.stringify(q[k] ?? null) !== JSON.stringify(p[k] ?? null)).map(k => `${k} ${JSON.stringify(q[k] ?? null)} → ${JSON.stringify(p[k] ?? null)}`);
      if (ch.length) out.push(`~ parameter ${n}: ${ch.join(" · ")}`); }
    // variable (จับคู่ด้วย id — เปลี่ยนชื่อ = ~)
    const va = by(la.variables, "id"), vb = by(lb.variables, "id");
    for (const [id, v] of vb) if (!va.has(id)) out.push(`+ variable ${varText(v)}`);
    for (const [id, v] of va) if (!vb.has(id)) out.push(`- variable ${v.name}`);
    for (const [id, v] of vb){ const o = va.get(id); if (!o) continue;
      if (o.name !== v.name) out.push(tx("logicops.variableRenamedTo", { name: o.name, v2: v.name }));
      if (varText({ ...o, name: v.name }) !== varText(v)) out.push(`~ variable ${v.name}: ${varText({ ...o, name: v.name }).slice(v.name.length + 3)} → ${varText(v).slice(v.name.length + 3)}`); }
    // เงื่อนไข
    const ca = by(la.conditions, "id"), cb = by(lb.conditions, "id");
    for (const [id, c] of cb) if (!ca.has(id)) out.push(tx("logicops.condition2", { name: c.name, expr: c.expr }));
    for (const [id, c] of ca) if (!cb.has(id)) out.push(tx("logicops.condition3", { name: c.name }));
    for (const [id, c] of cb){ const o = ca.get(id); if (!o) continue;
      if (o.name !== c.name) out.push(tx("logicops.conditionRenamedTo", { name: o.name, v2: c.name }));
      if (o.expr !== c.expr) out.push(tx("logicops.condition4", { name: c.name, expr: o.expr, v3: c.expr })); }
    // decision + กิ่ง
    const da = by(la.decisions, "id"), db = by(lb.decisions, "id"), ba = by(la.branches, "id"), bb = by(lb.branches, "id");
    const caseText = (d, b) => d && d.kind === "switch" ? (b.case === "else" ? tx("logic.else") : `= ${b.case}`) : (b.case === true || b.case === "true" ? tx("logic.yes") : tx("logic.no"));
    for (const [id, d] of db) if (!da.has(id)){
      const kids = (lb.branches || []).filter(b => b.decision === id).map(b => `${b.label || b.id} (${b.id})`).join(" / ");
      out.push(tx("logicops.decisionBranches", { id, v2: d.label || d.test, v3: d.kind === "switch" ? "switch" : "if", test: d.test, v5: d.parent ? tx("logicops.inBranch") + brName(lb, d.parent) : "", kids }));
    }
    for (const [id, d] of da) if (!db.has(id)) out.push(tx("logicops.decisionAndItsBranches", { id, v2: d.label || d.test }));
    for (const [id, d] of db){ const o = da.get(id); if (!o) continue;
      if ((o.kind || "if") !== (d.kind || "if")) out.push(`~ decision ${id}: ${o.kind || "if"} → ${d.kind || "if"}`);
      if (o.test !== d.test) out.push(`~ decision ${id}: ${o.test} → ${d.test}`);
      if ((o.label || "") !== (d.label || "")) out.push(tx("logicops.decisionLabel", { id, v2: o.label || "-", v3: d.label || "-" }));
      if ((o.parent || null) !== (d.parent || null)) out.push(tx("logicops.decisionMoved", { id, v2: o.parent ? tx("logicops.inBranch2") + brName(la, o.parent) : tx("logicops.topLevel"), v3: d.parent ? tx("logicops.inBranch2") + brName(lb, d.parent) : tx("logicops.topLevel") })); }
    for (const [id, b] of bb) if (!ba.has(id) && da.has(b.decision)) out.push(tx("logicops.branchOf", { v1: b.label || id, id, v3: caseText(db.get(b.decision), b), decision: b.decision }));
    for (const [id, b] of ba) if (!bb.has(id) && db.has(b.decision)) out.push(tx("logicops.branchOf2", { v1: b.label || id, id, decision: b.decision }));
    for (const [id, b] of bb){ const o = ba.get(id); if (!o) continue;
      if ((o.label || "") !== (b.label || "")) out.push(tx("logicops.branchName", { id, v2: o.label || "-", v3: b.label || "-" }));
      if (JSON.stringify(o.case) !== JSON.stringify(b.case)) out.push(tx("logicops.branchCase", { id, v2: caseText(da.get(o.decision), o), v3: caseText(db.get(b.decision), b) })); }
    // Array / Loop (รอบ 5b): สร้าง / เลิก / แก้ N, สูงสุด, ปัดเศษ, dx, dy, วิธีต่อ, Loop เปิด-ปิด
    const ga = by(A.arrays, "id"), gb = by(B.arrays, "id");
    for (const [id, g] of gb) if (!ga.has(id)) out.push(`+ ${arrText(g)}`);
    for (const [id] of ga) if (!gb.has(id)) out.push(tx("logicops.arrayTheObjectsStay", { id }));
    for (const [id, g] of gb){ const o = ga.get(id); if (!o) continue;
      if (!o.loop !== !g.loop) out.push(`~ ${id}: ${g.loop ? tx("logicops.becomesALoopN", { n: g.loop.n, nMax: g.loop.nMax }) : tx("logicops.noLongerALoop", { n: g.n })}`);
      else if (g.loop){
        for (const [k, name] of [["n", "N"], ["nMax", tx("logicops.max")]]) if (o.loop[k] !== g.loop[k]) out.push(`~ ${id} ${name}: ${o.loop[k]} → ${g.loop[k]}`);
        if ((o.loop.nRound || "") !== (g.loop.nRound || "")) out.push(tx("logicops.rounding", { id, v2: ROUND_TH[o.loop.nRound] || tx("logicops.defaultRoundDown"), v3: ROUND_TH[g.loop.nRound] || tx("logicops.defaultRoundDown") }));
      }
      else if (o.n !== g.n) out.push(tx("logicops.numberOfSets", { id, n: o.n, v3: g.n }));
      for (const k of ["dx", "dy"]) if (o[k] !== g[k]) out.push(`~ ${id} ${k}: ${o[k]} → ${g[k]}`);
      if (JSON.stringify(o.join || null) !== JSON.stringify(g.join || null)) out.push(tx("logicops.joiningSets", { id, v2: o.join ? o.join.mode + " " + o.join.from + " → " + o.join.to : tx("logicops.notJoined"), v3: g.join ? g.join.mode + " " + g.join.from + " → " + g.join.to : tx("logicops.notJoined") }));
    }
    // object: เพิ่ม / ลบ / ย้ายกิ่ง (รวมเป็นกลุ่มตามทางที่ย้าย) · สมาชิก Array ที่สร้างใหม่ = บรรทัดเดียว
    const all = s => [...(s.points || []), ...(s.links || []), ...(s.shapes || [])];
    const oa = by(all(A), "id"), ob = by(all(B), "id"), ma = memberIds(A), mb = memberIds(B), rebuilt = new Set();
    const isMem = k => (ma.has(k) || mb.has(k)) && rebuilt.add(mb.get(k) || ma.get(k));
    const added = [...ob.keys()].filter(k => !oa.has(k) && !isMem(k)), removed = [...oa.keys()].filter(k => !ob.has(k) && !isMem(k));
    for (const id of rebuilt) if (ga.has(id) && gb.has(id)) out.push(tx("logicops.membersMadeAgainSets", { id, v2: gb.get(id).n }));
    if (added.length) out.push(`+ object ${added.join(", ")}`);
    if (removed.length) out.push(`- object ${removed.join(", ")}`);
    // Edits to objects that stay: codes, then any other field of the definition (Array members are summarised above)
    for (const [id, o] of ob){
      const p = oa.get(id);
      if (!p || ma.has(id) || mb.has(id)) continue;
      const cA = (p.codes || []).join(", "), cB = (o.codes || []).join(", ");
      if (cA !== cB) out.push(`~ ${id} code: ${cA || tx("logicops.none2")} → ${cB || tx("logicops.none2")}`);
      const rest = x => { const { codes, branch, ...r } = x; return JSON.stringify(r); };
      if (rest(p) !== rest(o)) out.push(tx("logicops.definitionChanged", { id, v2: rest(p), v3: rest(o) }));
    }
    const moves = new Map();
    for (const [id, o] of ob){ const p = oa.get(id); if (!p || (p.branch || null) === (o.branch || null)) continue;
      const k = `${brName(la, p.branch || null)} → ${brName(lb, o.branch || null)}`; moves.set(k, (moves.get(k) || []).concat(id)); }
    for (const [k, ids] of moves) out.push(`~ ${ids.join(", ")}: ${k}`);
    return out.length ? out.join("\n") : tx("logicops.nothingChanged");
  }

  // ---------- Drawing from scratch (round 6) ----------
  // Same result shape as the rest of this file. Errors are in English: these functions are used by the AI through MCP.
  const ALL_OBJECTS = s => [...s.points.map(o => ["point", o]), ...s.links.map(o => ["link", o]), ...s.shapes.map(o => ["shape", o])];
  const needObj = (s, id) => ALL_OBJECTS(s).find(x => x[1].id === id) || fail(`No object ${id}. Use sa_describe to list ids.`);
  const needPoint = (s, id) => byId(s.points, id) || fail(`No point ${id}.`);
  const needLink = (s, id) => byId(s.links, id) || fail(`No link ${id}.`);
  const asList = v => Array.isArray(v) ? v : v == null ? [] : [v];
  const selection = (s, ids) => {
    const sel = { points: [], links: [], shapes: [] };
    for (const id of asList(ids)){ const [k] = needObj(s, id); sel[k + "s"].push(id); }
    return Ops.expand(s, sel);
  };
  // Positions for Ops (Right side, no ground = Layout)
  const layoutPos = s => Spec.evaluate(s, { values: {}, codeParams: [], codePoints: [], surface: null, extendEnds: true, layout: true });
  // Required fields per point type (optional fields are in POINT_DEFS for the catalog)
  const POINT_DEFS = {
    delta: { need: [], doc: "from? (point id, default origin), dx, dy (outward +, up +)" },
    polar: { need: [], doc: "from?, length, angle (degrees, counter-clockwise from +x, Side = Right frame)" },
    slopeLength: { need: ["from"], doc: "from, slope (rise / run expression, down = negative, e.g. -1/SideSlope), length, dir (1 outward, -1 inward), measure (along | dx | dy)" },
    slopeToSurface: { need: ["from"], doc: "from, slope, dir, target, maxDistance, layoutLength" },
    onSurface: { need: [], doc: "from?, dx, target" },
    between: { need: ["a", "b"], doc: "a, b, t (0 = a, 1 = b) · or mode: \"dl\" + dl = distance from a toward b (+ toward b, may pass it; - beyond a). editPoint { mode } converts plain numbers (dl = t × length)" },
    intersect: { need: ["a1", "a2", "b1", "b2"], doc: "a1, a2, b1, b2" },
    offset: { need: ["a", "b"], doc: "a, b, end (a | b), dist, side (1 | -1). Prefer addOffset, which creates the pair" },
    alongLine: { need: ["from", "toward"], doc: "from, toward, dist, clamp?: on line toward -> from at signed distance dist from 'from' (+ = beyond from, away from toward; - = back towards toward). clamp: true stops a shortening at toward" },
    extendToGround: { need: ["from", "along"], doc: "from, along, target, maxDistance. Prefer addExtendToGround" },
    firstOf: { need: [], doc: "points (list; first that occurs is used)" },
    external: { need: [], doc: "code (point code in the file's existing code)" }
  };
  function checkPointDef(s, def, self, opts){
    if (!def || !POINT_DEFS[def.type]) fail(`Unknown point type ${def && def.type}. Valid: ${Object.keys(POINT_DEFS).join(", ")}.`);
    for (const k of POINT_DEFS[def.type].need) if (!def[k]) fail(`Point type ${def.type} needs "${k}".`);
    if (def.type === "firstOf" && !asList(def.points).length) fail("firstOf needs at least one point in \"points\".");
    for (const k of Spec.EXPR_FIELDS[def.type] || []) if (def[k] != null) def[k] = checkExpr(s, def[k], "num", opts, k);
    for (const r of Spec.refs(def)){
      needPoint(s, r);
      if (self && (r === self || Spec.dependsOn(s, r, self))) fail(`${self} cannot reference ${r}: circular reference.`);
    }
  }
  const setBranchOf = (s, o, branch) => { if (branch != null){ needBr(s, branch); o.branch = branch; } };

  function newSubassembly(name, o){
    o = o || {};
    if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return { ok: false, error: `Class name "${name}" is not valid in C#. Use English letters, digits, _.` };
    const s = Spec.newSpec(name);
    if (o.namespace) s.namespace = o.namespace;
    if (o.sideParam && o.sideParam !== "Side"){ s.params[0].name = o.sideParam; s.params[0].displayName = o.sideParam; s.side.param = o.sideParam; }
    if (o.targets) s.targets = asList(o.targets).map(t => typeof t === "string" ? { name: t, type: "Surface", displayName: t } : { type: "Surface", displayName: t.name, ...t });
    return { ok: true, result: s };
  }
  // Round 7 (.atc): description and options (list in Civil 3D) of a parameter. Empty description / null options = remove.
  function setParamInfo(spec, name, o){
    return txn(spec, s => {
      o = o || {};
      const p = s.params.find(x => x.name === name);
      if (!p) fail(`No parameter ${name}.`);
      const warnings = [];
      if ("description" in o){
        const d = String(o.description ?? "").replace(/\s+/g, " ").trim();
        if (d.length > 300) fail("Description is longer than 300 characters.");
        if (d) p.description = d; else delete p.description;
      }
      if ("options" in o){
        const list = o.options == null ? [] : asList(o.options);
        if (list.length && p.kind !== "long") fail(`Options need a long parameter; ${name} is ${p.kind}.`);
        const seenV = new Set(), seenL = new Set();
        const clean = list.map(x => {
          const value = Number(x && x.value), label = String((x && x.label) ?? "").trim();
          if (!Number.isInteger(value)) fail(`Option value must be a whole number, got ${x && x.value}.`);
          if (!label) fail(`Option ${value} needs a label.`);
          if (seenV.has(value)) fail(`Option value ${value} is used twice.`);
          if (seenL.has(label.toLowerCase())) fail(`Option label ${label} is used twice.`);
          seenV.add(value); seenL.add(label.toLowerCase());
          return { value, label };
        });
        if (clean.length){
          p.options = clean;
          if (!clean.some(x => x.value === Math.round(+p.default))) warnings.push(`Default ${p.default} of ${name} is not one of the options.`);
        } else delete p.options;
      }
      return { result: { description: p.description || "", options: p.options || null }, ...(warnings.length ? { warnings } : {}) };
    });
  }
  // Round 7 (Build dialog): rename the C# class / namespace of a drawn subassembly. Save (.cs) with rename renames them in the file.
  const CS_KEYWORDS = new Set(("abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum " +
    "event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator " +
    "out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try " +
    "typeof uint ulong unchecked unsafe ushort using virtual void volatile while").split(" "));
  const csIdent = s => typeof s === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !CS_KEYWORDS.has(s);
  function setClassName(spec, o){
    return txn(spec, s => {
      o = o || {};
      if (o.className == null && o.namespace == null) fail("Give className and / or namespace.");
      if (o.className != null){
        if (!csIdent(o.className)) fail(`Class name "${o.className}" is not valid in C#. Use English letters, digits, _ (not starting with a digit).`);
        if (/^SaDrawing_/.test(o.className)) fail(`Class name "${o.className}" is reserved for the generated helper.`);
        s.className = o.className;
      }
      if (o.namespace != null){
        if (!String(o.namespace).split(".").every(csIdent)) fail(`Namespace "${o.namespace}" is not valid in C#. Use names joined by dots, e.g. Company.Roads.`);
        s.namespace = o.namespace;
      }
      return { result: { className: s.className, namespace: s.namespace || "TestSubassembly" } };
    });
  }
  function addParam(spec, p, opts){
    return txn(spec, s => {
      p = p || {};
      const err = nameError(s, p.name, opts); if (err) fail(err);
      const kind = p.kind || "double";
      if (!["double", "long"].includes(kind)) fail(`Parameter kind must be double or long, got ${kind}.`);
      if (typeof p.default !== "number" || !isFinite(p.default)) fail(`Parameter ${p.name} needs a numeric default.`);
      s.params.push({ name: p.name, kind, default: p.default, displayName: p.displayName || p.name, min: null, max: null });
      Spec.setParamBounds(s, p.name, { ...("min" in p ? { min: p.min } : {}), ...("max" in p ? { max: p.max } : {}), ...("positive" in p ? { positive: p.positive } : {}) });
      if (p.unit) Spec.setParamUnit(s, p.name, p.unit);
      return { result: p.name };
    });
  }
  // Names used by expressions: one list for editParam (rename) and removeParam
  const paramUsers = (s, name) => {
    const out = [];
    for (const x of Spec.exprSlots(s)){
      const r = Expr.check(String(x.obj[x.key]).replace(/^(-?)1:/, "$11/"), []);
      if (r.ast && Expr.vars(r.ast).has(name) && !out.includes(x.id)) out.push(x.id);
    }
    return out;
  };
  function editParam(spec, name, c, opts){
    return txn(spec, s => {
      const p = s.params.find(x => x.name === name) || fail(`No parameter ${name}.`);
      c = c || {};
      if ("default" in c){ if (typeof c.default !== "number" || !isFinite(c.default)) fail("default must be a number."); p.default = c.default; }
      if ("displayName" in c) p.displayName = String(c.displayName);
      if ("kind" in c){ if (!["double", "long"].includes(c.kind)) fail(`Parameter kind must be double or long, got ${c.kind}.`); p.kind = c.kind; }
      const b = {}; for (const k of ["min", "max", "positive"]) if (k in c) b[k] = c[k];
      if (Object.keys(b).length) Spec.setParamBounds(s, name, b);
      if ("unit" in c) Spec.setParamUnit(s, name, c.unit);
      if (c.name && c.name !== name){
        const err = nameError(s, c.name, opts, name); if (err) fail(err);
        const re = new RegExp(`\\b${name}\\b`, "g");
        if (p.displayName === name) p.displayName = c.name;
        p.name = c.name;
        if (s.side && s.side.param === name) s.side.param = c.name;
        for (const x of Spec.exprSlots(s)) if (typeof x.obj[x.key] === "string") x.obj[x.key] = x.obj[x.key].replace(re, c.name);
        for (const d of (s.display && s.display.dims) || []) if (d.label === name) d.label = c.name;     // dimension labels follow the rename
        Spec.renameInNotes(s, name, c.name);                                                            // {expression} in note text (M3)
      }
      return { result: p.name };
    });
  }
  function removeParam(spec, name){
    return txn(spec, s => {
      s.params.find(x => x.name === name) || fail(`No parameter ${name}.`);
      if (s.side && s.side.param === name) fail(`${name} is the Side parameter and cannot be removed.`);
      const used = paramUsers(s, name);
      if (used.length) fail(`Parameter ${name} is still used by: ${used.join(", ")}.`);
      s.params = s.params.filter(x => x.name !== name);
      for (const d of (s.display && s.display.dims) || []) if (d.label === name) d.label = "auto";     // a dimension that named it goes back to auto
      // a note that uses it in {…} is left as it is: it shows {?} (round 10 M3)
      return { result: name };
    });
  }
  function addPointOp(spec, def, codes, o, opts){
    return txn(spec, s => {
      o = o || {};
      def = JSON.parse(JSON.stringify(def || {}));
      checkPointDef(s, def, null, opts);
      const id = Spec.addPoint(s, def, asList(codes), !!o.aux);
      setBranchOf(s, byId(s.points, id), o.branch);
      return { result: id };
    });
  }
  function editPoint(spec, id, patch, opts){
    return txn(spec, s => {
      const p = needPoint(s, id);
      if (["origin", "tangent", "lastOf"].includes(p.def.type)) fail(`Point ${id} (${p.def.type}) cannot be edited directly.`);
      const os = Spec.offsetSetOf(s, id);
      if (os) fail(`Point ${id} is part of Offset Set ${os.set.id}: change the set (updateOffsetSet) or detach it first (detachOffsetSet).`);
      let def = patch && patch.type && patch.type !== p.def.type ? JSON.parse(JSON.stringify(patch)) : { ...p.def, ...JSON.parse(JSON.stringify(patch || {})) };
      const warnings = [];
      // round 17b: between Mode t <-> dl without a new value = convert the old one (plain numbers only)
      if (def.type === "between" && p.def.type === "between" && patch && "mode" in patch && (patch.mode === "dl") !== (p.def.mode === "dl")){
        const val = patch.mode === "dl" ? "dl" : "t";
        if (patch[val] == null){
          const r = layoutPos(s), A = r.pts[def.a], B = r.pts[def.b];
          const len = A && B && !A.err && !B.err ? Math.hypot(B.x - A.x, B.y - A.y) : null;
          const m = Spec.betweenMode(p.def, patch.mode, len);
          def = { ...m.def, a: def.a, b: def.b };
          if (!m.converted) warnings.push(tx("logicops.betweenNotConverted", { id }));
        } else {
          if (patch.mode === "dl") delete def.t; else { delete def.dl; delete def.mode; }
        }
        if (patch.mode !== "dl") delete def.mode;
      }
      checkPointDef(s, def, id, opts);
      p.def = def;
      return { result: id, ...(warnings.length ? { warnings } : {}) };
    });
  }
  function setCodes(spec, ids, codes){
    return txn(spec, s => {
      for (const id of asList(ids)) needObj(s, id)[1].codes = asList(codes).slice();
      return { result: asList(ids) };
    });
  }
  // o.cascade: also apply the changes the UI asks about (links ending on the points, removal from shapes, real ends)
  function setAuxiliary(spec, ids, on, o){
    return txn(spec, s => {
      const objs = asList(ids).map(id => { const [k] = needObj(s, id); if (k === "shape") fail(`${id} is a shape; only points and links can be auxiliary.`); return { type: k === "point" ? "dpt" : "dlink", id }; });
      if (!on){
        const P = new Set(objs.filter(x => x.type === "dpt").map(x => x.id));
        const ends = [...new Set(objs.filter(x => x.type === "dlink").flatMap(x => Spec.linkEnds(byId(s.links, x.id))))].filter(e => !P.has(e) && Spec.auxEnd(s, e));
        if (ends.length){
          if (!(o && o.cascade)) fail(`Link ends are auxiliary: ${ends.join(", ")}. Pass { cascade: true } to make them real too.`);
          objs.push(...ends.map(e => ({ type: "dpt", id: e })));
        }
      }
      const pl = Spec.auxPlan(s, objs, !!on);
      if ((pl.hitLinks.length || pl.shapes.length) && !(o && o.cascade)) fail(`This also affects links ${pl.hitLinks.join(", ") || "-"} and shapes ${pl.shapes.join(", ") || "-"}. Pass { cascade: true } to accept.`);
      Spec.applyAux(s, pl, !!on);
      return { result: [...pl.points, ...pl.links] };
    });
  }
  function removeObjects(spec, ids){
    return txn(spec, s => {
      const gone = new Set(), want = asList(ids), ov0 = Object.keys((s.display && s.display.overrides) || {}); const an0 = annIds(s);
      const os0 = (s.offsetSets || []).map(g => ({ id: g.id, n: g.chains.flatMap(c => c.edges).length }));
      for (const id of want){
        if (gone.has(id)) continue;
        const [k, x] = needObj(s, id);
        if (k === "point" && x.def.type === "origin") fail("The origin point cannot be removed.");
        for (const g of Spec.removeCascade(s, k, id)) gone.add(g);
      }
      const extra = [...gone].filter(g => !want.includes(g));
      const warnings = extra.length ? [`Also removed because they depended on it: ${extra.join(", ")}`] : [];
      const lost = [...gone].filter(g => ov0.includes(g));
      if (lost.length) warnings.push(`Display overrides removed with them: ${lost.join(", ")}`);
      warnings.push(...(annLostWarn(s, an0).warnings || []));
      // Offset Edges sets (round 17): what happened to the sets whose sources / lines were removed
      for (const o of os0){
        const g = (s.offsetSets || []).find(x => x.id === o.id);
        if (!g) warnings.push(`Offset Set ${o.id} ended: its edges or lines were removed (the remaining lines are ordinary objects).`);
        else if (g.chains.flatMap(c => c.edges).length !== o.n) warnings.push(`Offset Set ${o.id} was rebuilt without the removed edges.`);
      }
      return { result: [...gone], warnings };
    });
  }
  // o.type: straight (default) | followSurface | arc3 (o.via) | arcR (o.radius, o.sweep, o.large)
  function addLinkOp(spec, a, b, o, opts){
    return txn(spec, s => {
      o = o || {};
      if (a === b) fail("A link needs two different points.");
      needPoint(s, a); needPoint(s, b);
      const type = o.type || "straight";
      if (!o.aux) for (const e of [a, b]) if (Spec.auxEnd(s, e)) fail(`${e} is auxiliary, so a real link cannot end on it (Civil 3D has no such point). Make the point real, or pass { aux: true }.`);
      const flags = { ...(o.aux ? { auxiliary: true } : {}), ...(o.optional ? { optional: true } : {}), ...(o.seg ? { seg: o.seg } : {}) };
      let extra;
      if (type === "straight") extra = { points: [a, b], ...flags };
      else if (type === "followSurface") extra = { type, from: a, to: b, target: o.target || "TargetSurface", ...flags };
      else if (type === "arc3"){ needPoint(s, o.via); extra = { type, from: a, via: o.via, to: b, ...flags }; }
      else if (type === "arcR") extra = { type, from: a, to: b, radius: checkExpr(s, o.radius, "num", opts, "radius"), sweep: o.sweep === "cw" ? "cw" : "ccw", large: !!o.large, ...flags };
      else fail(`Unknown link type ${type}. Valid: straight, followSurface, arc3, arcR. Fillet and Clipped have their own functions.`);
      const id = Spec.addLink(s, a, b, extra);
      const l = byId(s.links, id);
      l.codes = asList(o.codes).slice();
      setBranchOf(s, l, o.branch);
      return { result: id };
    });
  }
  function editLink(spec, id, patch, opts){
    return txn(spec, s => {
      const l = needLink(s, id);
      for (const k of Object.keys(patch || {})){
        if (!["codes", "codesGround", "codesLine", "optional", "target", "radius", "sweep", "large", "seg", "side", "refLink", "refLevel"].includes(k)) fail(`Link field ${k} cannot be edited here.`);
        if (k === "radius" || k === "refLevel") l[k] = checkExpr(s, patch[k], "num", opts, k);
        else if (k === "refLink"){ needLink(s, patch[k]); l[k] = patch[k]; }
        else if (k === "optional"){ if (patch[k]) l.optional = true; else delete l.optional; }
        else l[k] = patch[k];
      }
      return { result: id };
    });
  }
  function addFillet(spec, l1, l2, radius, o, opts){
    return txn(spec, s => {
      const r = Spec.addFillet(s, l1, l2, checkExpr(s, radius, "num", opts, "radius"), o);
      if (r && r.error) fail(r.error);
      return r && typeof r === "object" ? r : { result: r };
    });
  }
  function addShapeOp(spec, linkIds, codes, o){
    return txn(spec, s => {
      const ids = asList(linkIds);
      if (ids.length < 3) fail("A shape needs at least 3 links.");
      for (const id of ids) if (Spec.isAux(needLink(s, id))) fail(`Link ${id} is auxiliary; a shape cannot use it.`);
      const sid = Spec.addShape(s, ids.slice());
      const x = byId(s.shapes, sid);
      x.codes = asList(codes).slice();
      setBranchOf(s, x, o && o.branch);
      return { result: sid };
    });
  }
  // Free polygon: a link between consecutive points (closing back to the first) + a shape
  function addPolygon(spec, pointIds, o){
    return txn(spec, s => {
      o = o || {};
      const pts = asList(pointIds);
      if (pts.length < 3) fail("A polygon needs at least 3 points.");
      const links = pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length];
        needPoint(s, p);
        for (const e of [p, q]) if (Spec.auxEnd(s, e)) fail(`${e} is auxiliary, so a real link cannot end on it.`);
        const id = Spec.addLink(s, p, q);
        if (id == null) fail("A polygon cannot use the same point twice in a row.");
        if (o.linkCodes) byId(s.links, id).codes = asList(o.linkCodes).slice();
        return id;
      });
      const sid = Spec.addShape(s, links);
      byId(s.shapes, sid).codes = asList(o.codes).slice();
      return { links, shape: sid };
    });
  }
  function addRegularPolygon(spec, o, opts){
    return txn(spec, s => {
      o = o || {};
      needPoint(s, o.center);
      if (!(Number.isInteger(o.n) && o.n >= 3 && o.n <= 24)) fail("n must be an integer from 3 to 24.");
      const g = Spec.addPolygon(s, { center: o.center, n: o.n, radius: checkExpr(s, o.radius, "num", opts, "radius"), angle: checkExpr(s, o.angle ?? "0", "num", opts, "angle"), mode: o.mode, aux: !!o.aux });
      if (o.codes && g.shape) byId(s.shapes, g.shape).codes = asList(o.codes).slice();
      return { result: g.id, points: g.points, links: g.links, shape: g.shape };
    });
  }
  function addRotateGroup(spec, ids, pivot, angle, opts){
    return txn(spec, s => {
      needPoint(s, pivot);
      const a = checkExpr(s, angle, "num", opts, "angle");
      const r = Ops.rotate(s, selection(s, ids).points, pivot, a);
      if (!r.group && !r.merge.length && !r.compose.length) fail("Nothing can rotate: " + (r.blocked.map(b => `${b.id} (${b.why})`).join(", ") || "empty selection"));
      return { result: r.group || r.merge[0] || r.compose[0], warnings: r.blocked.map(b => `Not rotated: ${b.id} (${b.why})`) };
    });
  }
  function moveFrag(s, points, dx, dy, convert){
    const pl = Ops.plan(s, points, !!convert);
    if (pl.blocked.length) fail("Cannot move: " + pl.blocked.map(b => `${b.id} (${b.why})`).join(", ") + ". Pass { convert: true } to convert them to fixed distances.");
    const r = layoutPos(s);
    const failed = Ops.apply(s, pl, { x: +dx || 0, y: +dy || 0 }, 1, r.pts, r.raw);
    if (failed.length) fail(`Could not compute the position of: ${failed.join(", ")}.`);
  }
  function moveObjects(spec, ids, o){
    return txn(spec, s => {
      o = o || {};
      const fr = selection(s, ids);
      moveFrag(s, fr.points, o.dx, o.dy, o.convert);
      return { result: fr.points };
    });
  }
  function copyObjects(spec, ids, o){
    return txn(spec, s => {
      o = o || {};
      const c = Ops.clone(s, selection(s, ids), s, { pos: layoutPos(s).pts });
      moveFrag(s, c.points, o.dx, o.dy, o.convert);
      // display overrides follow the copies (notes / dimensions do not: they belong to the original points)
      const ov = s.display && s.display.overrides;
      if (ov) for (const m of [c.map, c.lmap, c.smap]) for (const [from, to] of Object.entries(m || {})) if (ov[from] && typeof to === "string") ov[to] = JSON.parse(JSON.stringify(ov[from]));
      return { result: c.points, links: c.links, shapes: c.shapes, map: c.map };
    });
  }

  // ---------- Display (round 10): per-object style overrides in spec.display.overrides ----------
  // Web only: the generated C# ignores spec.display. An override is { link | shape | point: { field: value } }, merged field by field
  // over the style of the object's code (js/style.js). Errors are in English (the AI uses these through MCP).
  function setOverride(spec, id, patch){
    return txn(spec, s => {
      const [kind] = needObj(s, id);
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) fail(`patch must be { ${kind}: { field: value } }.`);
      const keys = Object.keys(patch);
      if (!keys.length) fail(`patch is empty. Use { ${kind}: { field: value } } (null removes a field) or clearOverride.`);
      const SF = typeof Style !== "undefined" ? Style : null;
      const d = s.display = s.display && typeof s.display === "object" ? s.display : {};
      d.overrides = d.overrides || {};
      const cur = d.overrides[id] = d.overrides[id] || {};
      const k = cur[kind] = cur[kind] || {};
      for (const key of keys){
        if (key !== kind) fail(`${id} is a ${kind}: use { ${kind}: { ... } }, not ${key}.`);
        const body = patch[key];
        if (!body || typeof body !== "object" || Array.isArray(body)) fail(`${key} must be an object of fields.`);
        for (const f of Object.keys(body)){
          const v = body[f];
          if (v === null){ delete k[f]; continue; }
          const err = SF ? SF.checkField(kind, f, v) : null;
          if (err) fail(`${id}: ${err}`);
          // hatch merges field by field ({ pattern } keeps the code's colour / scale)
          const cv = SF ? SF.cleanField(f, v) : v;          // store the cleaned value, never the raw input
          if (f === "hatch" && k.hatch) k.hatch = { ...(typeof k.hatch === "object" ? k.hatch : { pattern: String(k.hatch).toUpperCase() }), ...cv };
          else k[f] = JSON.parse(JSON.stringify(cv));
        }
      }
      Spec.cleanDisplay(s);
      return { result: id };
    });
  }
  // kind: optional "link" | "shape" | "point" — omitted = every override of the object ("กลับไปใช้ ByCode")
  function clearOverride(spec, id, kind){
    return txn(spec, s => {
      const [k] = needObj(s, id);
      if (kind != null && kind !== k) fail(`${id} is a ${k}, not a ${kind}.`);
      const ov = s.display && s.display.overrides;
      const had = !!(ov && ov[id]);
      if (had) delete ov[id];
      Spec.cleanDisplay(s);
      return { result: had };
    });
  }

  // ---------- Display (round 10 M2 / M3): dimensions, slope labels and notes in spec.display.dims / slopes / notes ----------
  // Bound to point / link ids (never coordinates). Web only. Ids D1… / G1… / N1… (never reused). Pure helpers: js/display.js (Display).
  // The same functions also work on a project doc (project-level, cross-item dimensions, M3): { display, items: { <item id>: { points } } }
  // built by Display.projDoc; there a point is { item, point } and the two points must be in different subassemblies.
  // round 18b: angle / radius / level (docs/prompts/prompt-18-design.md section 10)
  const ANN = { dim: "dims", slope: "slopes", note: "notes", angle: "angles", radius: "radii", level: "levels" };
  const ANN_PRE = { dim: "D", slope: "G", note: "N", angle: "A", radius: "R", level: "E" };
  const DIM_KINDS = ["h", "v", "aligned"], SLOPE_FMT = ["auto", "ratio", "ratioHV", "percent", "degrees"], ARROWS = ["tick", "arrow", "dot"];
  // round 18: optional fields (missing = the Format default of the style file); checked only when present
  const optCheck = {
    decimals: v => Number.isInteger(v) && v >= 0 && v <= 6 || "a whole number 0-6",
    prefix: v => typeof v === "string" && v.length <= 20 || "a string of at most 20 characters",
    suffix: v => typeof v === "string" && v.length <= 20 || "a string of at most 20 characters",
    arrow: v => ARROWS.includes(v) || "tick, arrow or dot",
    size: v => Number.isInteger(v) && v >= 6 && v <= 48 || "a whole number of px 6-48",
    textAt: v => typeof v === "number" && isFinite(v) && v >= 0 && v <= 1 || "a fraction 0-1 along the dimension line",
    at: v => typeof v === "number" && isFinite(v) && v >= 0 && v <= 1 || "a fraction 0-1 along the link",
    r: v => Number.isInteger(v) && v >= 8 && v <= 200 || "a whole number of px 8-200"
  };
  function checkOpt(o, keys, what){
    for (const k of keys) if (k in o){ const r = optCheck[k](o[k]); if (r !== true) fail(`${what} ${k} must be ${r}, got ${JSON.stringify(o[k])}.`); }
  }
  const DIM_OPT = ["prefix", "suffix", "arrow", "size", "textAt"], SLOPE_OPT = ["decimals", "size", "at"], NOTE_OPT = ["size", "arrow"];
  const ANGLE_OPT = ["r", "decimals", "size"], RADIUS_OPT = ["decimals", "prefix", "size", "at"], LEVEL_OPT = ["decimals", "prefix", "size"];
  const isXY = v => !!v && typeof v === "object" && !Array.isArray(v) && typeof v.x === "number" && typeof v.y === "number" && isFinite(v.x) && isFinite(v.y);
  // the optional fields given in o (undefined / null = not stored)
  const optOf = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined && o[k] !== null).map(k => [k, o[k]]));
  const annOpt = (o, keys) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]]));      // describe: the stored optional fields
  const annList = (s, kind) => { const d = s.display = s.display && typeof s.display === "object" ? s.display : {}; return (d[ANN[kind]] = Array.isArray(d[ANN[kind]]) ? d[ANN[kind]] : []); };
  const annFind = (s, id) => { for (const kind of Object.keys(ANN)){ const a = ((s.display || {})[ANN[kind]] || []).find(x => x.id === id); if (a) return [kind, a]; } return null; };
  // ids are never reused within a spec: display.seq = { D, G, N } keeps the highest number handed out (Undo restores it with the spec)
  const annNext = (s, kind) => {
    const pre = ANN_PRE[kind], d = s.display = s.display && typeof s.display === "object" ? s.display : {};
    const n = Math.max(+(d.seq && d.seq[pre]) || 0, +nextId(annList(s, kind), pre).slice(pre.length) - 1) + 1;
    d.seq = { ...(d.seq && typeof d.seq === "object" ? d.seq : {}), [pre]: n };
    return pre + n;
  };
  const annIds = s => Object.keys(ANN).flatMap(k => ((s.display || {})[ANN[k]] || []).map(x => x.id));
  // { warnings: ["Annotations removed with them: …"] } when objects removed since an0 (= annIds before) took annotations with them, else {}
  const annLostWarn = (s, an0) => { const now = new Set(annIds(s)), lost = an0.filter(id => !now.has(id)); return lost.length ? { warnings: [`Annotations removed with them: ${lost.join(", ")}`] } : {}; };
  const isProjDoc = s => !!(s && s.items && typeof s.items === "object" && !Array.isArray(s.points));
  // project doc: a point is { item, point } of a drawn subassembly
  function checkProjRef(s, r, k){
    if (!r || typeof r !== "object" || typeof r.item !== "string" || typeof r.point !== "string")
      fail(`Dimension point ${k} must be { item, point } in the project file, got ${JSON.stringify(r)}.`);
    const it = s.items[r.item] || fail(`Dimension point ${k}: there is no subassembly ${r.item}.`);
    if (!Array.isArray(it.points)) fail(`Dimension point ${k}: ${r.item} has no drawn points (file missing or hand-written).`);
    if (!it.points.includes(r.point)) fail(`Dimension point ${k}: ${r.point} is not a point of ${r.item}.`);
  }
  function checkDim(s, d){
    if (!DIM_KINDS.includes(d.kind)) fail(`Dimension kind must be h, v or aligned, got ${JSON.stringify(d.kind)}.`);
    if (isProjDoc(s)){
      for (const k of ["a", "b"]) checkProjRef(s, d[k], k);
      if (d.a.item === d.b.item) fail(`Both points are in ${d.a.item}: a dimension inside one subassembly belongs in its .cs (addDim on that subassembly).`);
    } else {
      for (const k of ["a", "b"])
        if (typeof d[k] !== "string" || !byId(s.points, d[k])) fail(`Dimension point ${k} = ${JSON.stringify(d[k])} is not a point of this subassembly.`);
      if (d.a === d.b) fail("A dimension needs two different points.");
    }
    if (typeof d.offset !== "number" || !isFinite(d.offset)) fail(`offset must be a number (drawing units), got ${JSON.stringify(d.offset)}.`);
    if (isProjDoc(s) && d.label !== null && d.label !== "auto") fail(`label of a dimension between two subassemblies must be "auto" or null (no parameter label), got ${JSON.stringify(d.label)}.`);
    if (d.label !== null && d.label !== "auto" && !(s.params || []).some(p => p.name === d.label))
      fail(`label must be "auto", null or a parameter name; there is no parameter ${JSON.stringify(d.label)}.`);
    if ("decimals" in d && (!Number.isInteger(d.decimals) || d.decimals < 0 || d.decimals > 6)) fail(`decimals must be a whole number 0-6, got ${JSON.stringify(d.decimals)}.`);
    checkOpt(d, DIM_OPT, "Dimension");
  }
  function checkSlope(s, g){
    const l = typeof g.link === "string" ? byId(s.links, g.link) : null;
    if (!l) fail(`Slope label link ${JSON.stringify(g.link)} is not a link of this subassembly.`);
    if (!(Array.isArray(l.points) && l.points.length === 2 && !l.type)) fail(`${g.link} is not a straight link; slope labels go on straight links only.`);
    if (!SLOPE_FMT.includes(g.format)) fail(`format must be one of ${SLOPE_FMT.join(", ")}, got ${JSON.stringify(g.format)}.`);
    checkOpt(g, SLOPE_OPT, "Slope label");
  }
  // round 18: decimals and the other optional fields are stored only when given (missing = Format default)
  function addDim(spec, o){
    return txn(spec, s => {
      o = o || {};
      const d = { id: annNext(s, "dim"), kind: o.kind, a: o.a, b: o.b, offset: o.offset ?? 0, label: o.label === undefined ? "auto" : o.label,
                  ...optOf(o, ["decimals", ...DIM_OPT]) };
      checkDim(s, d);
      annList(s, "dim").push(d);
      return { result: d.id };
    });
  }
  function addSlopeLabel(spec, o){
    return txn(spec, s => {
      o = o || {};
      if (isProjDoc(s)) fail("Slope labels belong to one subassembly; only dimensions can span two.");
      const g = { id: annNext(s, "slope"), link: o.link, format: o.format ?? "ratio", ...optOf(o, SLOPE_OPT) };     // round 18: default 1:n
      checkSlope(s, g);
      annList(s, "slope").push(g);
      return { result: g.id };
    });
  }
  // notes (M3): { id, text, at: { point, dx, dy }, leader: <point id> | null } · text may hold {expression} (shown with its value, {?} when bad)
  function checkNote(s, n){
    if (typeof n.text !== "string" || !n.text.trim()) fail(`Note text must be a non-empty string, got ${JSON.stringify(n.text)}.`);
    if (n.text.length > 500) fail("Note text is too long (500 characters at most).");
    const at = n.at;
    if (!at || typeof at !== "object" || Array.isArray(at)) fail(`at must be { point, dx, dy } (anchored) or { x, y } (floating), got ${JSON.stringify(at)}.`);
    if ("point" in at){
      if (typeof at.point !== "string" || !byId(s.points, at.point)) fail(`Note point ${JSON.stringify(at.point)} is not a point of this subassembly.`);
      for (const k of ["dx", "dy"]) if (typeof at[k] !== "number" || !isFinite(at[k])) fail(`at.${k} must be a number (drawing units), got ${JSON.stringify(at[k])}.`);
      for (const k of Object.keys(at)) if (!["point", "dx", "dy"].includes(k)) fail(`at has no field ${k} (anchored: point, dx, dy).`);
    } else {
      // round 18: a floating text, { x, y } in the Side = Right frame (drawing units from the origin)
      if (!isXY(at)) fail(`at must be { point, dx, dy } (anchored) or { x, y } (floating, numbers), got ${JSON.stringify(at)}.`);
      for (const k of Object.keys(at)) if (!["x", "y"].includes(k)) fail(`at has no field ${k} (floating: x, y).`);
    }
    const L = n.leader;
    if (L !== null && typeof L === "string"){ if (!byId(s.points, L)) fail(`leader ${JSON.stringify(L)} is not a point of this subassembly.`); }
    else if (L !== null){
      if (!isXY(L)) fail(`leader must be null, a point of this subassembly or a free tip { x, y }, got ${JSON.stringify(L)}.`);
      for (const k of Object.keys(L)) if (!["x", "y"].includes(k)) fail(`leader has no field ${k} (free tip: x, y).`);
    }
    checkOpt(n, NOTE_OPT, "Note");
  }
  // leader: true = to the anchor point (anchored notes only), false / null = none, "P5" = to that point, { x, y } = a free tip
  function leaderOf(o, point){
    if (o.leader === true){ if (typeof point !== "string") fail("leader: true points at the anchor point; a floating text needs a point id or { x, y }."); return point; }
    if (o.leader === false || o.leader == null) return null;
    return isXY(o.leader) ? { ...o.leader } : o.leader;          // extra keys are refused by checkNote
  }
  // at of addNote: { point, dx?, dy? } anchored (dx / dy default 0) · { x, y } floating · anything else is checked as given
  const noteAt = at => !at || typeof at !== "object" || Array.isArray(at) ? at : "point" in at ? { ...at, point: at.point, dx: at.dx ?? 0, dy: at.dy ?? 0 } : { ...at };
  function addNote(spec, o){
    return txn(spec, s => {
      o = o || {};
      if (isProjDoc(s)) fail("Notes belong to one subassembly; only dimensions can span two.");
      const at = noteAt(o.at);
      const n = { id: annNext(s, "note"), text: o.text, at, leader: leaderOf(o, at && at.point), ...optOf(o, NOTE_OPT) };
      checkNote(s, n);
      annList(s, "note").push(n);
      return { result: n.id };
    });
  }
  // ---------- round 18b: Angle, Radius, Level (item only; ids A1… / R1… / E1…) ----------
  const needAnnPoint = (s, id, what) => { if (typeof id !== "string" || !byId(s.points, id)) fail(`${what} ${JSON.stringify(id)} is not a point of this subassembly.`); };
  // angle: three different real points, the angle at v (0-180)
  function checkAngle(s, g){
    needAnnPoint(s, g.a, "Angle point a ="); needAnnPoint(s, g.v, "Angle vertex v ="); needAnnPoint(s, g.b, "Angle point b =");
    if (g.a === g.v || g.b === g.v || g.a === g.b) fail("An angle needs three different points (a, vertex v, b).");
    checkOpt(g, ANGLE_OPT, "Angle");
  }
  // radius: an arc link (arc3 / arcR / fillet)
  function checkRadius(s, g){
    const l = typeof g.link === "string" ? byId(s.links, g.link) : null;
    if (!l) fail(`Radius label link ${JSON.stringify(g.link)} is not a link of this subassembly.`);
    if (!["arc3", "arcR", "fillet"].includes(l.type)) fail(`${g.link} is not an arc; radius labels go on arc links only (arc3, arcR, fillet).`);
    checkOpt(g, RADIUS_OPT, "Radius label");
  }
  // level: a point + text offset dx / dy (Side = Right frame)
  function checkLevel(s, g){
    needAnnPoint(s, g.point, "Level point");
    for (const k of ["dx", "dy"]) if (typeof g[k] !== "number" || !isFinite(g[k])) fail(`Level ${k} must be a number (drawing units), got ${JSON.stringify(g[k])}.`);
    checkOpt(g, LEVEL_OPT, "Level");
  }
  const itemOnly = (s, what) => { if (isProjDoc(s)) fail(`${what} belong to one subassembly; only dimensions can span two.`); };
  function addAngle(spec, o){
    return txn(spec, s => {
      o = o || {};
      itemOnly(s, "Angles");
      const g = { id: annNext(s, "angle"), a: o.a, v: o.v, b: o.b, ...optOf(o, ANGLE_OPT) };
      checkAngle(s, g);
      annList(s, "angle").push(g);
      return { result: g.id };
    });
  }
  function addRadius(spec, o){
    return txn(spec, s => {
      o = o || {};
      itemOnly(s, "Radius labels");
      const g = { id: annNext(s, "radius"), link: o.link, ...optOf(o, RADIUS_OPT) };
      checkRadius(s, g);
      annList(s, "radius").push(g);
      return { result: g.id };
    });
  }
  function addLevel(spec, o){
    return txn(spec, s => {
      o = o || {};
      itemOnly(s, "Levels");
      const g = { id: annNext(s, "level"), point: o.point, dx: o.dx ?? 0, dy: o.dy ?? 0, ...optOf(o, LEVEL_OPT) };
      checkLevel(s, g);
      annList(s, "level").push(g);
      return { result: g.id };
    });
  }
  const ANN_FIELDS = { dim: ["kind", "a", "b", "offset", "label", "decimals", ...DIM_OPT], slope: ["link", "format", ...SLOPE_OPT], note: ["text", "at", "leader", ...NOTE_OPT],
                       angle: ["a", "v", "b", ...ANGLE_OPT], radius: ["link", ...RADIUS_OPT], level: ["point", "dx", "dy", ...LEVEL_OPT] };
  // fields that null removes (back to the Format default); label / leader null keep their meaning (none)
  const ANN_CLEAR = { dim: ["decimals", ...DIM_OPT], slope: SLOPE_OPT, note: NOTE_OPT, angle: ANGLE_OPT, radius: RADIUS_OPT, level: LEVEL_OPT };
  const ANN_NAME = { dim: "dimension", slope: "slope label", note: "note", angle: "angle", radius: "radius label", level: "level" };
  const ANN_CHECK = { dim: checkDim, slope: checkSlope, note: checkNote, angle: checkAngle, radius: checkRadius, level: checkLevel };
  function updateAnnotation(spec, id, patch){
    return txn(spec, s => {
      const [kind, a] = annFind(s, id) || fail(`No annotation ${id}.`);
      if (!patch || typeof patch !== "object" || Array.isArray(patch) || !Object.keys(patch).length) fail(`patch must be an object of fields: ${ANN_FIELDS[kind].join(", ")}.`);
      for (const k of Object.keys(patch))
        if (!ANN_FIELDS[kind].includes(k)) fail(`${id} is a ${ANN_NAME[kind]}: field ${k} is not one of ${ANN_FIELDS[kind].join(", ")}.`);
      const next = { ...a, ...JSON.parse(JSON.stringify(patch)) };
      for (const k of ANN_CLEAR[kind]) if (k in patch && patch[k] === null) delete next[k];
      if (kind === "note"){
        // at: { x, y } = floating (replaces) · { point, … } = anchored (keeps dx / dy only when it was anchored) ·
        //     { dx } / { dy } alone merge into an anchored at, { x } / { y } alone into a floating one (dragging the text)
        const p = patch.at;
        if (p && typeof p === "object" && !Array.isArray(p)){
          const wasAnchored = a.at && typeof a.at === "object" && "point" in a.at;
          if ("point" in p) next.at = noteAt({ ...(wasAnchored ? a.at : {}), ...p });
          else if ("x" in p && "y" in p) next.at = { ...p };
          else next.at = { ...a.at, ...p };
        }
        if ("leader" in patch) next.leader = leaderOf(patch, next.at && next.at.point);
      }
      ANN_CHECK[kind](s, next);
      for (const k of Object.keys(a)) if (!(k in next)) delete a[k];        // a field cleared with null
      Object.assign(a, next);
      return { result: id };
    });
  }
  function removeAnnotation(spec, ids){
    return txn(spec, s => {
      const want = asList(ids);
      if (!want.length) fail("No annotation ids given.");
      for (const id of want) annFind(s, id) || fail(`No annotation ${id}.`);
      for (const kind of Object.keys(ANN)) if (s.display && Array.isArray(s.display[ANN[kind]])) s.display[ANN[kind]] = s.display[ANN[kind]].filter(x => !want.includes(x.id));
      Spec.cleanDisplay(s);
      return { result: want };
    });
  }

  // ---------- applyBatch ----------
  // ops = [{ fn, args, as? }]. "${name.path}" in any string reads the result of an earlier op named by "as".
  // A string that is exactly one reference keeps the value's type. All or nothing.
  const REF = /\$\{([A-Za-z_]\w*)((?:\.\w+)*)\}/g;
  function readRef(results, name, path){
    if (!(name in results)) fail(`Unknown reference \${${name}}. Name an earlier op with "as".`);
    let v = results[name];
    for (const k of path.split(".").filter(Boolean)){
      if (v == null || !(k in Object(v))) fail(`Reference \${${name}${path}}: no field ${k}.`);
      v = v[k];
    }
    return v;
  }
  function resolveRefs(v, results){
    if (typeof v === "string"){
      const m = /^\$\{([A-Za-z_]\w*)((?:\.\w+)*)\}$/.exec(v);
      if (m) return readRef(results, m[1], m[2]);
      return v.replace(REF, (_, n, p) => {
        const x = readRef(results, n, p);
        if (typeof x !== "string" && typeof x !== "number") fail(`Reference \${${n}${p}} is not text, so it cannot be used inside a string.`);
        return String(x);
      });
    }
    if (Array.isArray(v)) return v.map(x => resolveRefs(x, results));
    if (v && typeof v === "object"){ const o = {}; for (const k of Object.keys(v)) o[k] = resolveRefs(v[k], results); return o; }
    return v;
  }
  function applyBatch(spec, ops, opts){
    if (!Array.isArray(ops)) return { ok: false, error: "ops must be a list of { fn, args, as? }." };
    const named = {}, results = [], warnings = [];
    let at = -1;
    const r = txn(spec, s => {
      for (at = 0; at < ops.length; at++){
        const op = ops[at] || {};
        const meta = META.find(m => m.fn === op.fn && m.batch);
        if (!meta) fail(`Unknown function ${op.fn}. See sa_catalog.`);
        if (op.as != null && !/^[A-Za-z_]\w*$/.test(op.as)) fail(`Bad "as" name ${op.as}.`);
        if (op.as != null && op.as in named) fail(`"as" name ${op.as} is already used.`);
        const args = resolveRefs(asList(op.args), named);
        while (args.length < meta.argc) args.push(undefined);
        const res = API[op.fn](s, ...args, opts);
        if (!res || res.ok === false) fail((res && res.error) || "failed");
        if (op.as != null) named[op.as] = res;
        results.push({ fn: op.fn, ...(op.as != null ? { as: op.as } : {}), result: res.result !== undefined ? res.result : res });
        if (res.warnings) warnings.push(...res.warnings.map(w => typeof w === "string" ? w : JSON.stringify(w)));
      }
      return { results, warnings };
    });
    if (r.ok) return r;
    return { ok: false, error: at >= 0 && at < ops.length ? `op ${at} (${(ops[at] || {}).fn}): ${r.error}` : r.error, failedOp: at };
  }

  // ---------- catalog ----------
  // The one source for catalog() and the function table in docs/logic-api.md (SA.Tests/gen-logic-doc.js).
  // sig = signature without the spec argument · argc = positional args before opts · err = possible errors.
  const M = (group, fn, sig, argc, desc, err, batch = true) => ({ group, fn, sig, argc, desc, err: err || "", batch });
  const META = [
    M("Conditions", "addCondition", "{ name?, expr, note?, parentBranch?, decision?, label?, yes?, no? }", 1, "Condition + if decision + yes / no branches (names start at Cond1). parentBranch = the \"no\" branch of another decision = elif. decision: false = condition only.", "Duplicate / reserved name, not true/false, missing point, missing branch"),
    M("Conditions", "editCondition", "name, { expr?, note? }", 2, "Edit expression / note.", "Wrong type, circular reference"),
    M("Conditions", "renameCondition", "old, name", 2, "Tests / expressions / labels using the old name follow.", "Duplicate name"),
    M("Conditions", "removeCondition", "name, { how }", 2, "Decisions using it are deleted too (how).", "Still used by another expression (lists them)"),
    M("Decisions", "addDecision", "{ parentBranch?, kind, test, label?, cases?, elseLabel? }", 1, "if (true/false expression) or switch (numeric expression + cases: [{ value, label }] + else always last).", "Test type, duplicate / non-numeric case"),
    M("Decisions", "editDecision", "id, { test?, label?, kind? }", 2, "Change if / switch (yes = case 1, no = else).", "A switch with several cases cannot become if"),
    M("Decisions", "removeDecision", "id, { how }", 2, "how: parent (default) | always | remove (deletes objects too). Nested decisions go too."),
    M("Decisions", "moveDecision", "id, parentBranch | null", 2, "Moves the whole block to nest in another branch (make / undo elif).", "Moving into its own branch"),
    M("Decisions", "addCase", "decisionId, { value, label? }", 2, "Add a switch case (inserted before else).", "Duplicate value"),
    M("Decisions", "editCase", "branchId, { value?, label? }", 2, "Edit a switch case.", "Duplicate value, editing else"),
    M("Decisions", "removeCase", "branchId, { how }", 2, "Delete a switch case.", "Deleting else"),
    M("Decisions", "moveCase", "branchId, index", 2, "Reorder a switch case.", "Moving else"),
    M("Decisions", "renameBranch", "id, label", 2, "Branch name.", "Empty"),
    M("Decisions", "setBranch", "ids, branchId | null", 2, "Moves points / links / shapes. R# rotation group / A# Array = the whole group. null = always occurs. Returns warnings (branchRisks).", "Missing id / branch"),
    M("Variables", "addVariable", "{ name, kind?, unit?, expr, rules?: [{ when, value, warn?, error? }], note?, index? }", 1, "Variable (rules = if / elif, first true wins). kind: \"bool\" = condition only.", "Duplicate / reserved name, expression type, cycles, unknown {name} in text, missing CorridorError"),
    M("Variables", "editVariable", "name, { … }", 2, "Edit a variable (same fields).", "As addVariable"),
    M("Variables", "renameVariable", "old, name", 2, "Expressions and warning text follow.", "Duplicate name"),
    M("Variables", "removeVariable", "name", 1, "Delete a variable.", "Still in use"),
    M("Variables", "moveVariable", "name, index", 2, "Reorder a variable."),
    M("Variables", "variableUses", "name", 1, "Where a variable is used.", "", false),
    M("Parameters", "addParam", "{ name, kind?, default, displayName?, unit?, positive?, min?, max? }", 1, "Add a parameter. kind: double (default) | long. unit: number | slope | length | percent.", "Bad / duplicate name, non-numeric default, min > max, unknown unit"),
    M("Parameters", "editParam", "name, { name?, kind?, default?, displayName?, unit?, positive?, min?, max? }", 2, "Edit a parameter. Renaming updates every expression.", "As addParam"),
    M("Parameters", "removeParam", "name", 1, "Delete a parameter.", "Still used by expressions (lists them), Side parameter"),
    M("Parameters", "setParamBounds", "name, { positive, min, max }", 2, "Parameter limits."),
    M("Parameters", "setParamInfo", "name, { description?, options?: [{ value, label }] }", 2, "Description and options (a list in Civil 3D, long parameters only) for the .atc. Empty description / null options remove them. Warns when the default is not an option.", "Missing parameter, options on a double, duplicate value / label"),
    M("Parameters", "setParamUnit", "name, unit", 2, "Parameter value type."),
    M("Objects", "addPoint", "def, codes?, { aux?, branch? }", 3, "Add a point. def.type: delta, polar, slopeLength, slopeToSurface, onSurface, between, intersect, offset, alongLine, extendToGround, firstOf, external (fields: catalog pointTypes). Returns the id in result.", "Unknown type, missing field / point, bad expression"),
    M("Objects", "editPoint", "id, patch", 2, "Merge fields into a point definition (a different type replaces it).", "As addPoint, circular reference, origin / tangent / lastOf"),
    M("Objects", "setCodes", "ids, codes", 2, "Replace the codes of points / links / shapes.", "Missing id"),
    M("Objects", "setAuxiliary", "ids, on, { cascade? }", 3, "Make points / links auxiliary or real. cascade accepts the side effects the UI asks about.", "Side effects without cascade, shape id"),
    M("Objects", "removeObjects", "ids", 1, "Delete objects and what depends on them (listed in warnings).", "Missing id, origin"),
    M("Objects", "addLink", "a, b, { type?, codes?, aux?, optional?, branch?, target?, via?, radius?, sweep?, large?, seg? }", 3, "Add a link. type: straight (default) | followSurface | arc3 (via) | arcR (radius, sweep cw | ccw, large).", "Same point twice, missing point, real link on an auxiliary point"),
    M("Objects", "editLink", "id, patch", 2, "Edit link fields: codes, codesGround, codesLine, optional, target, radius, sweep, large, seg, side, refLink, refLevel.", "Other fields, bad expression"),
    M("Objects", "addFillet", "link1, link2, radius, { aux? }", 4, "Fillet at the corner of 2 straight links.", "Not straight / not joined"),
    M("Objects", "addShape", "linkIds, codes?, { branch? }", 3, "Add a shape from links in order around it.", "Fewer than 3 links, auxiliary link"),
    M("Objects", "addPolygon", "pointIds, { codes?, linkCodes? }", 2, "Free polygon: links around the points + a shape. Returns links, shape.", "Fewer than 3 points, auxiliary point"),
    M("Objects", "addRegularPolygon", "{ center, n, radius, angle?, mode?, aux?, codes? }", 1, "Regular polygon, n 3–24. mode: inscribed | to edge midpoint.", "Bad n, missing centre"),
    M("Objects", "addRotateGroup", "ids, pivot, angle", 3, "Rotation group (angle may be an expression). Points that cannot rotate are listed in warnings.", "Nothing can rotate"),
    M("Objects", "moveObjects", "ids, { dx, dy, convert? }", 2, "Move by dx, dy (right +, up +, Side = Right frame), keeping point meanings.", "Blocked points without convert"),
    M("Objects", "copyObjects", "ids, { dx, dy, convert? }", 2, "Copy, then move the copy. Returns the new points, links, shapes, map.", "Blocked points without convert"),
    M("Display", "setOverride", "id, { link | shape | point: { field: value } }", 2, "Web-only style of one point / link / shape, merged field by field over the style of its code (like an object not using ByLayer). link: color, linetype solid | dashed | center | hidden, weight mm. shape: fill, alpha, hatch (SOLID, ANSI31, ANSI37, AR-CONC, EARTH, GRAVEL, NONE or { pattern, scale, angle, color }). point: marker square | circle | cross | triangle | none, color, size. null removes one field. Never reaches the generated C#.", "Missing id, field of another kind, bad value"),
    M("Display", "clearOverride", "id, kind?", 2, "Back to ByCode: removes the override of the object (or only its kind).", "Missing id, wrong kind"),
    M("Display", "addDim", "{ kind, a, b, offset?, label?, decimals?, prefix?, suffix?, arrow?, size?, textAt? }", 1, "Web-only dimension between two points (ids, never coordinates). kind: h | v | aligned. offset = distance of the dimension line from the middle of the two points (Side = Right frame: h up +, v outward +, aligned left of a -> b). The value is always measured from the two points. label: \"auto\" (default: shows the parameter when one delta / slopeLength / polar definition joins the two points with exactly that name) | a parameter name | null (number only). Optional (missing = the Format default of the style file): decimals 0-6, prefix / suffix (text before / after the value, at most 20 characters), arrow tick | arrow | dot, size (text px 6-48), textAt (text position along the line, 0-1, default 0.5). Returns the id (D1 …, never reused: display.seq). Never reaches the generated C#.", "Bad kind, missing point, same point twice, bad offset / label / decimals / prefix / suffix / arrow / size / textAt"),
    M("Display", "addSlopeLabel", "{ link, format?, decimals?, size?, at? }", 1, "Web-only slope label on a straight link, computed from the link. format: ratio (default, 1:2.00 = V:H) | ratioHV (0.50:1 = H:V) | percent (5.0%) | degrees (26.6°) | auto (1:x when steeper than 5 %, else %). Optional: decimals 0-6 (default ratio 2, percent 1, degrees 1), size (text px 6-48), at (position along the link 0-1, default 0.5). Returns the id (G1 …, never reused).", "Missing / not straight link, bad format / decimals / size / at"),
    M("Display", "addNote", "{ text, at: { point, dx?, dy? } | { x, y }, leader?, size?, arrow? }", 1, "Web-only Text / Leader: anchored at point + (dx, dy), or floating at { x, y } (drawing units from the origin; both in the Side = Right frame; Side Left mirrors the position, never the text; a floating text follows nothing). Text may hold {expression} (same as number fields: {Hcrest}, {Wcrest*2}), shown with its current value; an unknown name or bad expression shows {?}; a line break in text = a new line. leader: true = an arrow to the anchor point (anchored only), a point id = to that point (follows it), { x, y } = a free tip that stays, false / null (default) = none. Optional: size (text px 6-48), arrow tick | arrow | dot (missing = Format default). Returns the id (N1 …, never reused). Never reaches the generated C#.", "Empty text, missing point, bad at / dx / dy / leader / size / arrow"),
    M("Display", "addAngle", "{ a, v, b, r?, decimals?, size? }", 1, "Web-only angle at the vertex v between v -> a and v -> b (three different point ids), 0-180 degrees (the smaller side), shown as an arc with the text 33.7°. Optional: r (arc radius, screen px 8-200, default 24), decimals 0-6 (default 1), size (text px 6-48). Returns the id (A1 …, never reused). Never reaches the generated C#.", "Missing point, same point twice, bad r / decimals / size"),
    M("Display", "addRadius", "{ link, decimals?, prefix?, size?, at? }", 1, "Web-only radius label on an arc link (arc3, arcR, fillet): text prefix + radius, e.g. R 1.25. Optional: decimals 0-6 (missing = the Format default), prefix (default \"R \", \"\" = none, at most 20 characters), size (text px 6-48), at (position along the arc 0-1, default 0.5). Hidden while the link is not an arc (bad radius). Returns the id (R1 …, never reused).", "Missing / not an arc link, bad decimals / prefix / size / at"),
    M("Display", "addLevel", "{ point, dx?, dy?, decimals?, prefix?, size? }", 1, "Web-only level label of a point: its Y (subassembly frame, the same for both sides) with a level triangle, e.g. EL -1.25. Text at point + (dx, dy) (drawing units, Side = Right frame, default 0, 0). Optional: decimals 0-6 (missing = the Format default), prefix (default \"EL \", \"\" = none, at most 20 characters), size (text px 6-48). Returns the id (E1 …, never reused).", "Missing point, bad dx / dy / decimals / prefix / size"),
    M("Display", "updateAnnotation", "id, { … }", 2, "Change fields of a dimension (kind, a, b, offset, label, decimals, prefix, suffix, arrow, size, textAt), a slope label (link, format, decimals, size, at), a note (text, at, leader, size, arrow), an angle (a, v, b, r, decimals, size), a radius label (link, decimals, prefix, size, at) or a level (point, dx, dy, decimals, prefix, size). null for an optional field removes it (back to the Format default). Note at: { x, y } = floating, { point, … } = anchored, { dx } / { dy } / { x } / { y } alone are merged (moves the text only). Dragging a dimension line changes offset only.", "Missing id, field of another kind, bad value"),
    M("Display", "removeAnnotation", "ids", 1, "Delete dimensions / slope labels / notes / angles / radius labels / levels. Deleting a point / link (removeObjects) also deletes the annotations bound to it (listed in warnings); a note whose leader point goes keeps its text without the leader.", "Missing id"),
    M("Tools", "addCutFill", "{ hinge, cut, fill, params, dir, … }", 1, "Daylight Cut/Fill. cut / fill = number x of 1:x, or text like a slope field: 1:1.5, 0.667, 2%, parameter name, expression.", "As the tool"),
    M("Tools", "addIntersect", "link1, link2, { trim, keep1, keep2, aux }", 3, "Intersect two straight links.", "Parallel, not straight"),
    M("Tools", "addOffset", "linkId, dist, side, { aux }", 4, "Parallel line: 2 points + link.", "Not straight, bad expression"),
    M("Tools", "addOffsetSet", "links, { distance, side?, inside?, join?, linkCode?, pointCode?, aux? }", 2, "Offset Edges: parallel lines along the chosen straight links, kept associative (they follow the sources and the distance). Links joined end to end form chains (open, or closed = no free ends); side 1 = left / -1 = right of each chain's direction (Side = Right frame); inside: true / false for closed chains (stored counter-clockwise, so inside = left). join: miter (default; parallel corners or a miter farther than 10 x distance fall back to none + warning) | none. No codes by default (a dashed look needs a link code: Style by code). Returns the set id O1 ..., points, links, skipped.", "Branching selection, nothing straight, distance 0, bad expression"),
    M("Tools", "updateOffsetSet", "id, { distance?, side?, join?, linkCode?, pointCode?, aux?, free?: [corner keys], edges?: [{ link, distance?, extStart?, extEnd? }] }", 2, "Change a set; the ids of its lines stay. Per edge: distance (empty = the set's), extStart / extEnd = extend (+) or shorten (-) a free end (chain ends, freed corners, or every end with join none) along the line. free = the whole list of corners that are not joined although join is miter (keys \"L2>L3\" = end of L2 / start of L3; a closed loop opens there).", "Missing set / edge / corner, distance 0, bad expression"),
    M("Tools", "setOffsetCorner", "id, corner, \"joined\" | \"free\"", 2, "One corner of an Offset Set: joined (miter) or free. A free corner gives both neighbouring line ends their own extStart / extEnd; freeing every corner = join none.", "Missing set / corner"),
    M("Tools", "detachOffsetSet", "id", 1, "Remove the set record; its points and links stay as ordinary offset / intersect / alongLine objects.", "Missing set"),
    M("Tools", "removeOffsetSet", "id", 1, "Delete the set and its lines.", "Missing set"),
    M("Tools", "addExtendToGround", "linkId, end, { codes, pointCodes, maxDistance, rewire, target }", 3, "Extend to Surface. Returns tip (real end), link.", "Not straight"),
    M("Tools", "addFollowClipped", "from, to, { refLink | refLevel, side, codes, codesGround, codesLine, target, aux }", 3, "Clipped Surface Link. Returns link.", "Missing reference"),
    M("Arrays", "addArray", "sel, { n, dx, dy, join, loop? }", 2, "Array or Loop (loop: { n, nMax, nRound }). Returns id.", "See array-loop.md"),
    M("Arrays", "updateArray", "id, { dx, dy, n, nMax, nRound }", 2, "Edit an Array / Loop; n or nMax may rebuild.", "Members referenced from outside"),
    M("Arrays", "rebuildArray", "id, { n, join }", 2, "Rebuild an Array.", "Members referenced from outside"),
    M("Arrays", "setArrayLoop", "id, loop | null", 2, "Loop on / off.", "Invalid N / max / rounding"),
    M("Arrays", "removeArray", "id", 1, "Dissolve an Array (objects stay).", "Missing Array"),
    M("Arrays", "addLastOf", "arrayId, pointId, opts?", 3, "Create a \"last set\" point. Returns the id in result.", "Point not in the original set, missing Array"),
    M("Batch", "applyBatch", "ops", 1, "Run [{ fn, args, as? }] in order, all or nothing. \"${name.path}\" in a string reads an earlier op's result. Failure returns failedOp and the reason.", "Any op's error, unknown fn or reference", false),
    M("Batch", "setClassName", "{ className?, namespace? }", 1, "Rename the C# class and / or namespace (default namespace TestSubassembly). Save (.cs) from the Build dialog renames them in the file too.", "Invalid name, reserved SaDrawing_ prefix"),
    M("Batch", "newSubassembly", "name, { namespace?, sideParam?, targets? }", 2, "New spec. Takes no spec argument; the result is the spec.", "Invalid class name", false),
    M("Reading", "catalog", "", 0, "Functions, point types, link types and key rules.", "", false),
    M("Reading", "describe", "evalResult?", 1, "Short JSON: parameters, conditions (+ current values), decision → branch → object (+ occurs?), always-occurring objects, arrays, risks.", "", false),
    M("Reading", "toText", "evalResult?", 1, "Text view (variables / conditions / arrays / always occurs / if · elif · switch, any depth). With results, appends \"← now\" (in the page language).", "", false),
    M("Reading", "diffText", "before, after", 2, "What changed between two specs, as lines (+ added, - removed, ~ edited).", "", false),
    M("Reading", "nameError", "name", 1, "Check a name.", "", false),
    M("Reading", "freeCondName", "", 0, "Next free condition name.", "", false),
    M("Reading", "guessError", "when", 1, "Guess the CorridorError for a rule condition.", "", false)
  ];
  const catalog = () => ({
    functions: META.filter(m => m.batch).map(m => ({ fn: m.fn, args: m.sig, does: m.desc })),
    pointTypes: Object.fromEntries(Object.entries(POINT_DEFS).map(([k, v]) => [k, v.doc])),
    linkTypes: ["straight", "followSurface", "arc3", "arcR", "fillet (addFillet)", "followClipped (addFollowClipped)"],
    units: Object.keys(Spec.UNITS),
    opFormat: "[{ fn, args, as? }]; \"${name.result}\" in any string reads the result of an earlier op named by as",
    rules: ["Coordinates are in the Side = Right frame; Left is mirrored automatically.", "x outward +, y up +, relative to the origin point P1.", "slope fields are rise / run expressions, down = negative, e.g. -1/SideSlope.", "A real link cannot end on an auxiliary point, except a real end (firstOf / lastOf).", "Define points from parameters and other points, not fixed coordinates."]
  });

  const API = { setClassName, setParamInfo, addCondition, editCondition, renameCondition, removeCondition, addDecision, editDecision, removeDecision, moveDecision,
                addCase, editCase, removeCase, moveCase, renameBranch, setBranch, addVariable, editVariable, renameVariable, removeVariable, moveVariable,
                addCutFill, addIntersect, addOffset, addOffsetSet, updateOffsetSet, setOffsetCorner, detachOffsetSet, removeOffsetSet, addExtendToGround, addFollowClipped, addArray, updateArray, rebuildArray, setArrayLoop, removeArray, addLastOf, setParamBounds, setParamUnit,
                addParam, editParam, removeParam, addPoint: addPointOp, editPoint, setCodes, setAuxiliary, removeObjects, addLink: addLinkOp, editLink, addFillet, addShape: addShapeOp, addPolygon, addRegularPolygon, addRotateGroup, moveObjects, copyObjects, setOverride, clearOverride, addDim, addSlopeLabel, addNote, addAngle, addRadius, addLevel, updateAnnotation, removeAnnotation };

  return { META, catalog, applyBatch, newSubassembly, setClassName, setParamInfo, addParam, editParam, removeParam, addPoint: addPointOp, editPoint, setCodes, setAuxiliary, removeObjects, addLink: addLinkOp, editLink, addFillet, addShape: addShapeOp, addPolygon, addRegularPolygon, addRotateGroup, moveObjects, copyObjects, setOverride, clearOverride, addDim, addSlopeLabel, addNote, addAngle, addRadius, addLevel, updateAnnotation, removeAnnotation,
           RESERVED, nameError, freeCondName, toText, diffText,
           addCondition, editCondition, renameCondition, removeCondition,
           addDecision, editDecision, removeDecision, moveDecision,
           addCase, editCase, removeCase, moveCase, renameBranch, setBranch,
           addVariable, editVariable, renameVariable, removeVariable, moveVariable, variableUses, VAR_ERRORS, guessError,
           addCutFill, addIntersect, addOffset, addOffsetSet, updateOffsetSet, setOffsetCorner, detachOffsetSet, removeOffsetSet, addExtendToGround, addFollowClipped, addArray, updateArray, rebuildArray, setArrayLoop, removeArray, addLastOf, setParamBounds, setParamUnit,
           describe };
})();
if (typeof module !== "undefined") module.exports = { Logic };

// นิพจน์ในช่องตัวเลข / เงื่อนไข (ไวยากรณ์เดียวกับ SA.Engine/Drawing/SpecExpr.cs — แก้ต้องแก้คู่กัน)
//
//   ตัวเลข, ชื่อ parameter, + - * / ( ) และฟังก์ชันคณิต
//     min(a, b, ...)  max(a, b, ...)  abs(x)  sqrt(x)  pow(x, y)  sin(องศา)  cos(องศา)  tan(องศา)  atan(x) -> องศา
//   เงื่อนไข (รอบ 4): > < >= <= == != (== / != มี tolerance EPS) · and or not (&& || !) · true false · if(เงื่อนไข, a, b)
//   ค่าจากเรขาคณิต: P3.x / P3.y (x ในกรอบ Side = Right) · ground(P3) / ground(P3, "Target") · exists(P3) · hasGround()
//
// ลำดับจากต่ำไปสูง: or < and < not < เปรียบเทียบ (ต่อกันไม่ได้) < + - < * / < เครื่องหมายหน้า < .x/.y
// ชนิดของค่า: "num" (ตัวเลข) / "bool" (จริง/เท็จ) — ตรวจตอน parse (typeOf) ไม่แปลงให้เอง
// การคำนวณที่ต้องรู้เรขาคณิต (จุด, ผิวดิน) เรียกผ่าน ctx ที่ผู้เรียกส่งมา (Spec.evaluate) — ไฟล์นี้ไม่รู้จัก spec
// ไฟล์นี้ไม่ใช้ DOM เพื่อให้ node โหลดไปทดสอบได้ (SA.Tests/js)
"use strict";
// round 14: tx() of js/i18n.js (node tests that require this file get it from there; the page and vm tests already have it)
if (typeof tx !== "function" && typeof require === "function") ({ tx: globalThis.tx, tAll: globalThis.tAll } = require("./i18n.js"));
const Expr = (() => {
  // ฟังก์ชัน: จำนวนค่า (เทียบชื่อแบบไม่สนตัวพิมพ์เล็ก/ใหญ่)
  const FUNCS = {
    min:  { min: 1, max: 99 }, max: { min: 1, max: 99 }, abs: { min: 1, max: 1 }, sqrt: { min: 1, max: 1 },
    pow:  { min: 2, max: 2 },  sin: { min: 1, max: 1 },  cos: { min: 1, max: 1 }, tan: { min: 1, max: 1 }, atan: { min: 1, max: 1 },
    floor: { min: 1, max: 1 }, ceil: { min: 1, max: 1 }, round: { min: 1, max: 1 }, count: { min: 1, max: 1 },   // รอบ 5b · count(A1) = จำนวนชุดของ Array · round = ปัดออกจากศูนย์ที่ .5 (= C# AwayFromZero)
    if: { min: 3, max: 3 }, ground: { min: 1, max: 2 }, exists: { min: 1, max: 1 }, hasground: { min: 0, max: 1 }
  };
  // คำสงวน (ตั้งเป็นชื่อ parameter / เงื่อนไขไม่ได้ — ไม่สนตัวพิมพ์)
  const KEYWORDS = new Set(["and", "or", "not", "true", "false"]);
  const EPS = 1e-6;                    // tolerance ของ == / != (เท่ากับ SpecExpr.Eps ฝั่ง C#)
  // ปัดใกล้สุด .5 ออกจากศูนย์ (2.5 → 3 · -2.5 → -3) — ตรงกับ Math.Round(x, MidpointRounding.AwayFromZero) ใน C#
  const roundAway = x => Math.sign(x) * Math.round(Math.abs(x));
  const DEG = Math.PI / 180;
  const CMP = new Set(["<", ">", "<=", ">=", "==", "!="]);
  const TYPE_TH = { num: tx("expr.number"), bool: tx("expr.trueFalse"), str: tx("expr.text") };

  const fail = (at, msg) => { throw new Error(at != null ? tx("expr.at", { msg, v2: at + 1 }) : msg); };

  function tokenize(src){
    const out = [];
    let i = 0;
    while (i < src.length){
      const c = src[i], rest = src.slice(i);
      if (/\s/.test(c)){ i++; continue; }
      const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest);
      if (num){ out.push({ t: "num", v: parseFloat(num[0]), at: i }); i += num[0].length; continue; }
      const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
      if (id){ out.push({ t: "id", v: id[0], at: i }); i += id[0].length; continue; }
      const str = /^"([^"]*)"|^'([^']*)'/.exec(rest);
      if (str){ out.push({ t: "str", v: str[1] ?? str[2], at: i }); i += str[0].length; continue; }
      if (c === '"' || c === "'") fail(i, tx("expr.theTextHasNo"));
      const op = /^(<=|>=|==|!=|&&|\|\||[<>!+\-*\/(),.])/.exec(rest);
      if (op){ out.push({ t: op[0], at: i }); i += op[0].length; continue; }
      if (c === "=") fail(i, tx("expr.useTwoToCompare"));
      fail(i, tx("expr.theCharacterCannotBe", { c }));
    }
    return out;
  }

  // AST: num · bool · str · var (ชื่อ) · pt (P3.x) · ref (ชื่อจุดใน ground / exists) · neg · bin (+-*/) · cmp · and · or · not · call
  function parse(src){
    const s = String(src ?? "").trim();
    if (!s) throw new Error(tx("expr.empty"));
    const tk = tokenize(s);
    let p = 0;
    const peek = () => tk[p], take = () => tk[p++];
    const is = t => !!tk[p] && tk[p].t === t;
    const isKw = w => !!tk[p] && tk[p].t === "id" && tk[p].v.toLowerCase() === w;
    const expect = t => { const x = take(); if (!x || x.t !== t) fail(x ? x.at : null, x ? tx("expr.expected", { t }) : tx("expr.missing", { t })); return x; };
    function orE(){
      let a = andE();
      while (isKw("or") || is("||")){ const at = take().at; a = { t: "or", a, b: andE(), at }; }
      return a;
    }
    function andE(){
      let a = notE();
      while (isKw("and") || is("&&")){ const at = take().at; a = { t: "and", a, b: notE(), at }; }
      return a;
    }
    function notE(){
      if (isKw("not") || is("!")){ const at = take().at; return { t: "not", a: notE(), at }; }
      return cmpE();
    }
    function cmpE(){
      const a = sum();
      if (peek() && CMP.has(peek().t)){
        const x = take(), b = sum();
        if (peek() && CMP.has(peek().t)) fail(peek().at, tx("expr.chainedComparisonsAB"));
        return { t: "cmp", op: x.t, a, b, at: x.at };
      }
      return a;
    }
    function sum(){
      let a = term();
      while (is("+") || is("-")){ const x = take(); a = { t: "bin", op: x.t, a, b: term(), at: x.at }; }
      return a;
    }
    function term(){
      let a = unary();
      while (is("*") || is("/")){ const x = take(); a = { t: "bin", op: x.t, a, b: unary(), at: x.at }; }
      return a;
    }
    function unary(){
      if (is("-")){ const at = take().at; return { t: "neg", a: unary(), at }; }
      if (is("+")){ take(); return unary(); }
      return postfix();
    }
    function postfix(){
      const a = atom();
      if (!is(".")) return a;
      const dot = take();
      if (a.t !== "var") fail(dot.at, tx("expr.xYWorkOnly"));
      const ax = take();
      if (!ax || ax.t !== "id" || !/^[xy]$/i.test(ax.v)) fail(ax ? ax.at : null, tx("expr.afterADotThere"));
      return { t: "pt", id: a.n, axis: ax.v.toLowerCase(), at: a.at };
    }
    function atom(){
      const x = take();
      if (!x) fail(null, tx("expr.theExpressionEndsToo"));
      if (x.t === "num") return { t: "num", v: x.v, at: x.at };
      if (x.t === "str") return { t: "str", v: x.v, at: x.at };
      if (x.t === "("){ const e = orE(); expect(")"); return e; }
      if (x.t === "id"){
        const low = x.v.toLowerCase();
        if (low === "true" || low === "false") return { t: "bool", v: low === "true", at: x.at };
        if (KEYWORDS.has(low)) fail(x.at, tx("expr.unexpected", { v: x.v }));
        if (is("(")){
          const def = FUNCS[low];
          if (!def) fail(x.at, tx("expr.noFunction", { v: x.v }));
          take();
          const args = [];
          if (!is(")")){ args.push(orE()); while (is(",")){ take(); args.push(orE()); } }
          expect(")");
          if (args.length < def.min || args.length > def.max)
            fail(x.at, tx("expr.needsValues", { v: x.v, v2: def.min === def.max ? def.min : def.min + "–" + def.max }));
          // ground(P3) / exists(P3): ค่าแรกเป็นชื่อจุด
          if ((low === "ground" || low === "exists")){
            if (args[0].t !== "var") fail(args[0].at, tx("expr.needsAPointName", { v: x.v, v2: x.v }));
            args[0] = { t: "ref", id: args[0].n, at: args[0].at };
          }
          // count(A1): ค่าแรกเป็นชื่อ Array
          if (low === "count"){
            if (args[0].t !== "var") fail(args[0].at, tx("expr.countNeedsAnArray"));
            args[0] = { t: "aref", id: args[0].n, at: args[0].at };
          }
          return { t: "call", f: low, args, at: x.at };
        }
        return { t: "var", n: x.v, at: x.at };
      }
      fail(x.at, tx("expr.unexpected2", { t: x.t }));
    }
    const ast = orE();
    if (p < tk.length) fail(tk[p].at, tx("expr.extraTextAtThe") + (tk[p].t === ")" ? tx("expr.anExtraClosingBracket") : ""));
    return ast;
  }

  // ชื่อ (parameter / เงื่อนไข) ที่ใช้
  function vars(ast, out = new Set()){
    walk(ast, n => { if (n.t === "var") out.add(n.n); });
    return out;
  }
  // จุดที่อ้าง (P3.x, ground(P3), exists(P3)) · strict = ไม่นับ exists(P3) (แค่ถามว่าเกิดไหม ไม่ต้องมีจริง)
  function pointRefs(ast, out = new Set(), strict){
    walk(ast, n => {
      if (n.t === "pt" || (n.t === "ref" && !strict)) out.add(n.id);
      if (strict && n.t === "call" && n.f === "ground") out.add(n.args[0].id);
    });
    return out;
  }
  function walk(n, fn){
    fn(n);
    if (n.a) walk(n.a, fn);
    if (n.b) walk(n.b, fn);
    if (n.args) n.args.forEach(x => walk(x, fn));
  }

  // ชนิดของนิพจน์: "num" | "bool" — sc = { params, points, conds, targets } (Set หรือ null)
  //   points = null -> ช่องนี้อ้างจุดไม่ได้ · targets = null -> ไม่ตรวจชื่อ target
  function typeOf(n, sc){
    const need = (x, want, what) => {
      const t = typeOf(x, sc);
      if (t !== want) fail(x.at, tx("expr.mustBeButGot", { what, v2: TYPE_TH[want], v3: TYPE_TH[t] }));
      return t;
    };
    const point = (id, at) => {
      if (!sc.points) fail(at, tx("expr.thisBoxCannotRefer"));
      if (!sc.points.has(id)) fail(at, tx("expr.noPoint", { id }));
    };
    switch (n.t){
      case "num": return "num";
      case "bool": return "bool";
      case "str": return "str";
      case "var":
        if (sc.conds && sc.conds.has(n.n)) return "bool";
        if (sc.params && sc.params.has(n.n)) return "num";
        if (n.n === "i"){ if (sc.allowI) return "num"; fail(n.at, tx("expr.iSetIndexWorks")); }
        if (sc.points && sc.points.has(n.n)) fail(n.at, tx("expr.isAPointUse", { n: n.n, v2: n.n, v3: n.n, v4: n.n, v5: n.n }));
        fail(n.at, tx("expr.noParameterNamed", { n: n.n }));
      case "pt": point(n.id, n.at); return "num";
      case "ref": point(n.id, n.at); return "ref";
      case "neg": need(n.a, "num", tx("expr.minusSign")); return "num";
      case "bin": need(n.a, "num", tx("expr.leftSideOf", { op: n.op })); need(n.b, "num", tx("expr.rightSideOf", { op: n.op })); return "num";
      case "cmp": {
        if (n.op === "==" || n.op === "!="){
          const a = typeOf(n.a, sc), b = typeOf(n.b, sc);
          if (a === "str" || b === "str") fail(n.at, tx("expr.textCannotBeCompared"));
          if (a !== b) fail(n.at, tx("expr.mustCompareTheSame", { op: n.op, v2: TYPE_TH[a], v3: TYPE_TH[b] }));
          return "bool";
        }
        need(n.a, "num", tx("expr.leftSideOf", { op: n.op })); need(n.b, "num", tx("expr.rightSideOf", { op: n.op })); return "bool";
      }
      case "and": case "or": {
        const w = n.t;
        need(n.a, "bool", tx("expr.leftSideOf2", { w })); need(n.b, "bool", tx("expr.rightSideOf2", { w })); return "bool";
      }
      case "not": need(n.a, "bool", "not"); return "bool";
      case "call": {
        const A = n.args;
        if (n.f === "if"){
          need(A[0], "bool", tx("expr.firstValueOfIf"));
          const a = typeOf(A[1], sc), b = typeOf(A[2], sc);
          if (a !== b || a === "str") fail(n.at, tx("expr.ifValues2And", { v1: TYPE_TH[a], v2: TYPE_TH[b] }));
          return a;
        }
        if (n.f === "ground" || n.f === "exists"){
          typeOf(A[0], sc);
          if (A[1]) target(A[1]);
          return n.f === "ground" ? "num" : "bool";
        }
        if (n.f === "hasground"){ if (A[0]) target(A[0]); return "bool"; }
        if (n.f === "count"){ if (sc.arrays && !sc.arrays.has(A[0].id)) fail(A[0].at, tx("expr.noArray", { v1: A[0].id })); return "num"; }
        A.forEach((x, i) => need(x, "num", tx("expr.valueOf", { v1: i + 1, f: n.f })));
        return "num";
      }
    }
    fail(n.at, tx("expr.invalidExpression"));
    function target(x){
      if (x.t !== "str") fail(x.at, tx("expr.theTargetNameMust"));
      if (sc.targets && !sc.targets.has(x.v)) fail(x.at, tx("expr.noTargetNamed", { v: x.v }));
    }
  }

  // คำนวณ — env = ค่า parameter · ctx (ไม่บังคับ) = { px(id), py(id), ground(id, target), exists(id), hasGround(target), cond(name) }
  function evaluate(ast, env, ctx){
    const ev = n => evaluate(n, env, ctx);
    const need = f => { if (!ctx || !ctx[f]) throw new Error(tx("expr.valuesFromPointsThe")); return ctx[f]; };
    switch (ast.t){
      case "num": case "bool": case "str": return ast.v;
      case "var": {
        if (ast.n in env) return env[ast.n];
        if (ctx && ctx.cond && ctx.isCond && ctx.isCond(ast.n)) return ctx.cond(ast.n);
        throw new Error(tx("expr.noParameterNamed", { n: ast.n }));
      }
      case "pt": return ast.axis === "x" ? need("px")(ast.id) : need("py")(ast.id);
      case "neg": return -ev(ast.a);
      case "bin": {
        const a = ev(ast.a), b = ev(ast.b);
        if (ast.op === "+") return a + b;
        if (ast.op === "-") return a - b;
        if (ast.op === "*") return a * b;
        if (b === 0) throw new Error(tx("expr.divisionByZero"));
        return a / b;
      }
      case "cmp": {
        const a = ev(ast.a), b = ev(ast.b);
        switch (ast.op){
          case "<": return a < b;
          case ">": return a > b;
          case "<=": return a <= b;
          case ">=": return a >= b;
          case "==": return typeof a === "number" ? Math.abs(a - b) <= EPS : a === b;
          case "!=": return typeof a === "number" ? Math.abs(a - b) > EPS : a !== b;
        }
        break;
      }
      case "and": return ev(ast.a) ? !!ev(ast.b) : false;      // ลัดวงจร: ด้านซ้ายเท็จ = ไม่คำนวณด้านขวา
      case "or": return ev(ast.a) ? true : !!ev(ast.b);
      case "not": return !ev(ast.a);
      case "call": {
        const A = ast.args;
        switch (ast.f){
          case "if": return ev(A[0]) ? ev(A[1]) : ev(A[2]);
          case "ground": return need("ground")(A[0].id, A[1] ? A[1].v : null);
          case "exists": return need("exists")(A[0].id);
          case "hasground": return need("hasGround")(A[0] ? A[0].v : null);
          case "count": return need("count")(A[0].id);
        }
        const v = A.map(ev);
        switch (ast.f){
          case "min": return Math.min(...v);
          case "max": return Math.max(...v);
          case "abs": return Math.abs(v[0]);
          case "sqrt": if (v[0] < 0) throw new Error(tx("expr.sqrtOfANegative")); return Math.sqrt(v[0]);
          case "pow": return Math.pow(v[0], v[1]);
          case "sin": return Math.sin(v[0] * DEG);
          case "cos": return Math.cos(v[0] * DEG);
          case "tan": return Math.tan(v[0] * DEG);
          case "atan": return Math.atan(v[0]) / DEG;
          case "floor": return Math.floor(v[0]);
          case "ceil": return Math.ceil(v[0]);
          case "round": return roundAway(v[0]);
        }
      }
    }
    throw new Error(tx("expr.invalidExpression"));
  }

  // ตรวจตอนพิมพ์: { ok, error, ast, type }
  //   names = ชื่อ parameter · opts = { want: "num" | "bool", points: [id], conds: [ชื่อ], targets: [ชื่อ] }
  //   ไม่ส่ง opts.points = ช่องนี้อ้างจุดไม่ได้ · ast คืนให้แม้ชื่อผิด (ใช้หา parameter ที่นิพจน์ใช้)
  function check(src, names, opts = {}){
    let ast;
    try{ ast = parse(src); }catch(e){ return { ok: false, error: e.message }; }
    try{
      const sc = { params: new Set(names || []), points: opts.points ? new Set(opts.points) : null,
                   conds: opts.conds ? new Set(opts.conds) : null, targets: opts.targets ? new Set(opts.targets) : null,
                   arrays: opts.arrays ? new Set(opts.arrays) : null, allowI: !!opts.allowI };   // allowI: ช่อง dx / dy ของ Array (รอบ 5b)
      const type = typeOf(ast, sc), want = opts.want || "num";
      if (type !== want) return { ok: false, error: tx("expr.thisBoxMustBe", { v1: TYPE_TH[want], v2: TYPE_TH[type] || type }), ast, type };
      return { ok: true, ast, type };
    }catch(e){ return { ok: false, error: e.message, ast }; }
  }

  const cache = new Map();
  const astOf = src => {
    const key = String(src ?? "");
    let ast = cache.get(key);
    if (!ast){ ast = parse(key); if (cache.size > 2000) cache.clear(); cache.set(key, ast); }
    return ast;
  };
  // คำนวณจากข้อความ (cache AST ไว้) ต้องได้ตัวเลข — โยน Error ถ้าผิด
  function value(src, env, ctx){
    const v = evaluate(astOf(src), env, ctx);
    if (typeof v !== "number") throw new Error(tx("expr.isNotANumber", { src, v2: typeof v === "boolean" ? tx("expr.trueFalse") : tx("expr.text") }));
    if (!isFinite(v)) throw new Error(tx("expr.theResultOfIs", { src }));
    return v;
  }
  // คำนวณเงื่อนไข ต้องได้ จริง/เท็จ
  function test(src, env, ctx){
    const v = evaluate(astOf(src), env, ctx);
    if (typeof v !== "boolean") throw new Error(tx("expr.isNotACondition", { src }));
    return v;
  }
  // จุดที่ข้อความนิพจน์อ้าง (parse ไม่ได้ = ไม่มี)
  function pointRefsOf(src, strict){
    if (src == null || src === "") return [];
    try{ return [...pointRefs(astOf(String(src)), new Set(), strict)]; }catch{ return []; }
  }

  // ตัวเลขเป็นข้อความสั้นๆ สำหรับเก็บใน spec (ปัดทศนิยม 4 ตำแหน่ง)
  const num = v => { const r = Math.round(v * 1e4) / 1e4; return String(Object.is(r, -0) ? 0 : r); };

  return { roundAway, parse, vars, pointRefs, pointRefsOf, typeOf, eval: evaluate, check, value, test, num, FUNCS, KEYWORDS, EPS };
})();
if (typeof module !== "undefined") module.exports = Expr;

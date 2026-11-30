// DrawingSpec: สิ่งที่ผู้ใช้วาดใน subassembly หนึ่งตัว เก็บเป็น "ความหมาย" ไม่ใช่แค่พิกัด
// (เช่น จุดที่วาดด้วย slope 1:2 ยาว Width เก็บเป็น { type: "slopeLength", from: "P2", slope: "-1/2", length: "Width" })
// แล้วคำนวณพิกัดใหม่ทุกครั้งที่ parameter หรือเส้น surface เปลี่ยน
//
// ระบบพิกัด: offset (ขวา +) / elevation (ขึ้น +) เทียบ origin ของ subassembly แบบเดียวกับ Points.Add
// spec เขียนไว้สำหรับ Side = Right; ฝั่งซ้าย (side.param = 1) กลับเครื่องหมายระยะแนวราบทั้งหมด (F = -1)
// slope = ระดับที่เปลี่ยน / ระยะราบที่เดินไปทาง dir (ลง = ลบ) — ระบบเดียวกับ CorridorState.IntersectSurface
//
// ชนิดจุด (def.type):
//   origin                                     จุด origin (0, 0)
//   delta          from, dx, dy                ห่างจากจุด from (ไม่มี from = origin)
//   polar          from, length, angle         ห่าง length ทำมุม angle (องศา ทวนเข็มจาก +x บนจอ, กรอบ Side = Right)
//   slopeLength   from, slope, length, dir, measure   ลาด slope ไปทาง dir ยาว length
//                                              (measure: along = ตามแนวลาด, dx = ระยะราบ, dy = ระยะดิ่ง)
//   slopeToSurface from, slope, dir, target, maxDistance, layoutLength   ลาดจนชนดิน (daylight)
//   onSurface      from, dx, target            บนผิวดินที่ระยะ dx จากจุด from
//   between        a, b, t                     บนเส้น a-b ที่สัดส่วน t (0.5 = กึ่งกลาง)
//   intersect      a1, a2, b1, b2              จุดตัดของเส้น a1-a2 กับเส้น b1-b2 (ต่อเส้นออกไปได้)
//   offset         a, b, end, dist, side       ปลาย end ("a" | "b") ของเส้น a-b เลื่อนตั้งฉากไป dist (side 1 = ซ้ายของทิศ a→b ในกรอบ Side = Right, -1 = ขวา)
//                                              (2 จุด offset ของปลายทั้งสอง = เส้นขนาน แบบ OFFSET ของ AutoCAD)
//   alongLine      from, toward, dist, clamp    (round 17) on line toward→from at signed distance dist from "from": + = beyond from (away from toward),
//                                              - = back towards toward · clamp = a shortening longer than the line stops at toward + warning
//   extendToGround from, along, target, maxDistance   Extend to Surface: ต่อเส้น along→from เลย from ออกไป (ทิศเดิม) จนชนดิน
//                                              เฉพาะเมื่อปลาย from ลอยเหนือดิน · ไม่ลอย / ไม่มีดิน = ไม่เกิด (เงียบ แบบกิ่งที่ไม่เกิด: off = GROUND_OFF)
//                                              · ไม่ชนดินภายใน maxDistance (ระยะราบ) = เตือน + หาไม่ได้
//   external       code                        จุดจากโค้ดเดิมของผู้ใช้ หาด้วย point code
//   tangent        corner, toward, other, radius   จุดสัมผัสของ Fillet: บนเส้น corner→toward ห่าง radius / tan(α/2)
//                                              (α = มุมระหว่างเส้น corner→toward กับ corner→other · ขนานกัน / รัศมีใหญ่เกินเส้น = เตือน + ใช้มุมแหลมเดิม)
// ชนิด link: เส้นตรง { points: [a, b] } / วิ่งตามผิวดิน { type: "followSurface", from, to, target }
//   Clipped Surface Link { type: "followClipped", from, to, target, refLink | refLevel, side, codes, codesGround, codesLine }
//     ตามผิวดินจาก from ถึง to แต่ไม่สูงกว่า (side "below") / ไม่ต่ำกว่า ("above") เส้นอ้างอิง: link เส้นตรง refLink (ต่อออกไปได้)
//     หรือระดับคงที่ refLevel (นิพจน์ เทียบ origin) · แบบ BuildBottom ของ base_rock-pitching.cs: เพิ่มจุดที่ดินตัดเส้น, ตัดจุดซ้ำ (< 0.0001 m)
//     และจุดกลางของช่วงบนเส้น · ช่วงที่ปลายทั้งสองอยู่บนเส้น = codes + codesLine · นอกนั้น = codes + codesGround
//     ไม่มีดิน (Layout / ไม่มี target = เตือนแบบวิ่งตามผิวดิน) / เส้นอ้างอิงแนวดิ่ง / ดินผิดพลาด = เส้นตรง from→to + codes + codesLine
//     ใน C# = หลาย link (Link[] แบบเส้นโค้ง) — ผล evaluate: { path, segCodes }
//   optional: true = ใน shape ถ้า link นี้วาดไม่ได้ / ไม่เกิด ให้ข้ามไป (link ต่อของ Extend to Surface — shape เดียวปิดได้ทั้งตอนต่อ / ไม่ต่อ)
//   ปลายเป็น "ปลายจริง" (จุด firstOf ที่เป็น auxiliary) = ใช้จุดแรกในรายการที่เกิด (C#: ตัวแปร Point ของจุดนั้น)
//     ต่อได้เมื่อจุดในรายการเป็นจุดจริงทั้งหมด (มีจุด auxiliary = ข้าม + เตือน แบบปลาย auxiliary)
//   เส้นโค้ง (1 link ใน spec = หลายท่อนตรงในโค้ดที่สร้าง เพราะ link ใน Civil 3D เป็นเส้นตรงเท่านั้น):
//   arc3   { from, via, to, seg }                    ผ่าน 3 จุด (เรียงเส้นตรง = เตือน + เส้นตรง)
//   arcR   { from, to, radius, sweep, large, seg }   เริ่ม-ปลาย-รัศมี · sweep "ccw" | "cw" ในกรอบ Side = Right · large = ทางยาว (> 180°)
//                                                     (รัศมี < ครึ่งคอร์ด = เตือน + เส้นตรง)
//   fillet { from, to, corner, radius, seg }         โค้งสัมผัส 2 เส้นที่มุม corner (from / to = จุด tangent)
//   seg = { by: "chord" | "count", value }  ท่อนยาว (ตามโค้ง) ไม่เกิน value m หรือจำนวนท่อน · จำกัด 2–180 ท่อน (ไม่มี = chord 0.05)
//
// Auxiliary (ช่วยสร้าง) แบบ SAC: auxiliary: true บน point / link — คำนวณ / อ้างอิง / snap ได้ แต่ไม่ส่งออกไป Civil 3D
//   (โค้ด C# ไม่ Points.Add / Links.Add) · link จริงที่ปลายเป็นจุด auxiliary = ข้าม + เตือน · shape ใช้ link auxiliary ไม่ได้ (ข้าม + เตือน)
//   spec รุ่นก่อนใช้ construction: true บนจุด = auxiliary (normalize แปลงให้ตอนโหลด · ตัวอ่านทุกตัวใช้ isAux รองรับทั้งสองแบบ)
//
// กลุ่มหมุน (Rotate): spec.rotations = [{ id: "R1", pivot, angle, points }]
//   จุดในกลุ่มคำนวณตาม def เดิมในกรอบที่ยังไม่หมุน ("raw" — สมาชิกอ้างสมาชิกกลุ่มเดียวกันใช้ค่า raw) แล้วหมุนรอบ pivot ด้วย F × angle
//   (angle = องศา ทวนเข็ม + ในกรอบ Side = Right) · จุดนอกกลุ่มที่อ้างสมาชิกเห็นพิกัดที่หมุนแล้ว
//   ยกเว้นจุดที่ pivot อ้างถึง (ทางอ้อมด้วย) เห็นค่า raw — ตรงกับลำดับในโค้ด C# (คำนวณก่อนบรรทัด Rotate)
//   1 จุดอยู่ได้กลุ่มเดียว · pivot ไม่อยู่ในกลุ่มตัวเอง
//
// นิพจน์ (ดู expr.js) อ้างจุดได้: P3.x (กรอบ Side = Right) / P3.y / ground(P3) / exists(P3) — จุดที่อ้างนับเป็นการพึ่งพา (refs)
// Logic (เงื่อนไข / กิ่ง) ของรอบ 4: โครงข้อมูลดู docs/prompts/prompt-4-design.md
// ไฟล์นี้ไม่ใช้ DOM เพื่อให้ node โหลดไปทดสอบได้ (SA.Tests/js)
"use strict";
// round 14: tx() of js/i18n.js (node tests that require this file get it from there; the page and vm tests already have it)
if (typeof tx !== "function" && typeof require === "function") ({ tx: globalThis.tx, tAll: globalThis.tAll } = require("./i18n.js"));
const Spec = (() => {
  const POINT_TYPES = {
    origin: "Origin", delta: tx("spec.offsetFromAPoint"), polar: tx("spec.distanceAnglePolar"), slopeLength: tx("spec.slopeLength"), slopeToSurface: tx("spec.slopeToSurface"),
    onSurface: tx("spec.onTheSurface"), between: tx("spec.onTheLineBetween"), intersect: tx("spec.intersectionOf2Lines"), offset: tx("spec.offsetParallelLine"), alongLine: tx("spec.alongLine"),
    extendToGround: tx("spec.downToTheSurface"), external: tx("spec.pointFromTheOriginal"),
    tangent: tx("spec.tangentPointFillet"), firstOf: tx("spec.firstPointMadeAfter"), lastOf: tx("spec.pointOfTheLast")
  };
  const LINK_TYPES = { straight: tx("spec.straightLine"), followSurface: tx("spec.followsTheSurface"), followClipped: tx("spec.followsTheSurfaceNot"), arc3: tx("spec.arcThrough3Points"), arcR: tx("spec.arcStartEndRadius"), fillet: tx("spec.filletArc") };
  const ARC_TYPES = ["arc3", "arcR", "fillet"];
  const isArc = l => ARC_TYPES.includes(l.type);
  const SEG_DEFAULT = { by: "chord", value: "0.05" };
  const SEG_MIN = 2, SEG_MAX = 180;
  const MEASURES = { along: tx("spec.alongTheSlope"), dx: tx("spec.horizontalDistance"), dy: tx("spec.verticalDistance") };
  // off ของจุดต่อลงถึงดินที่ไม่ต้องต่อ (ปลายไม่ลอย / ไม่มีดิน) — ไม่ใช่ id กิ่ง
  const GROUND_OFF = "~ground";

  function newSpec(className){
    return {
      version: 1, className, namespace: "TestSubassembly",
      params: [{ name: "Side", kind: "long", default: 0, displayName: "Side", min: null, max: null }],
      targets: [{ name: "TargetSurface", type: "Surface", displayName: "Target Surface" }],
      points: [{ id: "P1", codes: [], def: { type: "origin" } }],
      links: [], shapes: [],
      side: { param: "Side", mirror: true }
    };
  }
  // ไฟล์ที่เขียนเอง (import): parameter / target / Side ใช้ของไฟล์เดิม ส่วนที่วาดเพิ่มเริ่มว่าง
  function specForImported(className, codeParams){
    const side = (codeParams || []).find(p => /^side$/i.test(p.name) && p.kind === "long");
    return { version: 1, className, namespace: null, params: [], targets: [], points: [], links: [], shapes: [],
             side: side ? { param: side.name, mirror: true } : null, imported: true };
  }

  // ---------- โครงสร้าง ----------
  // จุดที่ def อ้างถึง: ช่องอ้างจุด (from, a, b, ...) + จุดในนิพจน์ (P3.x, ground(P3), exists(P3)) — ต้องคำนวณก่อน / ลบแล้วจุดนี้หาย
  const REF_KEYS = ["from", "a", "b", "a1", "a2", "b1", "b2", "corner", "toward", "other", "along"];
  const refs = def => {
    const r = REF_KEYS.map(k => def[k]).filter(Boolean);
    if (def.type === "firstOf" || def.type === "lastOf") for (const id of def.points || []) if (id && !r.includes(id)) r.push(id);
    for (const k of EXPR_FIELDS[def.type] || []) for (const id of Expr.pointRefsOf(def[k])) if (!r.includes(id)) r.push(id);
    return r;
  };
  const linkEnds = l => l.points ? l.points : [l.from, l.to];
  // จุดทั้งหมดที่ link ใช้ (ปลาย + จุดผ่านของ arc3 + มุมของ fillet) — ลบจุดเหล่านี้ = link หาย · Move ย้ายไปด้วย
  const linkRefs = l => linkEnds(l).concat([l.via, l.corner].filter(Boolean));
  const byId = (list, id) => list.find(o => o.id === id) || null;
  const isAux = o => !!(o && (o.auxiliary || o.construction));
  const isAuxPoint = (spec, id) => isAux(byId(spec.points, id));
  // "ปลายจริง": จุด firstOf ที่เป็น auxiliary — เป็นปลาย link จริงได้ (ใช้จุดแรกในรายการที่เกิด)
  const isAlias = (spec, id) => { const p = byId(spec.points, id); return !!p && (p.def.type === "firstOf" || p.def.type === "lastOf") && isAux(p); };
  // ปลาย link จริงที่ใช้ไม่ได้เพราะเป็น auxiliary: จุด aux ทั่วไป / ปลายจริงที่มีจุด aux ในรายการ — คืน id ของปลายนั้น หรือ null
  function auxEnd(spec, id, seen){
    const p = byId(spec.points, id);
    if (!p) return null;
    if (!isAlias(spec, id)) return isAux(p) ? id : null;
    seen = seen || new Set();
    if (seen.has(id)) return null;
    seen.add(id);
    return (p.def.points || []).some(m => auxEnd(spec, m, seen)) ? id : null;
  }
  // construction (รุ่นก่อน) -> auxiliary — แก้ในที่ คืน spec เดิม (เรียกซ้ำได้)
  //   Max / Min (รอบ 4b ถูกเอาออกในรอบ 4c) -> ตัดทิ้ง จุดใช้ตำแหน่งตามนิยามเดิม · dropped = รายการจุดที่ถูกตัด (ไว้แจ้งผู้ใช้)
  // spec.display (round 10, web only): written only when it holds something, so a spec without annotations / overrides stays as before
  function cleanDisplay(spec){
    const d = spec.display;
    if (!d || typeof d !== "object" || Array.isArray(d)){ if ("display" in spec) delete spec.display; return spec; }
    const ov = d.overrides;
    if (ov && typeof ov === "object" && !Array.isArray(ov)){
      for (const id of Object.keys(ov)){
        const e = ov[id];
        if (!e || typeof e !== "object"){ delete ov[id]; continue; }
        for (const k of Object.keys(e)) if (!e[k] || typeof e[k] !== "object" || !Object.keys(e[k]).length) delete e[k];
        if (!Object.keys(e).length) delete ov[id];
      }
      if (!Object.keys(ov).length) delete d.overrides;
    } else if ("overrides" in d) delete d.overrides;
    for (const k of ["notes", "dims", "slopes", "angles", "radii", "levels"]) if (k in d && (!Array.isArray(d[k]) || !d[k].length)) delete d[k];
    // seq (annotation id high-water mark) is kept once written, so a removed id is never handed out again; a bad one is dropped
    if ("seq" in d && (!d.seq || typeof d.seq !== "object" || Array.isArray(d.seq) || !Object.keys(d.seq).length)) delete d.seq;
    if (!Object.keys(d).length) delete spec.display;
    return spec;
  }
  function normalize(spec, dropped){
    if (!spec) return spec;
    cleanDisplay(spec);
    for (const o of (spec.points || []).concat(spec.links || []))
      if ("construction" in o){ if (o.construction) o.auxiliary = true; delete o.construction; }
    for (const p of spec.points || []) if ("limit" in p){ delete p.limit; if (dropped) dropped.push(p.id); }
    return spec;
  }
  function nextId(spec, prefix){
    const list = prefix === "P" ? spec.points : prefix === "L" ? spec.links : spec.shapes;
    let n = 0;
    for (const o of list){ const m = new RegExp("^" + prefix + "(\\d+)$").exec(o.id); if (m) n = Math.max(n, +m[1]); }
    return prefix + (n + 1);
  }
  // ชื่อที่ใช้ในนิพจน์ได้: parameter ของ spec + parameter ตัวเลขของโค้ดเดิม
  function names(spec, codeParams){
    const s = new Set(spec.params.map(p => p.name));
    for (const p of codeParams || []) if (p.kind === "double" || p.kind === "long") s.add(p.name);
    for (const v of (spec.logic || {}).variables || []) s.add(v.name);          // Variables (รอบ 5) = ตัวเลข ใช้แบบ parameter
    return [...s];
  }
  // ---------- Logic: กิ่ง ----------
  // ค่าของ decision ตรงกับทางออก (กิ่ง) นี้ไหม — if: case true / false · switch: ค่าเท่ากับ case (tolerance เดียวกับ ==), "else" = ไม่ตรงกิ่งอื่นเลย
  function caseMatch(lg, d, b, v){
    if (v === null || v === undefined) return false;
    if (d.kind === "switch"){
      const eq = c => Math.abs(v - Number(c)) <= Expr.EPS;
      if (b.case === "else") return !(lg.branches || []).some(o => o.decision === d.id && o.case !== "else" && eq(o.case));
      return eq(b.case);
    }
    return v === (b.case === true || b.case === "true");
  }
  // ป้ายสั้นของสิ่งที่ทำให้ไม่เกิด (บนรูป / snap): กิ่ง = ชื่อกิ่ง · Loop = "A1 ชุดที่ 3" (รอบ 5b)
  const offLabel = (spec, id) => { const lp = /^(A\d+)#(\d+)$/.exec(id || ""); return lp ? tx("spec.set", { v1: lp[1], v2: +lp[2] + 1 }) : branchLabel(spec, id); };
  const branchLabel = (spec, id) => { const lp = /^(A\d+)#(\d+)$/.exec(id || ""); if (lp) return tx("spec.setLoopMayNot", { v1: lp[1], v2: +lp[2] + 1 }); const b = byId((spec.logic || {}).branches || [], id); return b ? b.label || b.id : id; };
  // กิ่งนี้ + กิ่งแม่ทุกชั้น (กิ่งเกิด = กิ่งเหล่านี้เกิดทั้งหมด)
  function branchChain(spec, id){
    const lg = spec.logic || {}, out = [];
    for (let cur = id; cur && !out.includes(cur); ){
      out.push(cur);
      const b = byId(lg.branches || [], cur), d = b && byId(lg.decisions || [], b.decision);
      cur = d ? d.parent : null;
    }
    return out;
  }
  // object ที่ "อาจหาจุดไม่ได้ในบางกรณี": อ้างจุด (ทางตรง / ทางอ้อม) ที่เกิดเฉพาะกิ่งที่ object นี้ไม่ได้อยู่
  //   exists(P) และรายการของ firstOf ไม่นับ · คืน [{ id, kind, ref, branch }]
  function branchRisks(spec){
    const req = {}, busy = new Set();
    // กิ่งที่จุดต้องเกิดถึงจะหาได้
    function need(id){
      if (req[id]) return req[id];
      const p = byId(spec.points, id);
      if (!p || busy.has(id)) return new Set();
      busy.add(id);
      const s = new Set(p.branch ? branchChain(spec, p.branch) : []);
      if (p.def.type !== "firstOf" && p.def.type !== "lastOf") for (const r of strictRefs(p.def)) for (const b of need(r)) s.add(b);
      busy.delete(id);
      return (req[id] = s);
    }
    const out = [];
    const check = (o, kind, ids) => {
      const mine = new Set(o.branch ? branchChain(spec, o.branch) : []);
      for (const r of ids) for (const b of need(r)) if (!mine.has(b)){ out.push({ id: o.id, kind, ref: r, branch: b }); return; }
    };
    for (const p of spec.points) if (p.def.type !== "firstOf" && p.def.type !== "lastOf") check(p, "point", strictRefs(p.def));
    // Loop (รอบ 5b): ของนอก Array อ้างจุดของชุดที่ 2.. = อาจไม่เกิดถ้า N น้อย (lastOf ของ Array นั้นไม่นับ) · branch = "A1#k"
    for (const g of spec.arrays || []){
      if (!g.loop) continue;
      const mine = new Set([...g.source.points, ...g.source.links, ...g.source.shapes, ...g.members.flatMap(m => [...m.points, ...m.links, ...m.shapes])]);
      const setOf = {}; g.members.forEach((m, i) => { for (const id of m.points) setOf[id] = i + 1; });
      const look = (o, kind, ids) => { if (mine.has(o.id) || out.some(x => x.id === o.id)) return; const r = ids.find(id => setOf[id]); if (r) out.push({ id: o.id, kind, ref: r, branch: `${g.id}#${setOf[r]}` }); };
      for (const p of spec.points) if (!(p.def.type === "lastOf" && p.def.array === g.id) && p.def.type !== "firstOf") look(p, "point", strictRefs(p.def));
      for (const l of spec.links) look(l, "link", linkRefs(l));
    }
    for (const l of spec.links) check(l, "link", linkRefs(l));
    for (const s of spec.shapes){
      const mine = new Set(s.branch ? branchChain(spec, s.branch) : []);
      const l = s.links.map(id => byId(spec.links, id)).find(l => l && l.branch && !mine.has(l.branch));
      if (l) out.push({ id: s.id, kind: "shape", ref: l.id, branch: l.branch });
    }
    return out;
  }
  // จุดที่ต้องมีจริง (ไม่นับ exists(P) ที่แค่ถามว่าเกิดไหม)
  function strictRefs(def){
    const r = REF_KEYS.map(k => def[k]).filter(Boolean);
    for (const k of EXPR_FIELDS[def.type] || []) for (const id of Expr.pointRefsOf(def[k], true)) if (!r.includes(id)) r.push(id);
    return r;
  }

  // ตัวเลือกของ Expr.check สำหรับช่องนิพจน์ของ spec นี้: จุดที่อ้างได้ + target (ไฟล์ import ใช้ target ของโค้ดเดิม = ไม่ตรวจชื่อ)
  //   self = id ของ object ที่ช่องนี้เป็นของ (อ้างตัวเองไม่ได้)
  function exprOpts(spec, self){
    return { points: spec.points.map(p => p.id).filter(id => id !== self), targets: spec.imported ? null : spec.targets.map(t => t.name),
             conds: ((spec.logic && spec.logic.conditions) || []).map(c => c.name), arrays: (spec.arrays || []).map(g => g.id) };
  }
  // ช่องนิพจน์ของ def แต่ละชนิด
  const EXPR_FIELDS = { delta: ["dx", "dy"], polar: ["length", "angle"], slopeLength: ["slope", "length"], slopeToSurface: ["slope", "maxDistance", "layoutLength"],
                        onSurface: ["dx"], between: ["t", "dl"], tangent: ["radius"], offset: ["dist"], alongLine: ["dist"], extendToGround: ["maxDistance"] };
  // ช่องนิพจน์ของ link (seg.value แยกต่างหาก)
  const LINK_EXPR_FIELDS = { arcR: ["radius"], fillet: ["radius"], followClipped: ["refLevel"] };

  // ---------- คำนวณ ----------
  // ctx = { values: {ชื่อ: ค่า}, codeParams: [...], codePoints: [{x, y, codes}] (เทียบ origin),
  //         surface: [{x, y}] เทียบ origin หรือ null (ไม่มี/ไม่ได้กำหนด), extendEnds, layout,
  //         allBranches: ทุกกิ่งเกิด (ใช้วาด "แสดงทุกกรณี" เท่านั้น — ลาดจนชนดินที่ไม่ชน = ยาว layoutLength ไม่ใช่ maxDistance) }
  function evaluate(spec, ctx){
    const issues = [];
    const warn = (obj, msg) => issues.push({ level: "w", obj, msg });

    // parameter: ค่าที่ผู้ใช้ใส่ ไม่มีใช้ default; นอกขอบเขต = ใช้ค่าขอบแทน + เตือน (แบบ Depth < 2 m)
    const env = {};
    for (const p of ctx.codeParams || []){
      if (p.kind !== "double" && p.kind !== "long") continue;
      const v = (ctx.values || {})[p.name];
      env[p.name] = typeof v === "number" ? v : +p.default || 0;
    }
    for (const p of spec.params){
      let v = (ctx.values || {})[p.name];
      v = typeof v === "number" && isFinite(v) ? v : +p.default || 0;
      if (p.kind === "long") v = Math.round(v);
      // ต้องมากกว่า 0 (แบบ base / body_rock-pitching.cs): ≤ 0 = error (Severe) + ใช้ default แทน
      if (p.positive && v <= 0){
        const d = p.kind === "long" ? Math.round(+p.default || 0) : +p.default || 0;
        issues.push({ level: "e", obj: p.name, msg: tx("spec.mustBeMoreThan", { name: p.name, v2: fmtParam(p, v), v3: fmtParam(p, d) }) });
        v = d;
      }
      if (p.min != null && v < p.min){ warn(p.name, tx("spec.isUsedInstead", { name: p.name, v2: fmtParam(p, v), v3: fmtParam(p, p.min), v4: fmtParam(p, p.min) })); v = p.min; }
      if (p.max != null && v > p.max){ warn(p.name, tx("spec.isUsedInstead2", { name: p.name, v2: fmtParam(p, v), v3: fmtParam(p, p.max), v4: fmtParam(p, p.max) })); v = p.max; }
      env[p.name] = v;
    }
    const F = spec.side && spec.side.mirror && env[spec.side.param] === 1 ? -1 : 1;
    const ground = ctx.surface && ctx.surface.length >= 2 && !ctx.layout ? makeGround(ctx.surface, ctx.extendEnds) : null;
    const noTargetMsg = tx("spec.noTargetSurfaceAssigned");
    // นิพจน์ที่อ้างจุด / ผิวดิน: viewer = จุดที่กำลังคำนวณ (กลุ่มหมุน: เห็นค่า raw / ค่าที่หมุนตาม needFrom) · null = link
    //   P3.x = ค่าในกรอบ Side = Right (F × x) · ground(P3) ไม่มีผิวดิน = ระดับของ P3 เอง + เตือน (แบบลาดจนชนดิน) · ตรงกับ CodeGenerator
    const exprCtx = viewer => ({
      px: id => F * needFrom(viewer, id).x,
      py: id => needFrom(viewer, id).y,
      ground: id => {
        const q = needFrom(viewer, id);
        if (ground) return ground.elev(q.x);
        if (!ctx.layout) warn(viewer || id, tx("spec.groundTheElevationOf", { v1: viewer ? viewer + " " : "", id, noTargetMsg, v4: id }));
        return q.y;
      },
      exists: id => { try{ needFrom(viewer, id); return true; }catch{ return false; } },
      hasGround: () => !!ground,
      isCond: name => name in condByName,
      count: id => { const g = byId(spec.arrays || [], id); if (!g) throw new Error(tx("spec.noArray", { id })); return g.loop ? loopN(g) : g.n; },
      cond: name => { const v = cond(name); if (v === null) throw new Error(tx("spec.conditionIsUnknown", { name })); return v; }
    });

    // ---------- Logic (รอบ 4): เงื่อนไข / decision / กิ่ง — ดู docs/prompts/prompt-4-design.md ----------
    //   เงื่อนไข = คำนวณทุกตัวเสมอ (ไม่รู้ค่า = null + เตือน) · decision คำนวณเมื่อกิ่งแม่เกิด · กิ่งเกิด = กิ่งแม่เกิด และค่าตรง case
    //   object ในกิ่งที่ไม่เกิด = { err, off: กิ่ง } (ไม่เตือน) · object ที่อ้างจุดที่ไม่เกิดผ่าน from / a / b ... = ไม่เกิดตาม (ไม่เตือน)
    //   ตรงกับโค้ด C# ที่สร้าง (ฟังก์ชันช่วยคืน null เงียบๆ เมื่อจุดตั้งต้นเป็น null)
    const LG = spec.logic || {}, CONDS = LG.conditions || [], DECS = LG.decisions || [], BRS = LG.branches || [];
    const condByName = {};
    for (const c of CONDS) condByName[c.name] = c;
    const condVal = {}, condBusy = new Set(), decVal = {}, brVal = {}, brBusy = new Set();
    function cond(name){
      if (name in condVal) return condVal[name];
      const c = condByName[name];
      if (condBusy.has(name)) throw new Error(tx("spec.conditionRefersToItself", { name }));
      condBusy.add(name);
      let v = null;
      try{ v = Expr.test(c.expr, env, exprCtx(null)); }
      catch(e){ warn(c.id, tx("spec.condition", { name, message: e.message })); }
      condBusy.delete(name);
      return (condVal[name] = v);
    }
    // ค่าของ decision: if = จริง/เท็จ, switch = ตัวเลข, null = ไม่รู้
    function decision(d){
      if (d.id in decVal) return decVal[d.id];
      const t = String(d.test ?? "").trim();
      let v = null;
      if (d.kind !== "switch" && condByName[t]) v = cond(t);
      else try{ v = d.kind === "switch" ? Expr.value(t, env, exprCtx(null)) : Expr.test(t, env, exprCtx(null)); }
      catch(e){ warn(d.id, `${d.label || d.id}: ${e.message}`); }
      return (decVal[d.id] = v);
    }
    function branchOn(id){
      if (id in brVal) return brVal[id];
      const b = byId(BRS, id), d = b && byId(DECS, b.decision);
      if (!d || brBusy.has(id)) return (brVal[id] = false);           // กิ่ง / decision ที่ไม่มี = ไม่เกิด
      brBusy.add(id);
      let on = !d.parent || branchOn(d.parent);
      if (on) on = caseMatch(LG, d, b, decision(d));
      brBusy.delete(id);
      return (brVal[id] = on);
    }
    // ---------- Array แบบ Loop (รอบ 5b — docs/prompts/prompt-5b-design.md) ----------
    //   N = ปัดเศษค่าของ loop.n (nRound: floor ค่าเริ่ม / ceil / round .5 ออกจากศูนย์) แล้วบีบ 1..nMax · ชุดที่ k (ต้นฉบับ k = 0) เกิดเมื่อ k < N
    //   ⚠ (เว็บ + C#): เกินสูงสุด / น้อยกว่า 1 / หาค่าไม่ได้ · ℹ (เว็บเท่านั้น): ปัดเศษด้วยค่าเริ่มต้น — ตรงกับ LoopN ใน CodeGenerator.cs
    const loopOf = {}, loopVal = {}, loopBusy = new Set();
    for (const g of spec.arrays || []) if (g.loop) (g.members || []).forEach((m, i) => { for (const id of [...m.points, ...m.links, ...m.shapes]) loopOf[id] = { g, k: i + 1 }; });
    const ROUND_TH = { floor: tx("spec.roundDown"), ceil: tx("spec.roundUp"), round: tx("spec.roundToNearest") };
    function loopN(g){
      if (g.id in loopVal) return loopVal[g.id];
      if (loopBusy.has(g.id)){ warn(g.id, tx("spec.arrayTheNumberOf", { id: g.id })); return (loopVal[g.id] = 1); }
      loopBusy.add(g.id);
      const L = g.loop, nMax = Math.round(+L.nMax) || 10, mode = ROUND_TH[L.nRound] ? L.nRound : "floor";
      let raw = null;
      try{ raw = Expr.value(String(L.n), env, exprCtx(null)); if (!isFinite(raw)) raw = null; }catch{ raw = null; }
      let n;
      if (raw === null){ warn(g.id, tx("spec.arrayTheNumberOf", { id: g.id })); n = 1; }
      else {
        const r = mode === "ceil" ? Math.ceil(raw) : mode === "round" ? Expr.roundAway(raw) : Math.floor(raw);
        if (!L.nRound && r !== raw) issues.push({ level: "i", obj: g.id, msg: tx("spec.arrayNSetsRounded", { id: g.id, v2: Expr.num(raw), r }) });
        if (r > nMax){ warn(g.id, tx("spec.arraySetsWantedMore", { id: g.id, r, nMax, v4: nMax })); n = nMax; }
        else if (r < 1){ warn(g.id, tx("spec.arraySetsLessThan", { id: g.id, r })); n = 1; }
        else n = r;
      }
      loopBusy.delete(g.id);
      return (loopVal[g.id] = n);
    }
    const loopOff = o => {
      const l = loopOf[o.id];
      if (!l || ctx.allBranches) return null;
      return l.k < loopN(l.g) ? null : { err: tx("spec.notMadeSet", { id: l.g.id, v2: l.k + 1 }), off: `${l.g.id}#${l.k}` };
    };
    const offOf = o => (o.branch && !ctx.allBranches && !branchOn(o.branch) ? { err: tx("spec.notMadeBranch", { v1: branchLabel(spec, o.branch) }), off: o.branch } : null) || loopOff(o);
    const Xv = (src, what, viewer) => { try{ return Expr.value(src, env, exprCtx(viewer)); }catch(e){ throw new Error(`${what}: ${e.message}`); } };
    const X = (src, what) => Xv(src, what, null);

    // ---------- Variables (รอบ 5 M3) — ค่าที่คำนวณครั้งเดียว ใช้ชื่อในนิพจน์ไหนก็ได้ (แบบ Define Variable ของ SAC) ----------
    //   rules = if / elif ตามลำดับ ตัวแรกที่จริงชนะ (warn = ข้อความเตือน {ชื่อ} = ค่า) · ไม่เข้าข้อไหน = expr
    //   ไม่รู้ค่า (อ้างจุดที่หาไม่ได้ / วนกัน) = เตือน + ทุกนิพจน์ที่ใช้ชื่อนี้หาไม่ได้ · คำนวณทุกตัวเสมอ (เตือนครบ) — ตรงกับ VariableLines ใน CodeGenerator.cs
    const VARS = LG.variables || [], varVal = {}, varBusy = new Set();
    const varWarnText = (t, self) => String(t).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, n) => {
      if (n === self) return m;
      try{ const x = env[n]; return typeof x === "number" ? `${x}` : m; }catch{ return m; }
    });
    function variable(v){
      if (!(v.name in varVal)){
        if (varBusy.has(v.name)) throw new Error(tx("spec.refersToItselfIn", { name: v.name }));
        varBusy.add(v.name);
        let r;
        try{
          const c = exprCtx(null);
          const hit = (v.rules || []).find(rule => Expr.test(rule.when, env, c));
          r = { v: Expr.value(hit ? hit.value : v.expr, env, c) };
          if (hit && hit.warn) warn(v.name, varWarnText(hit.warn, v.name));
        }catch(e){ r = { err: `${v.name}: ${e.message}` }; warn(v.id || v.name, r.err); }   // obj = id (ข้อความเตือนของ rules ใช้ obj = ชื่อ — DrawingTests เทียบเฉพาะแบบหลัง)
        varBusy.delete(v.name);
        varVal[v.name] = r;
      }
      const r = varVal[v.name];
      if (r.err) throw new Error(r.err);
      return r.v;
    }
    // ชื่อ variable ใน env = getter (คำนวณตอนมีนิพจน์ใช้ครั้งแรก) · ไม่ enumerable (กัน spread / JSON ไปเรียกตัวที่ error)
    for (const v of VARS) Object.defineProperty(env, v.name, { get: () => variable(v), enumerable: false, configurable: true });

    // กลุ่มหมุน: จุด -> กลุ่ม · pre[กลุ่ม] = จุดนอกกลุ่มที่ pivot อ้างถึง (ทางอ้อมด้วย) — เห็นสมาชิกเป็นค่า raw
    const groupOf = {}, pre = {};
    for (const g of spec.rotations || []) for (const id of g.points) groupOf[id] = g;
    for (const g of spec.rotations || []){
      const s = pre[g.id] = new Set(), stack = [g.pivot];
      while (stack.length){
        const id = stack.pop();
        if (!id || s.has(id) || groupOf[id] === g) continue;
        s.add(id);
        const p = byId(spec.points, id);
        if (p) stack.push(...refs(p.def));
      }
    }
    const pts = {}, raws = {}, visiting = new Set();
    const memo = (store, key, id, fn) => {
      if (store[id]) return store[id];
      if (visiting.has(key)) return (store[id] = { err: tx("spec.pointRefersToItself", { id }) });
      visiting.add(key);
      let r;
      try{ r = fn(); }
      catch(e){ r = e.off ? { err: e.message, off: e.off } : { err: e.message }; }
      visiting.delete(key);
      return (store[id] = r);
    };
    // ค่าที่ใช้วาด / ที่จุดอื่นเห็น (สมาชิกกลุ่มหมุน = หมุนแล้ว)
    function pt(id){
      const p = byId(spec.points, id);
      if (!p) return (pts[id] = { err: tx("spec.noPoint", { id }) });
      if (!(id in pts)){ const o = offOf(p); if (o) return (pts[id] = o); }
      const g = groupOf[id];
      if (!g) return memo(pts, "f:" + id, id, () => calcPoint(p));
      return memo(pts, "f:" + id, id, () => {
        const q = rawPt(id);
        if (q.err) return q;
        const c = pt(g.pivot);
        if (c.err) throw Object.assign(new Error(tx("spec.skippedBecausePivotCannot", { pivot: g.pivot, id: g.id })), { skip: true });
        return rotatePt(q, c, F * X(g.angle, tx("spec.rotationAngle", { id: g.id })));
      });
    }
    // ค่าก่อนหมุนของสมาชิกกลุ่มหมุน
    function rawPt(id){
      const p = byId(spec.points, id), o = p && !(id in raws) ? offOf(p) : null;
      if (o) return (raws[id] = o);
      return memo(raws, "r:" + id, id, () => calcPoint(p));
    }
    // จุด viewer อ้างจุด id: สมาชิกกลุ่มเดียวกัน / จุดที่ pivot ของกลุ่มนั้นอ้าง = ค่า raw · อื่นๆ = ค่าที่หมุนแล้ว
    function needFrom(viewer, id){
      if (!id) return { x: 0, y: 0 };               // ไม่มี from = origin
      const g = groupOf[id];
      const q = g && (groupOf[viewer] === g || pre[g.id].has(viewer)) ? rawPt(id) : pt(id);
      if (q.off) throw Object.assign(new Error(tx("spec.notMadeBecauseIs", { id })), { skip: true, off: q.off });
      if (q.err) throw Object.assign(new Error(tx("spec.skippedBecausePointCannot", { id })), { skip: true });
      return q;
    }
    const need = id => needFrom(null, id);          // link: เห็นค่าที่หมุนแล้ว
    function calcPoint(p){
      const d = p.def, need = id => needFrom(p.id, id), X = (src, what) => Xv(src, what, p.id);
      switch (d.type){
        case "origin": return { x: 0, y: 0 };
        case "delta": { const f = need(d.from); return { x: f.x + F * X(d.dx, "dx"), y: f.y + X(d.dy, "dy") }; }
        case "slopeLength": {
          const f = need(d.from), s = X(d.slope, "slope"), L = X(d.length, "length"), dir = d.dir === -1 ? -1 : 1;
          let run;
          if (d.measure === "dx") run = L;
          else if (d.measure === "dy"){ if (s === 0) throw new Error(tx("spec.slope0AVertical")); run = Math.abs(L / s); }
          else run = L / Math.sqrt(1 + s * s);
          return { x: f.x + F * dir * run, y: f.y + s * run };
        }
        case "slopeToSurface": {
          const f = need(d.from), s = X(d.slope, "slope"), dir = d.dir === -1 ? -1 : 1;
          const maxD = X(d.maxDistance ?? "50", "maxDistance");
          if (!ground){
            const run = X(d.layoutLength ?? "3", "layoutLength");
            if (!ctx.layout) warn(p.id, tx("spec.slopeToSurfaceDrawn", { id: p.id, noTargetMsg, v3: Expr.num(run) }));
            return { x: f.x + F * dir * run, y: f.y + s * run };
          }
          let hit = null;
          try{ hit = ground.intersect(f.x, f.y, F * dir, s); }catch{ hit = null; }
          if (hit && Math.abs(hit.x - f.x) <= maxD + 1e-9) return hit;
          if (ctx.allBranches){ const run = X(d.layoutLength ?? "3", "layoutLength"); return { x: f.x + F * dir * run, y: f.y + s * run }; }
          warn(p.id, tx("spec.slopeToSurfaceDoes", { id: p.id, v2: Expr.num(maxD), v3: Expr.num(maxD) }));
          return { x: f.x + F * dir * maxD, y: f.y + s * maxD };
        }
        case "onSurface": {
          const f = need(d.from), x = f.x + F * X(d.dx, "dx");
          if (!ground){ if (!ctx.layout) warn(p.id, tx("spec.onTheSurfaceThe", { id: p.id, noTargetMsg })); return { x, y: f.y }; }
          return { x, y: ground.elev(x) };
        }
        case "polar": {
          // มุม (องศา) ทวนเข็มจาก +x บนจอ ในกรอบ Side = Right · ฝั่ง Left กลับแนวราบด้วย F แบบชนิดอื่น
          const f = need(d.from), L = X(d.length, "length"), a = X(d.angle, "angle") * Math.PI / 180;
          return { x: f.x + F * L * Math.cos(a), y: f.y + L * Math.sin(a) };
        }
        case "between": {
          if (d.mode === "dl"){
            // round 17b: distance dl from a toward b (+ toward b, may pass it · − beyond a) — C# = AlongLine(a, b, -dl) (CodeGenerator.cs)
            const a = need(d.a), b = need(d.b), dl = X(d.dl, "dl"), n = Math.hypot(b.x - a.x, b.y - a.y);
            if (n < 1e-9) throw new Error(tx("spec.alongZeroLength", { from: d.a, toward: d.b }));
            return { x: a.x + (b.x - a.x) * dl / n, y: a.y + (b.y - a.y) * dl / n };
          }
          const a = need(d.a), b = need(d.b), t = X(d.t, "t");
          return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
        }
        case "intersect": {
          const a1 = need(d.a1), a2 = need(d.a2), b1 = need(d.b1), b2 = need(d.b2);
          const r = lineX(a1, a2, b1, b2);
          if (!r) throw new Error(tx("spec.theTwoLinesAre"));
          return r;
        }
        case "offset": {
          // ตั้งฉากกับเส้น a→b: side 1 = ซ้ายของทิศ a→b ในกรอบ Side = Right (ฝั่ง Left ภาพกระจก = คูณ F) — ตรงกับ Offset ใน CodeGenerator.cs
          const a = need(d.a), b = need(d.b), dist = X(d.dist, "dist"), dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy);
          if (n < 1e-9) throw new Error(tx("spec.lineHasZeroLength", { a: d.a, b: d.b }));
          const e = d.end === "b" ? b : a, k = F * (d.side === -1 ? -1 : 1) * dist / n;
          return { x: e.x - dy * k, y: e.y + dx * k };
        }
        case "alongLine": {
          // round 17: on line toward→from, signed distance dist from "from" (+ beyond from) — matches AlongLine in CodeGenerator.cs
          const f = need(d.from), t = need(d.toward), dist = X(d.dist, "dist"), dx = f.x - t.x, dy = f.y - t.y, n = Math.hypot(dx, dy);
          if (n < 1e-9) throw new Error(tx("spec.alongZeroLength", { from: d.from, toward: d.toward }));
          let k = dist;
          if (d.clamp && k < -n){ warn(p.id, tx("spec.alongClamped", { id: p.id, toward: d.toward })); k = -n; }
          return { x: f.x + dx * k / n, y: f.y + dy * k / n };
        }
        case "extendToGround": {
          // ต่อเส้น along→from เลย from จนชนดิน — ตรงกับ ExtendToGround ใน CodeGenerator.cs
          const f = need(d.from), a = need(d.along);
          const none = why => Object.assign(new Error(why), { off: GROUND_OFF });
          if (!ground) throw none(tx("spec.notExtendedNoSurface"));
          let gy;
          try{ gy = ground.elev(f.x); }catch(e){ throw new Error(tx("spec.downToTheSurface2", { message: e.message })); }
          if (!(gy < f.y - 1e-9)) throw none(tx("spec.notExtendedEndDoes", { from: d.from }));
          const dx = f.x - a.x, dy = f.y - a.y, maxD = X(d.maxDistance ?? "50", "maxDistance");
          if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) throw new Error(tx("spec.downToTheSurface3", { along: d.along, from: d.from }));
          let hit = null;
          if (Math.abs(dx) < 1e-12){ if (dy < 0) hit = { x: f.x, y: gy }; }
          else { try{ hit = ground.intersect(f.x, f.y, Math.sign(dx), dy / Math.abs(dx)); }catch{ hit = null; } }
          if (!hit || Math.abs(hit.x - f.x) > maxD + 1e-9) throw new Error(tx("spec.downToTheSurface4", { v1: Expr.num(maxD) }));
          return hit;
        }
        case "tangent": {
          const c = need(d.corner), t = need(d.toward), o = need(d.other), R = X(d.radius, "radius");
          const r = tangentPoint(c, t, o, R);
          if (r.warn) warn(p.id, tx("spec.tangentPointTheOriginal", { id: p.id, warn: r.warn }));
          return { x: r.x, y: r.y };
        }
        case "lastOf":                    // จุดของชุดสุดท้ายที่เกิด (รอบ 5b) = จุดแรกที่เกิดในรายการ [ชุดสุดท้าย … ต้นฉบับ] (spec ดูแลรายการให้)
        case "firstOf": {
          // จุดแรกในรายการที่เกิด (ไว้ต่อเรขาคณิตหลังกิ่ง) · ไม่มีสักจุด = หาไม่ได้ + เตือน
          for (const id of d.points || []){ try{ return need(id); }catch{} }
          throw new Error(tx("spec.noneOfThePoints", { v1: (d.points || []).join(", ") || tx("spec.empty") }));
        }
        case "external": {
          const q = (ctx.codePoints || []).find(c => c.codes.includes(d.code));
          if (!q) throw Object.assign(new Error(tx("spec.pointCodeNotFound", { code: d.code })), { skip: true });
          return { x: q.x, y: q.y };
        }
      }
      throw new Error(tx("spec.unknownPointType", { type: d.type }));
    }
    for (const c of CONDS) cond(c.name);               // เงื่อนไขคำนวณทุกตัว (แบบโค้ด C#) แม้ไม่มีใครใช้
    for (const p of spec.points){
      const r = pt(p.id);
      if (r.err && !r.off) warn(p.id, `${p.id}: ${r.err}`);
    }
    for (const g of spec.offsetSets || []) osetNotes(spec, g, pts, issues);     // round 17: web-only notes on Offset Edges sets

    const links = {};
    for (const l of spec.links){
      const lo = offOf(l);
      if (lo){ links[l.id] = lo; continue; }
      const [a, b] = linkEnds(l), A = pts[a], B = pts[b];
      if (!A || !B || A.err || B.err){
        // ปลายไม่เกิดเพราะกิ่ง = link ไม่เกิดตาม (ไม่เตือน) · หาไม่ได้ = เตือน
        const off = [A, B].every(q => q && (!q.err || q.off)) ? (A.off || B.off) : null;
        links[l.id] = off ? { err: tx("spec.notMadeBecauseAn"), off } : { err: tx("spec.skippedBecausePointCannot2", { v1: !A || A.err ? a : b }) };
        if (!off) warn(l.id, `${l.id}: ${links[l.id].err}`);
        continue;
      }
      // link จริงที่ปลายเป็นจุด auxiliary: จุดนั้นไม่อยู่ใน Civil 3D (โค้ด C# ข้าม link นี้ + เตือนแบบเดียวกัน) · link auxiliary ต่อได้ทุกจุด
      // ปลายจริง (firstOf aux) ต่อได้ถ้าจุดในรายการเป็นจุดจริงทั้งหมด (พิกัด = จุดแรกที่เกิดอยู่แล้ว)
      const aux = isAux(l), ae = aux ? null : [a, b].map(id => auxEnd(spec, id)).find(Boolean);
      if (ae){ links[l.id] = { err: tx("spec.endIsAnAuxiliary", { ae }), auxEnd: ae }; warn(l.id, `${l.id}: ${links[l.id].err}`); continue; }
      let path = [A, B], arc = null;
      if (l.type === "followSurface"){
        if (ground) path = [A, ...ground.between(A.x, B.x), B];
        else if (!ctx.layout) warn(l.id, tx("spec.followsTheSurfaceA", { id: l.id, noTargetMsg }));
      }
      else if (l.type === "followClipped"){
        // เส้นอ้างอิง: ปลายของ link เส้นตรง / ระดับคงที่ — หาไม่ได้ = link นี้หาไม่ได้ (ไม่เกิดเพราะกิ่ง = เงียบ)
        let R1, R2;
        try{
          if (l.refLink){
            const rl = byId(spec.links, l.refLink);
            if (!rl || !rl.points || rl.type) throw new Error(tx("spec.referenceLineMustBe", { refLink: l.refLink }));
            R1 = need(rl.points[0]); R2 = need(rl.points[1]);
          } else { const lv = X(l.refLevel ?? "0", tx("spec.referenceElevation")); R1 = { x: 0, y: lv }; R2 = { x: 1, y: lv }; }
        }catch(e){
          links[l.id] = e.off ? { err: e.message, off: e.off } : { err: e.message };
          if (!e.off) warn(l.id, `${l.id}: ${e.message}`);
          continue;
        }
        const r = clipPath(l, A, B, R1, R2, ground, ctx.layout, msg => warn(l.id, tx("spec.followsTheSurfaceNot2", { id: l.id, msg })), noTargetMsg);
        links[l.id] = { path: r.path, segCodes: r.segCodes, segOn: r.segOn };
        if (aux) links[l.id].aux = true;
        continue;
      }
      else if (isArc(l)){
        try{
          const extra = l.type === "arc3" ? need(l.via) : l.type === "fillet" ? need(l.corner) : null;
          const R = l.type === "arc3" ? 0 : X(l.radius, "radius");
          // sweep เก็บในกรอบ Side = Right · ฝั่ง Left ภาพกระจก = ทิศกลับ
          const ccw = l.type === "arcR" ? (l.sweep !== "cw") === (F === 1) : false;
          const g = arcGeom(l.type, A, B, extra, R, ccw, !!l.large);
          if (g.warn) warn(l.id, tx("spec.aStraightLineIs", { id: l.id, v2: LINK_TYPES[l.type], warn: g.warn }));
          else {
            const sg = l.seg || SEG_DEFAULT;
            let v = X(sg.value, tx("spec.arcSegment")), by = sg.by === "count" ? "count" : "chord";
            if (!(v > 0)){ warn(l.id, tx("spec.arcSegmentValueCannot", { id: l.id, v2: Expr.num(v), value: SEG_DEFAULT.value })); v = +SEG_DEFAULT.value; by = "chord"; }
            path = [A, ...arcPoints(g, segCount(by, v, g.r, g.sw)), B]; arc = g;
          }
        }catch(e){
          links[l.id] = { err: e.message }; warn(l.id, `${l.id}: ${e.message}`); continue;
        }
      }
      links[l.id] = arc ? { path, arc } : { path };
      if (aux) links[l.id].aux = true;
    }

    const shapes = {};
    for (const s of spec.shapes){
      const so = offOf(s);
      if (so){ shapes[s.id] = so; continue; }
      // link ที่ไม่เกิด (กิ่งอื่น) ใน shape ที่เกิด = ข้าม + เตือน (โค้ด C# AddShape เตือนแบบเดียวกัน)
      // link optional (ต่อลงถึงดิน) ที่วาดไม่ได้ / ไม่เกิด = ข้ามไปเฉยๆ (C#: Opt)
      const optional = id => { const l = byId(spec.links, id); return !!(l && l.optional && !isAux(l)); };
      const use = s.links.filter(id => !(optional(id) && links[id] && links[id].err));
      const bad = use.find(id => !links[id] || links[id].err);
      if (bad){ shapes[s.id] = { err: tx("spec.skippedBecauseLinkCannot", { bad }) }; warn(s.id, `${s.id}: ${shapes[s.id].err}`); continue; }
      // shape ใน Civil 3D ประกอบจาก link จริงเท่านั้น
      const ax = s.links.find(id => links[id] && links[id].aux);
      if (ax){ shapes[s.id] = { err: tx("spec.auxiliaryLinkCannotBe", { ax }), auxLink: ax }; warn(s.id, `${s.id}: ${shapes[s.id].err}`); continue; }
      // generated C# sorts the links into a closed chain (ChainLinks), then Civil 3D walks them in that order
      const paths = use.map(id => links[id].path);
      const order = chainOrder(paths);
      if (!order) warn(s.id, tx("spec.theLinksDoNot", { id: s.id }));
      const w = walkShape(order ? order.map(i => paths[i]) : paths);
      shapes[s.id] = order ? { poly: w.poly } : { poly: w.poly, broken: true };
    }
    for (const b of BRS) branchOn(b.id);
    // variable ที่ยังไม่มีใครใช้ก็คำนวณ (เตือนครบเหมือน C#) · vars = ค่าตอนนี้ (null = ไม่รู้ค่า)
    const vars = {};
    for (const v of VARS){ try{ vars[v.name] = variable(v); }catch{ vars[v.name] = null; } }
    // Loop ที่ยังไม่มีใครถามก็คำนวณ (เตือนครบเหมือน C#) · loops = N ตอนนี้
    const loops = {};
    for (const g of spec.arrays || []) if (g.loop) loops[g.id] = loopN(g);
    return { pts, links, shapes, issues, flip: F, env, raw: raws, logic: { conds: condVal, decisions: decVal, branches: brVal, vars, loops } };
  }
  // หมุนจุด q รอบ c ด้วยมุม a องศา (ทวนเข็ม +) — ตรงกับ Rotate ใน CodeGenerator.cs
  function rotatePt(q, c, a){
    const r = a * (Math.PI / 180), cs = Math.cos(r), sn = Math.sin(r), dx = q.x - c.x, dy = q.y - c.y;
    return { x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs };
  }

  // ---------- เรขาคณิตของเส้นโค้ง (ต้องตรงกับตัวช่วยใน CodeGenerator.cs ทุกขั้น) ----------
  const TAU = 2 * Math.PI;
  const mod = (a, m) => ((a % m) + m) % m;
  // จุดสัมผัสบนเส้น c→t ของโค้งรัศมี R ที่มุม c (อีกเส้นไปทาง o) · ใช้ไม่ได้ = ตำแหน่งของ c + warn
  function tangentPoint(c, t, o, R){
    const L1 = Math.hypot(t.x - c.x, t.y - c.y), L2 = Math.hypot(o.x - c.x, o.y - c.y);
    if (L1 < 1e-9 || L2 < 1e-9) return { x: c.x, y: c.y, warn: tx("spec.theLineHasZero") };
    const ux = (t.x - c.x) / L1, uy = (t.y - c.y) / L1, vx = (o.x - c.x) / L2, vy = (o.y - c.y) / L2;
    const al = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    if (al < 1e-6 || Math.PI - al < 1e-6) return { x: c.x, y: c.y, warn: tx("spec.theTwoLinesAre2") };
    if (!(R > 0)) return { x: c.x, y: c.y, warn: tx("spec.radiusMustBeMore", { v1: Expr.num(R) }) };
    const d = R / Math.tan(al / 2);
    if (d > L1 + 1e-9 || d > L2 + 1e-9) return { x: c.x, y: c.y, warn: tx("spec.radiusIsTooBig", { v1: Expr.num(R) }) };
    return { x: c.x + ux * d, y: c.y + uy * d };
  }
  // วงกลมของโค้งจาก A ถึง B -> { cx, cy, r, a1 (มุมเริ่ม rad), sw (มุมกวาด rad, + = ทวนเข็ม) } หรือ { warn }
  //   arc3: extra = จุดผ่าน · fillet: extra = จุดมุม (A, B = จุดสัมผัส) · arcR: R, ccw (ทิศบนจอจริง), large
  function arcGeom(type, A, B, extra, R, ccw, large){
    let cx, cy, r, sw, a1;
    if (type === "arc3"){
      const V = extra;
      const d = 2 * (A.x * (V.y - B.y) + V.x * (B.y - A.y) + B.x * (A.y - V.y));
      const size = Math.max(Math.hypot(V.x - A.x, V.y - A.y), Math.hypot(B.x - A.x, B.y - A.y), 1e-9);
      if (Math.abs(d) < 1e-9 * size * size) return { warn: tx("spec.the3PointsAre") };
      const a2 = A.x * A.x + A.y * A.y, v2 = V.x * V.x + V.y * V.y, b2 = B.x * B.x + B.y * B.y;
      cx = (a2 * (V.y - B.y) + v2 * (B.y - A.y) + b2 * (A.y - V.y)) / d;
      cy = (a2 * (B.x - V.x) + v2 * (A.x - B.x) + b2 * (V.x - A.x)) / d;
      r = Math.hypot(A.x - cx, A.y - cy);
      a1 = Math.atan2(A.y - cy, A.x - cx);
      const s2 = mod(Math.atan2(B.y - cy, B.x - cx) - a1, TAU), sv = mod(Math.atan2(V.y - cy, V.x - cx) - a1, TAU);
      sw = sv < s2 ? s2 : s2 - TAU;
      return { cx, cy, r, a1, sw };
    }
    if (type === "arcR"){
      const c = Math.hypot(B.x - A.x, B.y - A.y);
      if (c < 1e-9) return { warn: tx("spec.theStartAndEnd") };
      if (!(R > 0) || R < c / 2 - 1e-9) return { warn: tx("spec.radiusIsLessThan", { v1: Expr.num(R), v2: Expr.num(c / 2) }) };
      const h = Math.sqrt(Math.max(0, R * R - c * c / 4)), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      const nx = -(B.y - A.y) / c, ny = (B.x - A.x) / c;           // ด้านซ้ายของทิศ A→B
      const side = ccw !== large ? 1 : -1;
      cx = mx + side * h * nx; cy = my + side * h * ny; r = R;
      a1 = Math.atan2(A.y - cy, A.x - cx);
      const s = mod(Math.atan2(B.y - cy, B.x - cx) - a1, TAU);
      sw = ccw ? s : s - TAU;
      return { cx, cy, r, a1, sw };
    }
    // fillet: ศูนย์กลางบนเส้นแบ่งครึ่งมุม ห่างมุม R / sin(α/2) · จุดสัมผัสเป็นมุมแหลมเดิม (R ใหญ่เกิน / ขนาน) = เส้นตรง
    const C = extra, L1 = Math.hypot(A.x - C.x, A.y - C.y), L2 = Math.hypot(B.x - C.x, B.y - C.y);
    if (L1 < 1e-9 || L2 < 1e-9) return { warn: tx("spec.theTangentPointIs") };
    if (!(R > 0)) return { warn: tx("spec.radiusMustBeMore", { v1: Expr.num(R) }) };
    const ux = (A.x - C.x) / L1, uy = (A.y - C.y) / L1, vx = (B.x - C.x) / L2, vy = (B.y - C.y) / L2;
    const al = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    if (al < 1e-6 || Math.PI - al < 1e-6) return { warn: tx("spec.theTwoLinesAre2") };
    const bl = Math.hypot(ux + vx, uy + vy), k = R / Math.sin(al / 2);
    cx = C.x + (ux + vx) / bl * k; cy = C.y + (uy + vy) / bl * k; r = R;
    a1 = Math.atan2(A.y - cy, A.x - cx);
    sw = mod(Math.atan2(B.y - cy, B.x - cx) - a1 + Math.PI, TAU) - Math.PI;   // ทางสั้น (< 180°)
    return { cx, cy, r, a1, sw };
  }
  // จำนวนท่อน: chord = ท่อนยาว (วัดตามโค้ง) ไม่เกิน v · count = v ท่อน · จำกัด 2–180
  function segCount(by, v, r, sw){
    const n = by === "count" ? Math.round(v) : Math.ceil(r * Math.abs(sw) / v - 1e-9);
    return Math.max(SEG_MIN, Math.min(SEG_MAX, n));
  }
  // จุดระหว่างทาง (ไม่รวมปลาย) ของโค้ง n ท่อน
  function arcPoints(g, n){
    const out = [];
    for (let i = 1; i < n; i++){ const a = g.a1 + g.sw * i / n; out.push({ x: g.cx + g.r * Math.cos(a), y: g.cy + g.r * Math.sin(a) }); }
    return out;
  }

  const samePt = (p, q) => Math.abs(p.x - q.x) < 1e-7 && Math.abs(p.y - q.y) < 1e-7;

  // Same as ChainLinks in the generated C#: order of the link paths that makes one closed chain,
  // starting from the first link, depth-first with backtracking, links tried in their order · null = not possible
  function chainOrder(paths){
    if (!paths.length) return null;
    const used = paths.map(() => false), order = [0], start = paths[0][0];
    used[0] = true;
    let budget = 100000;
    const from = end => {
      if (order.length === paths.length) return samePt(end, start);
      if (--budget < 0) return false;
      for (let i = 0; i < paths.length; i++){
        if (used[i]) continue;
        const a = paths[i][0], b = paths[i][paths[i].length - 1];
        const next = samePt(a, end) ? b : samePt(b, end) ? a : null;
        if (!next) continue;
        used[i] = true; order.push(i);
        if (from(next)) return true;
        used[i] = false; order.pop();
      }
      return false;
    };
    return from(paths[0][paths[0].length - 1]) ? order : null;
  }

  // Same as Civil 3D (ShapeWalk in the shim): walk the links in the order given · first link keeps its direction,
  // a link touching the current end is turned around if needed, a link that does not touch is appended as is (crossed fill)
  // → { poly (closed implicitly, null below 3 points), chained }
  function walkShape(paths){
    const out = [];
    let chained = true;
    for (const p of paths){
      if (!out.length){ out.push(...p); continue; }
      const end = out[out.length - 1];
      if (samePt(p[0], end)) out.push(...p.slice(1));
      else if (samePt(p[p.length - 1], end)) out.push(...p.slice().reverse().slice(1));
      else { chained = false; out.push(...p); }
    }
    if (out.length > 1 && samePt(out[0], out[out.length - 1])) out.pop();
    else chained = false;
    return { poly: out.length >= 3 ? out : null, chained };
  }

  // Clipped Surface Link: เส้นทางจาก A ถึง B ตามผิวดิน แต่ไม่เกินเส้นอ้างอิง R1–R2 (ต่อออกไปได้) — ตรงกับ FollowClipped ใน CodeGenerator.cs
  //   และ BuildBottom ของ base_rock-pitching.cs · คืน { path, segCodes (code ของแต่ละท่อน), segOn (ท่อนอยู่บนเส้นอ้างอิง) } · fail(msg) = เตือน (ใช้เส้นตรงแทน)
  function clipPath(l, A, B, R1, R2, ground, layout, fail, noTargetMsg){
    const base = l.codes || [], uniq = a => [...new Set(a)];
    const lineCodes = uniq(base.concat(l.codesLine || [])), gndCodes = uniq(base.concat(l.codesGround || []));
    const straight = { path: [A, B], segCodes: [lineCodes], segOn: [true] };
    if (Math.abs(R2.x - R1.x) < 1e-9){ fail(tx("spec.theReferenceLineIs")); return straight; }
    if (!ground){ if (!layout) fail(noTargetMsg); return straight; }
    const Lf = x => R1.y + (R2.y - R1.y) * (x - R1.x) / (R2.x - R1.x);
    let prof;
    try{ prof = [{ x: A.x, y: ground.elev(A.x) }, ...ground.between(A.x, B.x), { x: B.x, y: ground.elev(B.x) }]; }
    catch(e){ fail(e.message); return straight; }
    const below = l.side !== "above";
    const clip = (x, y) => below ? Math.min(y, Lf(x)) : Math.max(y, Lf(x));
    const raw = [{ x: prof[0].x, y: clip(prof[0].x, prof[0].y) }];
    for (let i = 0; i < prof.length - 1; i++){
      const a = prof[i], b = prof[i + 1], da = a.y - Lf(a.x), db = b.y - Lf(b.x);
      if (da * db < 0){ const t = da / (da - db), x = a.x + t * (b.x - a.x); raw.push({ x, y: Lf(x) }); }   // ดินตัดเส้น
      raw.push({ x: b.x, y: clip(b.x, b.y) });
    }
    const on = p => Math.abs(p.y - Lf(p.x)) < 1e-4;
    // ตัดจุดซ้ำ (ระยะราบ < 0.0001) และจุดกลางของช่วงที่อยู่บนเส้น (แบบ cleaned)
    const c = [];
    for (const p of raw){
      if (c.length && Math.abs(p.x - c[c.length - 1].x) < 1e-4) continue;
      if (c.length >= 2 && on(p) && on(c[c.length - 1]) && on(c[c.length - 2])){ c[c.length - 1] = p; continue; }
      c.push(p);
    }
    // ปลายทั้งสอง = from / to ตัวจริง
    const path = c.length < 2 ? [A, B] : [A, ...c.slice(1, -1), B];
    const segOn = [];
    for (let i = 0; i < path.length - 1; i++) segOn.push(on(path[i]) && on(path[i + 1]));
    return { path, segCodes: segOn.map(o => o ? lineCodes : gndCodes), segOn };
  }
  function lineX(a1, a2, b1, b2){
    const d = (a2.x - a1.x) * (b2.y - b1.y) - (a2.y - a1.y) * (b2.x - b1.x);
    if (Math.abs(d) < 1e-12) return null;
    const t = ((b1.x - a1.x) * (b2.y - b1.y) - (b1.y - a1.y) * (b2.x - b1.x)) / d;
    return { x: a1.x + t * (a2.x - a1.x), y: a1.y + t * (a2.y - a1.y) };
  }

  // ผิวดิน: ทำงานแบบเดียวกับ SimWorld ในตัวจำลอง (ElevationAtOffset / Intersect / SampleSection)
  // เพื่อให้ผลตรงกับโค้ด C# ที่ generate แล้วรันกับตัวจำลอง
  function makeGround(surface, extendEnds){
    const s = surface.slice().sort((p, q) => p.x - q.x);
    function elev(o){
      if (s.length >= 2 && extendEnds) o = Math.max(s[0].x, Math.min(s[s.length - 1].x, o));
      if (s.length < 2 || o < s[0].x - 1e-9 || o > s[s.length - 1].x + 1e-9) throw new Error(tx("spec.offsetIsOutsideThe", { v1: Expr.num(o) }));
      for (let i = 0; i < s.length - 1; i++){
        if (o <= s[i + 1].x + 1e-9){
          const d = s[i + 1].x - s[i].x;
          if (Math.abs(d) < 1e-12) return s[i + 1].y;
          const t = Math.max(0, Math.min(1, (o - s[i].x) / d));
          return s[i].y + t * (s[i + 1].y - s[i].y);
        }
      }
      return s[s.length - 1].y;
    }
    // เส้นจาก (o0, e0) ไปทาง dir ด้วย slope -> จุดแรกที่ชน surface (null = ไม่ชน)
    function intersect(o0, e0, dir, slope){
      const line = o => e0 + slope * dir * (o - o0);
      const f0 = elev(o0) - line(o0);
      if (Math.abs(f0) < 1e-9) return { x: o0, y: e0 };
      const stops = [o0];
      if (dir > 0) stops.push(...s.filter(p => p.x > o0 + 1e-9).map(p => p.x));
      else stops.push(...s.filter(p => p.x < o0 - 1e-9).map(p => p.x).reverse());
      if (extendEnds) stops.push(o0 + dir * 1e4);
      let fs = f0;
      for (let i = 0; i < stops.length - 1; i++){
        const a = stops[i], b = stops[i + 1], fe = elev(b) - line(b);
        if (fe * f0 <= 0){
          const t = fs / (fs - fe), o = a + t * (b - a);
          return { x: o, y: line(o) };
        }
        fs = fe;
      }
      return null;
    }
    // จุดยอดของผิวดินระหว่าง x1 กับ x2 (ไม่รวมปลาย) เรียงจาก x1 ไป x2
    function between(x1, x2){
      const lo = Math.min(x1, x2), hi = Math.max(x1, x2);
      const v = s.filter(p => p.x > lo + 1e-9 && p.x < hi - 1e-9).map(p => ({ x: p.x, y: elev(p.x) }));
      return x1 <= x2 ? v : v.reverse();
    }
    // จุดบนผิวดินที่ใกล้ (x, y) ที่สุด (สำหรับ snap)
    function nearest(x, y){
      let best = null;
      const segs = s.map((p, i) => [p, s[i + 1]]).slice(0, -1);
      if (extendEnds){ segs.unshift([{ x: s[0].x - 1e4, y: s[0].y }, s[0]]); segs.push([s[s.length - 1], { x: s[s.length - 1].x + 1e4, y: s[s.length - 1].y }]); }
      for (const [a, b] of segs){
        const q = projectSeg(a, b, { x, y }), d = Math.hypot(q.x - x, q.y - y);
        if (!best || d < best.d) best = { x: q.x, y: q.y, d };
      }
      return best;
    }
    return { elev, intersect, between, nearest, pts: s };
  }
  function projectSeg(a, b, p){
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  // ---------- แก้ spec ----------
  // aux = Auxiliary (ช่วยสร้าง): คำนวณพิกัด (ใน C# เป็นตัวแปร Pt?) แต่ไม่ Points.Add — ไม่โผล่ใน Civil 3D
  function addPoint(spec, def, codes, aux){
    const id = nextId(spec, "P");
    spec.points.push(aux ? { id, codes: codes || [], def, auxiliary: true } : { id, codes: codes || [], def });
    return id;
  }
  function findLink(spec, a, b){
    return spec.links.find(l => { const [p, q] = linkEnds(l); return (p === a && q === b) || (p === b && q === a); }) || null;
  }
  function addLink(spec, a, b, extra){
    if (a === b) return null;
    const ex = findLink(spec, a, b);
    if (ex && !extra) return ex.id;
    const id = nextId(spec, "L");
    spec.links.push(extra ? { id, ...extra, codes: [] } : { id, points: [a, b], codes: [] });
    return id;
  }
  function addShape(spec, linkIds){
    const id = nextId(spec, "S");
    spec.shapes.push({ id, links: linkIds, codes: [] });
    return id;
  }
  // ---------- parameter: ขอบเขตค่า (ตาราง Parameter / Logic API) ----------
  // { positive, min, max } — null / false = ไม่คุม · ผิด = throw Error ข้อความไทย
  function setParamBounds(spec, name, b){
    const p = spec.params.find(x => x.name === name);
    if (!p) throw new Error(tx("spec.noParameter", { name }));
    const num = v => v == null || v === "" ? null : +v;
    const mn = "min" in b ? num(b.min) : p.min, mx = "max" in b ? num(b.max) : p.max;
    if ((mn != null && !isFinite(mn)) || (mx != null && !isFinite(mx))) throw new Error(tx("spec.minMaxMustBe"));
    if (mn != null && mx != null && mn > mx) throw new Error(tx("spec.minIsMoreThan", { mn, mx }));
    p.min = mn; p.max = mx;
    if ("positive" in b){ if (b.positive) p.positive = true; else delete p.positive; }
    return p;
  }
  // default ขัดกับขอบเขตไหม (เตือนในตาราง) — null = ไม่ขัด
  function paramBoundsIssue(p){
    const d = +p.default, f = v => fmtParam(p, v);
    if (p.min != null && p.max != null && p.min > p.max) return tx("spec.minIsMoreThan2", { v1: f(p.min), v2: f(p.max) });
    if (p.positive && d <= 0) return tx("spec.defaultIsNotMore", { v1: f(d) });
    if (p.min != null && d < p.min) return tx("spec.defaultIsBelowThe", { v1: f(d), v2: f(p.min) });
    if (p.max != null && d > p.max) return tx("spec.defaultIsAboveThe", { v1: f(d), v2: f(p.max) });
    return null;
  }

  // ---------- ชนิดค่าของ parameter (รอบ 4e) ----------
  // p.unit: ไม่มี = number (spec เก่า) · ค่าที่เก็บ / ใช้ในนิพจน์ / C# = ตัวเลขเดิมเสมอ — ชนิดค่ามีผลแค่การแสดง / ข้อความเตือน
  //   slope = x ของ 1:x (ดิ่ง:ราบ) แบบไฟล์ของผู้ใช้ (SideSlope = 1.5) · percent = เลขเปอร์เซ็นต์ (2 = 2%) · length = เมตร
  const UNITS = { number: "Number", slope: "Slope (1:x)", length: "Length (m)", percent: "Percent (%)" };
  const unitOf = p => p && UNITS[p.unit] ? p.unit : "number";
  // รูปแบบเดียวกับข้อความเตือนใน CodeGenerator.cs (UnitPre / UnitSuf)
  const fmtUnit = (unit, v) => unit === "slope" ? `1:${v}` : unit === "length" ? `${v} m` : unit === "percent" ? `${v}%` : `${v}`;
  const fmtParam = (p, v) => fmtUnit(unitOf(p), v);
  // ค่าที่พิมพ์ในตาราง (default / ขั้นต่ำ / ขั้นสูง): slope "1:1.5" | "1.5" · percent "2%" · length "2 m" → ตัวเลข · ว่าง = null · ผิด = NaN
  function parseUnitValue(unit, text){
    let t = String(text ?? "").trim();
    if (t === "") return null;
    if (unit === "slope"){ const m = /^1\s*:\s*(.+)$/.exec(t); if (m) t = m[1].trim(); }
    else if (unit === "percent") t = t.replace(/\s*%$/, "");
    else if (unit === "length") t = t.replace(/\s*m$/i, "");
    return t === "" ? NaN : Number(t);
  }
  // เปลี่ยนชนิดค่า: Slope = ติ๊ก "ต้องมากกว่า 0" ให้ (x ≤ 0 ใช้ไม่ได้ — เอาออกเองได้)
  function setParamUnit(spec, name, unit){
    const p = spec.params.find(x => x.name === name);
    if (!p) throw new Error(tx("spec.noParameter", { name }));
    if (!UNITS[unit]) throw new Error(tx("spec.noValueType", { unit }));
    if (unit === "number") delete p.unit; else p.unit = unit;
    if (unit === "slope") p.positive = true;
    return p;
  }

  // ---------- description / options of a parameter (round 7, for the .atc) ----------
  // p.description = text shown in Civil 3D Subassembly Properties · p.options = [{ value, label }] for a long parameter
  // (a list in Civil 3D). The Side parameter has Right = 0 / Left = 1 when it has no options of its own.
  const SIDE_OPTIONS = [{ value: 0, label: "Right" }, { value: 1, label: "Left" }];
  const paramOptions = (spec, p) => p.kind !== "long" ? null
    : (p.options && p.options.length ? p.options : spec.side && spec.side.param === p.name ? SIDE_OPTIONS : null);
  const optionsText = opts => (opts || []).map(o => `${o.value}=${o.label}`).join(", ");
  // "0=Right, 1=Left" → { ok, options } · empty text = { ok, options: null } · wrong = { ok: false, error }
  function parseOptions(text){
    const t = String(text ?? "").trim();
    if (!t) return { ok: true, options: null };
    const options = [];
    for (const part of t.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)){
      const m = /^(-?\d+)\s*[=:]\s*(.+)$/.exec(part);
      if (!m) return { ok: false, error: tx("spec.mustBeNumberName", { part }) };
      options.push({ value: +m[1], label: m[2].trim() });
    }
    return { ok: true, options };
  }

  // ---------- ช่อง slope (ลาด + ความยาว, ลาดจนชนดิน) ----------
  // เก็บแบบเดิมเสมอ = นิพจน์ดิ่งต่อราบมีเครื่องหมาย (ลง = ลบ) เช่น "-1/SideSlope" → evaluator / C# / spec เก่าไม่เปลี่ยน
  // หน้าตาในเว็บ = ทิศ ↗ / ↘ + ข้อความ: 1:1.5 · ชื่อ parameter ชนิด Slope · 2% · ชื่อ parameter ชนิด Percent · นิพจน์ (เครื่องหมายอยู่ในนิพจน์เอง)
  const SLOPE_NUM = "\\d+(?:\\.\\d+)?|\\.\\d+", SLOPE_ID = "[A-Za-z_][A-Za-z0-9_]*";
  const paramUnit = (spec, name) => { const p = (spec.params || []).find(x => x.name === name) || ((spec.logic || {}).variables || []).find(x => x.name === name); return p ? unitOf(p) : null; };   // variable มีชนิดค่าแบบ parameter
  // นิพจน์ที่เก็บ → { up, text, mode: "ratio" | "param" | "percent" | "expr" } (ไม่เข้ารูปแบบ = expr แสดงตามเดิม)
  function slopeRead(spec, expr){
    const raw = String(expr ?? "").trim(), s = raw.replace(/\s+/g, "");
    let m = new RegExp(`^(-?)1(?:\\.0*)?/(${SLOPE_NUM})$`).exec(s);
    if (m) return { up: !m[1], text: `1:${m[2]}`, mode: "ratio" };
    m = new RegExp(`^(-?)1(?:\\.0*)?/(${SLOPE_ID})$`).exec(s);
    if (m && paramUnit(spec, m[2]) === "slope") return { up: !m[1], text: m[2], mode: "param" };
    m = new RegExp(`^(-?)(${SLOPE_NUM})/100(?:\\.0*)?$`).exec(s);
    if (m) return { up: !m[1], text: `${m[2]}%`, mode: "percent" };
    m = new RegExp(`^(-?)(${SLOPE_ID})/100(?:\\.0*)?$`).exec(s);
    if (m && paramUnit(spec, m[2]) === "percent") return { up: !m[1], text: m[2], mode: "percent" };
    return { up: null, text: raw, mode: "expr" };
  }
  // ข้อความ + ทิศ → นิพจน์ที่เก็บ (up = true ขึ้น / false ลง) · -1:2 แบบเดิม = เครื่องหมายตามที่พิมพ์ · อื่นๆ = นิพจน์ตามที่พิมพ์
  function slopeWrite(spec, up, text){
    const t = String(text ?? "").trim(), sg = up ? "" : "-";
    let m = new RegExp(`^(-?)1\\s*:\\s*(${SLOPE_NUM})$`).exec(t);
    if (m) return { expr: `${m[1] ? "-" : sg}1/${m[2]}`, mode: "ratio" };
    m = new RegExp(`^(${SLOPE_NUM})\\s*%$`).exec(t);
    if (m) return { expr: `${sg}${m[1]}/100`, mode: "percent" };
    if (new RegExp(`^${SLOPE_ID}$`).test(t)){
      const u = paramUnit(spec, t);
      if (u === "slope") return { expr: `${sg}1/${t}`, mode: "param" };
      if (u === "percent") return { expr: `${sg}${t}/100`, mode: "percent" };
    }
    return { expr: t, mode: "expr" };
  }
  // "ขนาด" ของลาด (ไม่มีเครื่องหมาย — ทิศกำหนดที่อื่น เช่น Daylight Cut/Fill: ตัด ขึ้น / ถม ลง) จากค่าแบบช่อง slope
  //   v = ตัวเลข (x ของ 1:x — แบบเดิมของ addCutFill) หรือข้อความ: 1:1.5 · parameter Slope · 2% · parameter Percent · ดิ่งต่อราบ (0.667 / นิพจน์)
  //   คืน { mag: นิพจน์ดิ่งต่อราบ (บวก), x: x ของ 1:x ถ้าเป็นค่าคงที่ (ไม่งั้น null), param: ชื่อ parameter ที่ใช้ (หรือ null) } · ผิด = throw
  function slopeMagnitude(spec, v, what){
    const W = what || tx("spec.slope");
    const pos = n => { if (!(n > 0) || !isFinite(n)) throw new Error(tx("spec.mustBeMoreThan2", { W, n })); return n; };
    if (typeof v === "number"){ pos(v); return { mag: `1/${Expr.num(v)}`, x: v, param: null }; }
    const t = String(v ?? "").trim().replace(/^-\s*/, "");          // เครื่องหมายไม่มีผล (ทิศกำหนดที่อื่น)
    if (!t) throw new Error(tx("spec.empty2", { W }));
    const w = slopeWrite(spec, true, t);
    if (w.mode === "ratio"){ const x = pos(+/:\s*(.+)$/.exec(t)[1]); return { mag: `1/${Expr.num(x)}`, x, param: null }; }
    if (w.mode === "param") return { mag: w.expr, x: null, param: t };
    if (w.mode === "percent"){
      const m = /^(\d+(?:\.\d+)?|\.\d+)\s*%$/.exec(t);
      if (m) return { mag: w.expr, x: 100 / pos(+m[1]), param: null };
      return { mag: w.expr, x: null, param: t };
    }
    if (/^(\d+(?:\.\d+)?|\.\d+)$/.test(t)){ const n = pos(+t); return { mag: Expr.num(n), x: 1 / n, param: null }; }
    const r = Expr.check(t, names(spec), { ...exprOpts(spec), want: "num" });
    if (!r.ok) throw new Error(`${W}: ${r.error}`);
    return { mag: t, x: null, param: null };
  }

  // ---------- Logic: สร้างเงื่อนไข / กิ่ง ----------
  // ชื่อที่ยังไม่มีใน parameter / เงื่อนไข / จุด: base, base2, base3, ...
  function freeName(spec, base){
    const used = new Set(spec.params.map(p => p.name).concat(((spec.logic || {}).conditions || []).map(c => c.name), ((spec.logic || {}).variables || []).map(v => v.name), spec.points.map(p => p.id)));
    let n = base, i = 2; while (used.has(n)) n = base + i++;
    return n;
  }
  // เงื่อนไข + decision if (ใต้กิ่ง parent) + กิ่ง ใช่ / ไม่ใช่ — คืน { cond, decision, yes, no } (id)
  function addIf(spec, o){
    const lg = spec.logic = spec.logic || {};
    for (const k of ["conditions", "decisions", "branches"]) lg[k] = lg[k] || [];
    const next = (list, pre) => { let k = 0; for (const x of list){ const m = new RegExp(`^${pre}(\\d+)$`).exec(x.id); if (m) k = Math.max(k, +m[1]); } return pre + (k + 1); };
    const cond = next(lg.conditions, "C");
    lg.conditions.push(o.note ? { id: cond, name: o.name, expr: o.expr, note: o.note } : { id: cond, name: o.name, expr: o.expr });
    const decision = next(lg.decisions, "D");
    lg.decisions.push({ id: decision, parent: o.parent || null, kind: "if", test: o.name, label: o.label || o.name });
    const yes = next(lg.branches, "B"); lg.branches.push({ id: yes, decision, case: true, label: o.yes || o.name });
    const no = next(lg.branches, "B"); lg.branches.push({ id: no, decision, case: false, label: o.no || tx("spec.notBranch", { name: o.name }) });
    return { cond, decision, yes, no };
  }
  // object ที่อยู่ในกิ่งนี้โดยตรง [{ kind: "dpt" | "dlink" | "dshape", id }]
  function branchObjects(spec, id){
    return [...spec.points.filter(o => o.branch === id).map(o => ({ kind: "dpt", id: o.id })),
            ...spec.links.filter(o => o.branch === id).map(o => ({ kind: "dlink", id: o.id })),
            ...spec.shapes.filter(o => o.branch === id).map(o => ({ kind: "dshape", id: o.id }))];
  }
  // ที่ที่ใช้ชื่อเงื่อนไขนี้ในนิพจน์ (ไม่นับ test ของ decision ที่เป็นชื่อเงื่อนไขตรงๆ) — คืน [id ของที่ใช้]
  function condUses(spec, name){
    const re = new RegExp(`\\b${name}\\b`), out = [];
    for (const s of exprSlots(spec)){
      if (s.obj.test === name && s.key === "test") continue;
      if (typeof s.obj[s.key] === "string" && re.test(s.obj[s.key]) && !(s.key === "expr" && s.obj.name === name) && !out.includes(s.id)) out.push(s.id);
    }
    return out;
  }
  // เปลี่ยนชื่อเงื่อนไข: ทุกนิพจน์ + test ของ decision เปลี่ยนตาม
  function renameCond(spec, oldName, name){
    const c = ((spec.logic || {}).conditions || []).find(x => x.name === oldName);
    if (!c) return;
    const re = new RegExp(`\\b${oldName}\\b`, "g");
    for (const s of exprSlots(spec)) if (typeof s.obj[s.key] === "string") s.obj[s.key] = s.obj[s.key].replace(re, name);
    renameInNotes(spec, oldName, name);
    for (const d of spec.logic.decisions || []) if (d.label === oldName) d.label = name;
    for (const b of spec.logic.branches || []){ if (b.label === oldName) b.label = name; else { const k = tAll("spec.notBranch", { name: oldName }).indexOf(b.label); if (k >= 0) b.label = tAll("spec.notBranch", { name })[k]; } }   // round 14: a label made in either language
    c.name = name;
  }
  // decision นี้ + decision ที่ซ้อนอยู่ในกิ่งของมัน (ทุกชั้น) -> { decisions: [id], branches: [id] }
  function decisionTree(spec, did){
    const lg = spec.logic || {}, decs = [], brs = [];
    const walk = id => {
      if (decs.includes(id)) return;
      decs.push(id);
      for (const b of (lg.branches || []).filter(x => x.decision === id)){ brs.push(b.id); for (const d of (lg.decisions || []).filter(x => x.parent === b.id)) walk(d.id); }
    };
    walk(did);
    return { decisions: decs, branches: brs };
  }
  // ลบ decision (และที่ซ้อนอยู่ข้างใน) — object ในกิ่งที่ลบ: moveTo = กิ่งแม่ของ decision / null = เกิดเสมอ · remove = ลบ object ด้วย
  //   ลบเงื่อนไขที่ไม่มีใครใช้แล้วด้วย · คืนรายการ id ของ object ที่ย้าย / ลบ
  function removeDecision(spec, did, how){
    const lg = spec.logic || {}, d = byId(lg.decisions || [], did);
    if (!d) return [];
    const t = decisionTree(spec, did), B = new Set(t.branches), touched = [];
    const moveTo = d.parent || null;
    if (how === "remove"){
      for (const o of [...spec.shapes]) if (B.has(o.branch) && spec.shapes.includes(o)) touched.push(...removeCascade(spec, "shape", o.id));
      for (const o of [...spec.links]) if (B.has(o.branch) && spec.links.includes(o)) touched.push(...removeCascade(spec, "link", o.id));
      for (const o of [...spec.points]) if (B.has(o.branch) && spec.points.includes(o)) touched.push(...removeCascade(spec, "point", o.id));
    } else {
      for (const o of [...spec.points, ...spec.links, ...spec.shapes]) if (B.has(o.branch)){ if (moveTo) o.branch = moveTo; else delete o.branch; touched.push(o.id); }
    }
    const names = t.decisions.map(id => byId(lg.decisions, id).test);
    lg.decisions = lg.decisions.filter(x => !t.decisions.includes(x.id));
    lg.branches = lg.branches.filter(x => !B.has(x.id));
    // เงื่อนไขที่ไม่มีใครใช้แล้ว (วนซ้ำ: เงื่อนไขหนึ่งอาจถูกใช้แค่ในอีกเงื่อนไขที่เพิ่งหาย)
    for (let again = true; again; ){
      again = false;
      for (const n of names) if ((lg.conditions || []).some(c => c.name === n) && !lg.decisions.some(x => x.test === n) && !condUses(spec, n).length){ lg.conditions = lg.conditions.filter(c => c.name !== n); again = true; }
    }
    return touched;
  }
  // ปุ่มสำเร็จรูป "ถ้าตัด / ถม" ที่จุดบานพับ hinge — ตัด = ผิวดินสูงกว่าบานพับ (ground(hinge) > hinge.y), ไม่มีผิวดิน = ถม
  //   o = { hinge, target, cut: 1.5, fill: 2 (ลาด 1:x), params: สร้าง CutSlope / FillSlope, dir: 1 | -1, cutCode, fillCode }
  //   ได้: เงื่อนไข IsCut + กิ่ง ตัด / ถม (ซ้อนใต้กิ่งของบานพับ ถ้ามี), จุดลาดจนชนดินกิ่งละจุด + link, จุด firstOf "Daylight" (auxiliary)
  function addCutFill(spec, o){
    const h = byId(spec.points, o.hinge);
    if (!h) throw new Error(tx("spec.noPoint2", { hinge: o.hinge }));
    const target = o.target || (spec.targets[0] || {}).name || "TargetSurface";
    // o.cut / o.fill = ตัวเลข x (1:x — แบบเดิม) หรือข้อความแบบช่อง slope (slopeMagnitude): 1:1.5 · parameter Slope · 2% · parameter Percent · ดิ่งต่อราบ 0.667
    //   ทิศ: ตัด = ขึ้น · ถม = ลง เสมอ · params = ค่าคงที่ → สร้าง CutSlope / FillSlope ชนิด Slope (default = x ของ 1:x) · ใส่ชื่อ parameter = ใช้ตัวนั้นเลย
    const mk = (v, base, label, what) => {
      const s = slopeMagnitude(spec, v, what);
      if (!o.params || s.x == null) return s.mag;
      const n = freeName(spec, base);
      spec.params.push({ name: n, kind: "double", default: +Expr.num(s.x), displayName: label, min: null, max: null, unit: "slope", positive: true });
      return `1/${n}`;
    };
    const neg = m => /^[A-Za-z0-9_.]+(\/[A-Za-z0-9_.]+)?$/.test(m) ? "-" + m : `-(${m})`;
    const cutS = mk(o.cut, "CutSlope", "Cut Slope (1:x)", tx("spec.cutSlope")), fillS = neg(mk(o.fill, "FillSlope", "Fill Slope (1:x)", tx("spec.fillSlope")));
    const first = !spec.targets.length || spec.targets[0].name === target;
    const g = first ? `ground(${h.id})` : `ground(${h.id}, "${target}")`;
    const lab = (spec.logic && (spec.logic.branches || []).some(b => tAll("spec.cfCut", { lab: "" }).includes(b.label))) ? ` ${h.id}` : "";   // round 14: either language
    const br = addIf(spec, { name: freeName(spec, "IsCut"), expr: `${g} > ${h.id}.y`, note: tx("spec.surfaceHigherThanThe"), parent: h.branch,
                             label: tx("spec.cfAsk", { lab }), yes: tx("spec.cfCut", { lab }), no: tx("spec.cfFill", { lab }) });
    const dir = o.dir === -1 ? -1 : 1;
    const day = (slope, branch, code) => {
      const id = addPoint(spec, { type: "slopeToSurface", from: h.id, slope, dir, target, maxDistance: "50", layoutLength: "3" }, code ? [code] : []);
      byId(spec.points, id).branch = branch;
      const l = byId(spec.links, addLink(spec, h.id, id, { points: [h.id, id] }));
      l.codes = code ? [code] : []; l.branch = branch;
      return { point: id, link: l.id };
    };
    const cut = day(cutS, br.yes, o.cutCode), fill = day(fillS, br.no, o.fillCode);
    const daylight = addPoint(spec, { type: "firstOf", points: [cut.point, fill.point] }, ["Daylight"], true);
    if (h.branch) byId(spec.points, daylight).branch = h.branch;
    return { ...br, cut, fill, daylight };
  }
  // ลบ object และทุกอย่างที่พึ่งมัน คืนรายการ id ที่ลบ
  function removeCascade(spec, kind, id){
    const gone = { points: new Set(), links: new Set(), shapes: new Set() };
    if (kind === "point") gone.points.add(id);
    if (kind === "link") gone.links.add(id);
    if (kind === "shape") gone.shapes.add(id);
    let more = true;
    while (more){
      more = false;
      for (const p of spec.points) if (!gone.points.has(p.id) && refs(p.def).some(r => gone.points.has(r))){ gone.points.add(p.id); more = true; }
    }
    for (const l of spec.links) if (linkRefs(l).some(r => gone.points.has(r))) gone.links.add(l.id);
    // Clipped Surface Link ที่เส้นอ้างอิงหายไป = หายด้วย (วนเผื่อเส้นอ้างอิงเป็นของที่เพิ่งหาย)
    for (let more = true; more; ){
      more = false;
      for (const l of spec.links) if (l.refLink && !gone.links.has(l.id) && gone.links.has(l.refLink)){ gone.links.add(l.id); more = true; }
    }
    for (const s of spec.shapes) if (s.links.some(r => gone.links.has(r))) gone.shapes.add(s.id);
    spec.points = spec.points.filter(p => !gone.points.has(p.id));
    spec.links = spec.links.filter(l => !gone.links.has(l.id));
    spec.shapes = spec.shapes.filter(s => !gone.shapes.has(s.id));
    // polygon ที่เสียชิ้นส่วนไป = เหลือเป็นจุด / link / shape ธรรมดา (เลิกแก้ N / R / θ ได้)
    if (spec.polygons) spec.polygons = spec.polygons.filter(g => !gone.points.has(g.center) && !g.points.some(p => gone.points.has(p))
                                                              && !g.links.some(l => gone.links.has(l)) && !(g.shape && gone.shapes.has(g.shape)));
    // Array ที่เสียชิ้นส่วน (ต้นฉบับ / สมาชิก) = เลิกเป็น array (ที่เหลือเป็นจุด / link / shape ธรรมดา)
    if (spec.arrays){
      const hit = o => o.points.some(p => gone.points.has(p)) || o.links.some(l => gone.links.has(l)) || o.shapes.some(s => gone.shapes.has(s));
      spec.arrays = spec.arrays.filter(g => !hit(g.source) && !g.members.some(hit));
    }
    // กลุ่มหมุน: สมาชิกที่ลบออกจากกลุ่ม · ลบจุดหมุน / ไม่เหลือสมาชิก = เลิกหมุน (สมาชิกกลับที่เดิม)
    if (spec.rotations){
      for (const g of spec.rotations) g.points = g.points.filter(p => !gone.points.has(p));
      spec.rotations = spec.rotations.filter(g => g.points.length && !gone.points.has(g.pivot));
    }
    // Offset Edges sets (round 17): lost source edges are dropped and the set rebuilt; a lost derived object detaches the set
    const osMore = spec.offsetSets && !osetBusy ? osetAfterRemove(spec, gone.links).removed : [];
    // display overrides of what is gone go too, and the annotations bound to removed points / links (round 10 M2)
    pruneDisplay(spec);
    return [...gone.points, ...gone.links, ...gone.shapes, ...osMore.filter(id => !gone.points.has(id) && !gone.links.has(id) && !gone.shapes.has(id))];
  }
  // display data bound to objects that no longer exist (removeCascade, rebuildArray): overrides of missing ids, dimensions / notes
  // whose point is gone, slope labels whose link is gone; a note whose leader point is gone keeps its text (leader off).
  // Returns the ids of the annotations removed (round 10 M3)
  function pruneDisplay(spec){
    const d = spec.display;
    if (!d || typeof d !== "object") return [];
    const P = new Set(spec.points.map(o => o.id)), L = new Set(spec.links.map(o => o.id)), S = new Set(spec.shapes.map(o => o.id));
    const lost = [];
    if (d.overrides && typeof d.overrides === "object") for (const id of Object.keys(d.overrides)) if (!P.has(id) && !L.has(id) && !S.has(id)) delete d.overrides[id];
    const keep = (k, ok) => { if (Array.isArray(d[k])) d[k] = d[k].filter(x => ok(x) || (lost.push(x.id), false)); };
    keep("dims", x => P.has(x.a) && P.has(x.b));
    keep("slopes", x => L.has(x.link));
    // round 18: a floating text ({ x, y }, no point) is bound to nothing and stays; a free leader tip ({ x, y }) stays too
    const floating = at => !!at && typeof at === "object" && typeof at.point !== "string" && typeof at.x === "number" && typeof at.y === "number";
    keep("notes", x => !!x.at && (floating(x.at) || P.has(x.at.point)));
    for (const x of Array.isArray(d.notes) ? d.notes : []) if (typeof x.leader === "string" && !P.has(x.leader)) x.leader = null;
    // round 18b: an angle goes with any of its three points, a radius label with its link, a level with its point
    keep("angles", x => P.has(x.a) && P.has(x.v) && P.has(x.b));
    keep("radii", x => L.has(x.link));
    keep("levels", x => P.has(x.point));
    cleanDisplay(spec);
    return lost;
  }
  // rename a name inside the {expression} parts of note text (parameter / variable / condition rename, round 10 M3)
  function renameInNotes(spec, from, to){
    const notes = spec.display && Array.isArray(spec.display.notes) ? spec.display.notes : [];
    const re = new RegExp(`\\b${from}\\b`, "g");
    for (const n of notes) if (typeof n.text === "string") n.text = n.text.replace(/\{([^{}]*)\}/g, (m, e) => `{${e.replace(re, to)}}`);
  }
  // ชื่อที่จะลบไปด้วยถ้าลบ id นี้ (ใช้ถามก่อนลบ)
  function cascadePreview(spec, kind, id){
    return removeCascade(JSON.parse(JSON.stringify(spec)), kind, id);
  }
  // จุดที่อ้างถึง id นี้ (ห้ามเลือกเป็น from จนเกิดวง)
  function dependsOn(spec, id, target){
    const p = byId(spec.points, id);
    if (!p) return false;
    if (id === target) return true;
    return refs(p.def).some(r => dependsOn(spec, r, target));
  }

  // ---------- polygon ด้านเท่า ----------
  // spec.polygons = [{ id: "G1", center, n, radius, angle, mode, points, links, shape }] — ข้อมูลไว้แก้ N / R / θ ทีหลัง
  // จุดยอดเป็นจุด polar ธรรมดา (ตัวสร้างโค้ด / Move / evaluate ไม่ต้องรู้จัก polygon):
  //   จุดที่ i: polar จาก center · มุม = angle + 90 + i·360/N (angle = 0 -> จุดแรกอยู่บนสุด)
  //   ระยะ = radius (inscribed = ถึงมุม) หรือ radius / cos(180/N) (circumscribed = ถึงกึ่งกลางด้าน แบบ POLYGON ของ AutoCAD)
  const isNumText = s => /^-?\d+(\.\d+)?(e[-+]?\d+)?$/i.test(String(s).trim());
  const plusConst = (t, c) => isNumText(t) ? Expr.num(+t + c) : Math.abs(c) < 1e-12 ? String(t).trim() : `${String(t).trim()} ${c < 0 ? "-" : "+"} ${Expr.num(Math.abs(c))}`;
  function polygonVertexDefs(g){
    const n = g.n;
    const r = String(g.radius).trim(), wrap = /^[A-Za-z_][A-Za-z0-9_]*$|^-?\d+(\.\d+)?$/.test(r) ? r : `(${r})`;
    const half = 180 % n === 0 ? String(180 / n) : `180 / ${n}`;
    // ถึงกึ่งกลางด้าน: เก็บเป็นนิพจน์เสมอ (ไม่ปัดทศนิยม) เช่น "R / cos(36)"
    const length = g.mode === "circumscribed" ? `${wrap} / cos(${half})` : r;
    const defs = [];
    for (let i = 0; i < n; i++){
      // มุมที่หารลงตัวเขียนเป็นตัวเลข ไม่ลงตัว (เช่น 7 เหลี่ยม) เขียนเป็นเศษส่วนกันปัดทศนิยม
      const angle = (360 * i) % n === 0 ? plusConst(g.angle, 90 + 360 * i / n) : `${plusConst(g.angle, 90)} + 360 * ${i} / ${n}`;
      defs.push({ type: "polar", from: g.center, length, angle });
    }
    return defs;
  }
  function addPolygon(spec, opt){
    spec.polygons = spec.polygons || [];
    let k = 0; for (const g of spec.polygons){ const m = /^G(\d+)$/.exec(g.id); if (m) k = Math.max(k, +m[1]); }
    const g = { id: "G" + (k + 1), center: opt.center, n: opt.n, radius: String(opt.radius), angle: String(opt.angle), mode: opt.mode || "inscribed", points: [], links: [], shape: null };
    // opt.aux = polygon ช่วยสร้าง: จุดยอด / link เป็น auxiliary และไม่มี shape
    g.points = polygonVertexDefs(g).map(def => addPoint(spec, def, [], opt.aux));
    g.links = g.points.map((p, i) => addLink(spec, p, g.points[(i + 1) % g.n], { points: [p, g.points[(i + 1) % g.n]], ...(opt.aux ? { auxiliary: true } : {}) }));
    g.shape = opt.aux ? null : addShape(spec, g.links);
    spec.polygons.push(g);
    return g;
  }
  // แก้ R / θ / mode: เขียนนิยามของจุดยอดใหม่ (id เดิม สิ่งที่อ้างจุดยอดไม่หลุด)
  function updatePolygon(spec, g){
    polygonVertexDefs(g).forEach((def, i) => { const p = byId(spec.points, g.points[i]); if (p) p.def = def; });
  }
  // เปลี่ยน N: สร้างจุดยอด / link / shape ใหม่ — มีของอื่นอ้างจุดยอด / link เดิมอยู่ = ไม่ทำ คืนรายการที่ขวาง
  function rebuildPolygon(spec, g, n){
    const P = new Set(g.points), L = new Set(g.links);
    const block = spec.points.filter(p => !P.has(p.id) && refs(p.def).some(r => P.has(r))).map(p => p.id)
      .concat(spec.links.filter(l => !L.has(l.id) && linkEnds(l).some(r => P.has(r))).map(l => l.id))
      .concat(spec.shapes.filter(s => s.id !== g.shape && s.links.some(l => L.has(l))).map(s => s.id));
    if (block.length) return block;
    const old = { link: (byId(spec.links, g.links[0]) || {}).codes || [], shape: (byId(spec.shapes, g.shape) || {}).codes || [] };
    const aux = isAux(byId(spec.links, g.links[0]));
    spec.points = spec.points.filter(p => !P.has(p.id));
    spec.links = spec.links.filter(l => !L.has(l.id));
    spec.shapes = spec.shapes.filter(s => s.id !== g.shape);
    g.n = n;
    g.points = polygonVertexDefs(g).map(def => addPoint(spec, def, [], aux));
    g.links = g.points.map((p, i) => addLink(spec, p, g.points[(i + 1) % n], { points: [p, g.points[(i + 1) % n]], ...(aux ? { auxiliary: true } : {}) }));
    for (const id of g.links) byId(spec.links, id).codes = old.link.slice();
    g.shape = aux ? null : addShape(spec, g.links);
    if (g.shape) byId(spec.shapes, g.shape).codes = old.shape.slice();
    return [];
  }
  // polygon ที่ object นี้เป็นส่วนหนึ่ง (จุดยอด / link / shape · center = เฉพาะเมื่อ withCenter)
  function polygonOf(spec, type, id, withCenter){
    return (spec.polygons || []).find(g => type === "point" ? g.points.includes(id) || (withCenter && g.center === id)
                                         : type === "link" ? g.links.includes(id) : g.shape === id) || null;
  }

  // ช่องนิพจน์ทั้งหมดใน spec: [{ obj, key, id }] (obj[key] = ข้อความนิพจน์) — ใช้หา / เปลี่ยนชื่อ parameter
  function exprSlots(spec){
    const out = [];
    for (const p of spec.points) for (const k of EXPR_FIELDS[p.def.type] || []) if (p.def[k] != null) out.push({ obj: p.def, key: k, id: p.id });
    for (const l of spec.links){
      for (const k of LINK_EXPR_FIELDS[l.type] || []) if (l[k] != null) out.push({ obj: l, key: k, id: l.id });
      if (l.seg && l.seg.value != null) out.push({ obj: l.seg, key: "value", id: l.id });
    }
    for (const g of spec.polygons || []) for (const k of ["radius", "angle"]) out.push({ obj: g, key: k, id: g.id });
    for (const g of spec.rotations || []) out.push({ obj: g, key: "angle", id: g.id });
    for (const g of spec.arrays || []) for (const k of ["dx", "dy"]) out.push({ obj: g, key: k, id: g.id });
    // เงื่อนไข / decision (เปลี่ยนชื่อ parameter แล้วนิพจน์ในเงื่อนไขเปลี่ยนตาม)
    const lg = spec.logic || {};
    for (const c of lg.conditions || []) if (c.expr != null) out.push({ obj: c, key: "expr", id: c.name });
    for (const d of lg.decisions || []) if (d.test != null) out.push({ obj: d, key: "test", id: d.label || d.id });
    for (const v of lg.variables || []){
      if (v.expr != null) out.push({ obj: v, key: "expr", id: v.name });
      for (const r of v.rules || []) for (const k of ["when", "value", "warn"]) if (r[k] != null) out.push({ obj: r, key: k, id: v.name });
    }
    return out;
  }

  // ---------- Fillet ----------
  // link เส้นตรง 2 เส้นที่ต่อกันที่มุม P: A–P, P–B -> A–T1, fillet(T1→T2), T2–B (id ของ link เดิมคงไว้ แก้แค่ปลาย)
  // T1 / T2 = จุด tangent · P ไม่มี link อื่นต่อและไม่มี point code = จุดช่วยสร้าง (มี code = คงเป็นจุดจริง ไม่ให้ code หายจาก Civil 3D)
  // shape ที่ใช้ link เดิมได้ fillet แทรกตามลำดับ · คืน { t1, t2, link, corner, kept } หรือ { error }
  // opt.overlay = Fillet ช่วยสร้าง: จุดสัมผัส + โค้งเป็น auxiliary วางทับมุม — link เดิม / shape / จุดมุมไม่เปลี่ยน
  function addFillet(spec, id1, id2, radius, opt){
    const l1 = byId(spec.links, id1), l2 = byId(spec.links, id2);
    if (!l1 || !l2 || id1 === id2) return { error: tx("spec.choose2DifferentLinks") };
    if (!l1.points || !l2.points || l1.type || l2.type) return { error: tx("spec.filletWorksOnlyOn") };
    const P = l1.points.find(p => l2.points.includes(p));
    if (!P) return { error: tx("spec.andDoNotMeet", { id1, id2 }) };
    const A = l1.points.find(p => p !== P), B = l2.points.find(p => p !== P);
    if (!A || !B) return { error: tx("spec.theLinkHasZero") };
    const R = String(radius).trim();
    // auxiliary ทั้งคู่ = โค้ง + จุดสัมผัสเป็น auxiliary · ผสม = ของจริงชนะ (link auxiliary ฝั่งนั้นยังเป็น auxiliary)
    const overlay = !!(opt && opt.overlay), aux = overlay || (isAux(l1) && isAux(l2));
    if (overlay){
      const t1 = addPoint(spec, { type: "tangent", corner: P, toward: A, other: B, radius: R }, [], true);
      const t2 = addPoint(spec, { type: "tangent", corner: P, toward: B, other: A, radius: R }, [], true);
      const fl = { id: nextId(spec, "L"), type: "fillet", from: t1, to: t2, corner: P, radius: R, codes: [], auxiliary: true };
      spec.links.splice(spec.links.indexOf(l2) + 1, 0, fl);
      return { t1, t2, link: fl.id, corner: P, kept: false };
    }
    const t1 = addPoint(spec, { type: "tangent", corner: P, toward: A, other: B, radius: R }, [], aux);
    const t2 = addPoint(spec, { type: "tangent", corner: P, toward: B, other: A, radius: R }, [], aux);
    l1.points = l1.points.map(p => p === P ? t1 : p);
    l2.points = l2.points.map(p => p === P ? t2 : p);
    const same = l1.codes.join(",") === l2.codes.join(",");
    const fl = { id: nextId(spec, "L"), type: "fillet", from: t1, to: t2, corner: P, radius: R, codes: same ? l1.codes.slice() : [], ...(aux ? { auxiliary: true } : {}) };
    spec.links.splice(spec.links.indexOf(l1) + 1, 0, fl);
    for (const s of spec.shapes){
      const i = s.links.indexOf(id1), j = s.links.indexOf(id2), n = s.links.length;
      if (i < 0 || j < 0) continue;
      if (Math.abs(i - j) === 1) s.links.splice(Math.max(i, j), 0, fl.id);
      else if (Math.min(i, j) === 0 && Math.max(i, j) === n - 1) s.links.push(fl.id);
      else s.links.splice(i + 1, 0, fl.id);
    }
    // polygon ด้านเท่าที่โดน Fillet = เลิกเป็น polygon (เหลือเป็นจุด / link ธรรมดา)
    if (spec.polygons) spec.polygons = spec.polygons.filter(g => !g.links.includes(id1) && !g.links.includes(id2));
    const cp = byId(spec.points, P), free = !spec.links.some(l => linkEnds(l).includes(P));
    if (cp && free && !cp.codes.length) cp.auxiliary = true;
    return { t1, t2, link: fl.id, corner: P, kept: !!(cp && free && cp.codes.length) };
  }

  // ---------- Intersect / Offset (รอบ 4c) ----------
  const straightEnds = l => l && l.points && !l.type ? l.points : null;
  // จุดตัดของ link เส้นตรง id1 กับ id2 (ต่อเส้นออกไปได้) -> จุด intersect ใหม่
  //   opt.trim = ตัด / ยืดเส้นให้จบที่จุดตัด: keep1 / keep2 = ปลายที่เก็บไว้ของแต่ละเส้น (อีกปลายถูกแทนด้วยจุดตัด)
  //     ปลายที่ถูกแทนยังอยู่ (จุดตัดอ้างมัน) · ไม่มี link อื่นต่อและไม่มี point code = เป็นจุดช่วยสร้าง (แบบ Fillet)
  //   opt.aux = จุดตัดเป็น auxiliary (link ทั้งสองเป็น auxiliary = จุดตัด auxiliary เอง)
  //   คืน { point, dropped: [ปลายที่ถูกแทน], kept: [ปลายที่ถูกแทนแต่มี code เลยคงเป็นจุดจริง] } หรือ { error }
  function addIntersect(spec, id1, id2, opt){
    opt = opt || {};
    const l1 = byId(spec.links, id1), l2 = byId(spec.links, id2);
    if (!l1 || !l2 || id1 === id2) return { error: tx("spec.choose2DifferentLinks") };
    const e1 = straightEnds(l1), e2 = straightEnds(l2);
    if (!e1 || !e2) return { error: tx("spec.intersectWorksOnlyOn") };
    const common = e1.find(p => e2.includes(p));
    if (common) return { error: tx("spec.andAlreadyMeetAt", { id1, id2, common }) };
    if (opt.trim && (!e1.includes(opt.keep1) || !e2.includes(opt.keep2))) return { error: tx("spec.whichEndOfThe") };
    const aux = !!opt.aux || (isAux(l1) && isAux(l2));
    const P = addPoint(spec, { type: "intersect", a1: e1[0], a2: e1[1], b1: e2[0], b2: e2[1] }, [], aux);
    const br = l1.branch && l1.branch === l2.branch ? l1.branch : null;
    if (br) byId(spec.points, P).branch = br;
    const dropped = [], kept = [];
    if (opt.trim){
      for (const [l, keep] of [[l1, opt.keep1], [l2, opt.keep2]]){
        const drop = l.points.find(p => p !== keep);
        l.points = l.points.map(p => p === drop ? P : p);          // ทิศของเส้นคงเดิม
        dropped.push(drop);
      }
      if (spec.polygons) spec.polygons = spec.polygons.filter(g => !g.links.includes(id1) && !g.links.includes(id2));
      for (const id of dropped){
        const p = byId(spec.points, id), free = !spec.links.some(l => linkEnds(l).includes(id));
        if (p && free){ if (p.codes.length) kept.push(id); else p.auxiliary = true; }
      }
    }
    return { point: P, dropped, kept };
  }
  // เส้นขนานของ link เส้นตรง id: 2 จุด offset (ปลาย a / b) + link ใหม่ระหว่างกัน
  //   dist = นิพจน์ (เช่น "RockThickness"), side 1 = ซ้ายของทิศ a→b ในกรอบ Side = Right / -1 = ขวา
  //   opt.aux = จุด + link เป็น auxiliary (ต้องติ๊กเอง — ไม่ตามเส้นเดิม) · คืน { a, b, link } หรือ { error }
  function addOffset(spec, id, dist, side, opt){
    opt = opt || {};
    const l = byId(spec.links, id), e = straightEnds(l);
    if (!e) return { error: tx("spec.offsetWorksOnlyOn") };
    const D = String(dist ?? "").trim();
    if (!D) return { error: tx("spec.enterTheOffsetDistance") };
    const s = side === -1 ? -1 : 1, aux = !!opt.aux;
    const a = addPoint(spec, { type: "offset", a: e[0], b: e[1], end: "a", dist: D, side: s }, [], aux);
    const b = addPoint(spec, { type: "offset", a: e[0], b: e[1], end: "b", dist: D, side: s }, [], aux);
    const nl = byId(spec.links, addLink(spec, a, b, { points: [a, b], ...(aux ? { auxiliary: true } : {}) }));
    if (l.branch) for (const o of [byId(spec.points, a), byId(spec.points, b), nl]) o.branch = l.branch;
    return { a, b, link: nl.id };
  }

  // ---------- Array (รอบ 4c) ----------
  // spec.arrays = [{ id: "A1", source: { points, links, shapes }, n (ชุดทั้งหมดรวมต้นฉบับ), dx, dy (นิพจน์ · dx ไปทางนอก + ในกรอบ Side = Right),
  //                  join: null | { mode: "share" | "link", from, to }, members: [{ points, links, shapes }] (ชุดที่ 2..n) }]
  //   จุดของชุดที่ k = delta { from: จุดเดียวกันของชุด k−1, dx, dy } → แก้ dx / dy ทีเดียวขยับทั้งแถว (evaluate / C# ไม่ต้องรู้จัก array)
  //   join share = จุด to ของชุดถัดไป "คือ" จุด from ของชุดก่อน (ขั้นบันไดต่อกัน ไม่สร้างจุดซ้ำ) · link = ต่อชุดด้วย link from (ชุดก่อน) → to (ชุดถัดไป)
  //   link / shape ในชุดคัดลอกด้วย (ปลายแทนด้วยจุดของชุดนั้น) · code / Auxiliary / กิ่ง ตามต้นฉบับ
  //   sel ต้องครบแล้ว (ปลาย link / link ของ shape — ดู Ops.expand) · คืน array หรือ { error }
  function addArray(spec, sel, o){
    const g = { id: null, source: { points: (sel.points || []).slice(), links: (sel.links || []).slice(), shapes: (sel.shapes || []).slice() },
                n: Math.round(+o.n), dx: String(o.dx ?? "0").trim() || "0", dy: String(o.dy ?? "0").trim() || "0", join: o.join || null, members: [] };
    // Loop (รอบ 5b): สร้างเผื่อไว้ nMax ชุด · ชุดที่ k เกิดเมื่อ k < N (evaluate / C#)
    if (o.loop) setLoop(g, o.loop);
    const err = arrayIssue(spec, g);
    if (err) return { error: err };
    spec.arrays = spec.arrays || [];
    let k = 0; for (const x of spec.arrays){ const m = /^A(\d+)$/.exec(x.id); if (m) k = Math.max(k, +m[1]); }
    g.id = "A" + (k + 1);
    buildArray(spec, g);
    spec.arrays.push(g);
    return g;
  }
  // Loop: { n: นิพจน์, nMax: 2..50 (ค่าเริ่ม 10), nRound?: floor | ceil | round } — n ของ array = nMax (ชุดที่สร้างไว้)
  const LOOP_MAX = 50, LOOP_DEFAULT = 10, LOOP_ROUND = ["floor", "ceil", "round"];
  function setLoop(g, L){
    g.loop = { n: String(L.n ?? "").trim(), nMax: L.nMax == null || L.nMax === "" ? LOOP_DEFAULT : Math.round(+L.nMax) };
    if (L.nRound && L.nRound !== "") g.loop.nRound = L.nRound;
    g.n = g.loop.nMax;
  }
  function arrayIssue(spec, g){
    if (g.loop){
      const L = g.loop;
      if (!(L.nMax >= 2 && L.nMax <= LOOP_MAX)) return tx("spec.theMaximumMustBe", { LOOP_MAX });
      if (L.nRound && !LOOP_ROUND.includes(L.nRound)) return tx("spec.roundNMustBe");
      const c = Expr.check(L.n || "", names(spec), { ...exprOpts(spec), want: "num" });
      if (!c.ok) return "N: " + (L.n ? c.error : tx("spec.empty3"));
    }
    else if (!(g.n >= 2 && g.n <= 200)) return tx("spec.theNumberOfSets");
    if (!g.source.points.length) return tx("spec.selectObjectsFirstDrawn");
    if (g.source.points.some(id => !byId(spec.points, id))) return tx("spec.somePointsOfThe");
    for (const id of g.source.links){ const l = byId(spec.links, id); if (!l) return tx("spec.noLink", { id }); if (!linkRefs(l).every(p => g.source.points.includes(p))) return tx("spec.anEndOfIs", { id }); }
    for (const id of g.source.shapes){ const s = byId(spec.shapes, id); if (!s || !s.links.every(l => g.source.links.includes(l))) return tx("spec.aLinkOfIs", { id }); }
    const j = g.join;
    if (j){
      if (!["share", "link"].includes(j.mode)) return tx("spec.wrongWayOfJoining");
      if (!g.source.points.includes(j.from) || !g.source.points.includes(j.to)) return tx("spec.thePointsThatJoin");
      if (j.from === j.to) return tx("spec.theJoiningPointsMust");
    }
    return null;
  }
  // ตัวนับ i (รอบ 5b) = ลำดับของชุดที่กำลังวาง (ต้นฉบับ 0, ชุดถัดไป 1, 2, …) — แทนเป็นตัวเลขในนิยามของสมาชิก (evaluate / C# ไม่ต้องรู้จัก i)
  const withI = (e, k) => String(e).replace(/\bi\b/g, `(${k})`);
  // จุด p (ของชุดต้นฉบับ) ในชุดที่ k (join share: จุด to ของชุด k = จุด from ของชุด k−1)
  function arraySetPoint(spec, g, p, k){
    if (k === 0) return p;
    const j = g.join, share = j && j.mode === "share";
    if (share && p === j.to) return arraySetPoint(spec, g, j.from, k - 1);
    const src = g.source.points.filter(id => !(share && id === j.to));
    const i = src.indexOf(p);
    return i < 0 || !g.members[k - 1] ? null : g.members[k - 1].points[i];
  }
  // lastOf ของ Array นี้: รายการ = จุดเดียวกันจากชุดสุดท้ายย้อนถึงต้นฉบับ (เรียกหลังสร้าง / แก้จำนวนชุด)
  function refreshLastOf(spec, g){
    for (const p of spec.points) if (p.def.type === "lastOf" && p.def.array === g.id){
      const list = []; for (let k = g.n - 1; k >= 0; k--){ const id = arraySetPoint(spec, g, p.def.point, k); if (id && !list.includes(id)) list.push(id); }
      p.def.points = list;
    }
  }
  // สร้างจุด "ชุดสุดท้าย" ของจุด p ใน Array (aux = ปลายจริง ต่อ link จริงได้แบบ firstOf) · คืน id หรือ { error }
  function addLastOf(spec, arrayId, p, opt){
    const g = byId(spec.arrays || [], arrayId);
    if (!g) return { error: tx("spec.noArray2", { arrayId }) };
    if (!g.source.points.includes(p)) return { error: tx("spec.isNotAPoint", { p, arrayId }) };
    const id = addPoint(spec, { type: "lastOf", array: arrayId, point: p, points: [] }, (opt && opt.codes) || [], !(opt && opt.aux === false));
    refreshLastOf(spec, g);
    return id;
  }
  // สร้างสมาชิกชุดที่ 2..n (ต่อท้าย spec)
  function buildArray(spec, g){
    const src = g.source, j = g.join, share = j && j.mode === "share";
    const P = spec.points.filter(p => src.points.includes(p.id)), Lk = spec.links.filter(l => src.links.includes(l.id)), S = spec.shapes.filter(s => src.shapes.includes(s.id));
    let prev = Object.fromEntries(src.points.map(id => [id, id]));
    g.members = [];
    for (let k = 1; k < g.n; k++){
      const map = {}, lmap = {}, mem = { points: [], links: [], shapes: [] };
      if (share) map[j.to] = prev[j.from];
      for (const p of P){
        if (share && p.id === j.to) continue;
        const id = addPoint(spec, { type: "delta", from: prev[p.id], dx: withI(g.dx, k), dy: withI(g.dy, k) }, p.codes.slice(), isAux(p));
        if (p.branch) byId(spec.points, id).branch = p.branch;
        map[p.id] = id; mem.points.push(id);
      }
      const m = id => map[id] || id;
      for (const l of Lk){
        const c = JSON.parse(JSON.stringify(l));
        if (c.points) c.points = c.points.map(m);
        for (const key of ["from", "to", "via", "corner"]) if (c[key]) c[key] = m(c[key]);
        c.id = nextId(spec, "L");
        spec.links.push(c); lmap[l.id] = c.id; mem.links.push(c.id);
      }
      // เส้นอ้างอิงของ Clipped Surface Link ในชุด = ของชุดนั้น
      for (const id of mem.links){ const c = byId(spec.links, id); if (c.refLink && lmap[c.refLink]) c.refLink = lmap[c.refLink]; }
      for (const s of S){
        const id = addShape(spec, s.links.map(l => lmap[l] || l)), ns = byId(spec.shapes, id);
        ns.codes = s.codes.slice(); if (s.branch) ns.branch = s.branch;
        mem.shapes.push(id);
      }
      if (j && j.mode === "link"){
        const id = nextId(spec, "L");
        spec.links.push({ id, points: [prev[j.from], map[j.to]], codes: [] });
        mem.links.push(id);
      }
      g.members.push(mem);
      prev = { ...prev, ...map };
    }
    refreshLastOf(spec, g);
    return g;
  }
  // แก้ dx / dy: แก้นิยามจุดของสมาชิกทุกชุด (id เดิม — ของที่อ้างสมาชิกไม่หลุด)
  function updateArray(spec, g, o){
    if ("dx" in o) g.dx = String(o.dx).trim() || "0";
    if ("dy" in o) g.dy = String(o.dy).trim() || "0";
    g.members.forEach((mem, i) => { for (const id of mem.points){ const p = byId(spec.points, id); if (p && p.def.type === "delta"){ p.def.dx = withI(g.dx, i + 1); p.def.dy = withI(g.dy, i + 1); } } });
  }
  // เปลี่ยน N / วิธีต่อชุด: ลบสมาชิกแล้วสร้างใหม่ — มีของนอก array อ้างสมาชิกอยู่ = ไม่ทำ คืนรายการที่ขวาง
  function rebuildArray(spec, g, o){
    const P = new Set(g.members.flatMap(m => m.points)), L = new Set(g.members.flatMap(m => m.links)), S = new Set(g.members.flatMap(m => m.shapes));
    const block = spec.points.filter(p => !P.has(p.id) && !(p.def.type === "lastOf" && p.def.array === g.id) && refs(p.def).some(r => P.has(r))).map(p => p.id)
      .concat(spec.links.filter(l => !L.has(l.id) && (linkRefs(l).some(r => P.has(r)) || L.has(l.refLink))).map(l => l.id))
      .concat(spec.shapes.filter(s => !S.has(s.id) && s.links.some(l => L.has(l))).map(s => s.id));
    if (block.length) return { block };
    const next = { ...g, n: "n" in o ? Math.round(+o.n) : g.n, join: "join" in o ? o.join : g.join };
    // Loop: เปิด / ปิด / แก้ nMax (o.loop = { n, nMax, nRound } | null)
    if ("loop" in o){ if (o.loop) setLoop(next, o.loop); else { delete next.loop; } }
    const err = arrayIssue(spec, next);
    if (err) return { error: err };
    spec.points = spec.points.filter(p => !P.has(p.id));
    spec.links = spec.links.filter(l => !L.has(l.id));
    spec.shapes = spec.shapes.filter(s => !S.has(s.id));
    g.n = next.n; g.join = next.join;
    if (next.loop) g.loop = next.loop; else delete g.loop;
    buildArray(spec, g);
    // display data of members that no longer exist (fewer sets) is removed, not left behind (round 10 M3).
    // Member ids are handed out again on every rebuild, so data bound to a removed member could not come back reliably anyway.
    return { block: [], lostDisplay: pruneDisplay(spec) };
  }
  // array ที่ object นี้เป็นส่วนหนึ่ง (ต้นฉบับหรือสมาชิก)
  function arrayOf(spec, type, id){
    const key = type === "point" ? "points" : type === "link" ? "links" : "shapes";
    return (spec.arrays || []).find(g => g.source[key].includes(id) || g.members.some(m => m[key].includes(id))) || null;
  }

  // ---------- Clipped Surface Link (รอบ 4c) ----------
  // link ตามผิวดินจาก from ถึง to ไม่เกินเส้นอ้างอิง — o = { refLink | refLevel, side: "below" | "above", codes, codesGround, codesLine, target, aux }
  //   คืน { link } หรือ { error }
  function addFollowClipped(spec, from, to, o){
    o = o || {};
    if (!byId(spec.points, from) || !byId(spec.points, to) || from === to) return { error: tx("spec.chooseDifferentStartAnd") };
    if (o.refLink){
      const rl = byId(spec.links, o.refLink);
      if (!rl || !rl.points || rl.type) return { error: tx("spec.theReferenceLineMust") };
    } else if (o.refLevel == null || String(o.refLevel).trim() === "") return { error: tx("spec.chooseAReferenceLine") };
    const l = { id: nextId(spec, "L"), type: "followClipped", from, to, target: o.target || (spec.targets[0] || {}).name || "TargetSurface",
                ...(o.refLink ? { refLink: o.refLink } : { refLevel: String(o.refLevel).trim() }), side: o.side === "above" ? "above" : "below",
                codes: (o.codes || []).slice(), codesGround: (o.codesGround || []).slice(), codesLine: (o.codesLine || []).slice(), ...(o.aux ? { auxiliary: true } : {}) };
    spec.links.push(l);
    return { link: l.id };
  }

  // ---------- Extend to Surface (รอบ 4c) ----------
  // ต่อ link เส้นตรง id ที่ปลาย end ลงถึงดิน (เมื่อปลายลอย): จุด extendToGround + link ต่อ (optional ใน shape, code = code ของเส้นเดิม)
  //   + จุด "ปลายจริง" (firstOf [จุดต่อ, end] auxiliary) · opt.rewire (ปกติ true) = link อื่นที่ต่อที่ end ย้ายไปต่อที่ปลายจริง
  //   shape ที่ใช้เส้นเดิม = แทรก link ต่อถัดจากเส้นเดิม → shape เดียวปิดได้ทั้งตอนต่อ / ไม่ต่อ
  //   opt = { codes (ของ link ต่อ), pointCodes, target, maxDistance, rewire } · คืน { point, link, tip, rewired } หรือ { error }
  function addExtendToGround(spec, id, end, opt){
    opt = opt || {};
    const l = byId(spec.links, id), e = straightEnds(l);
    if (!e) return { error: tx("spec.extendToSurfaceWorks") };
    if (!e.includes(end)) return { error: tx("spec.isNotAnEnd", { end, id }) };
    const along = e.find(p => p !== end);
    if (!along) return { error: tx("spec.theLinkHasZero") };
    const target = opt.target || (spec.targets[0] || {}).name || "TargetSurface";
    const aux = isAux(l);
    const P = addPoint(spec, { type: "extendToGround", from: end, along, target, maxDistance: String(opt.maxDistance ?? "50") }, (opt.pointCodes || []).slice(), aux);
    const nl = { id: nextId(spec, "L"), points: [end, P], codes: (opt.codes || l.codes || []).slice(), optional: true, ...(aux ? { auxiliary: true } : {}) };
    spec.links.splice(spec.links.indexOf(l) + 1, 0, nl);
    const tip = addPoint(spec, { type: "firstOf", points: [P, end] }, [], true);
    if (l.branch) for (const o of [byId(spec.points, P), nl, byId(spec.points, tip)]) o.branch = l.branch;
    // link อื่นที่ต่อที่ end -> ต่อที่ปลายจริงแทน
    const rewired = [];
    if (opt.rewire !== false)
      for (const o of spec.links){
        if (o === l || o === nl || (aux && !isAux(o))) continue;     // เส้นเดิมเป็น aux: ไม่ย้าย link จริง (ปลายจริงมีจุด aux = ต่อไม่ได้)
        if (o.points && o.points.includes(end)){ o.points = o.points.map(p => p === end ? tip : p); rewired.push(o.id); }
        else if (!o.points && (o.from === end || o.to === end) && !isArc(o)){ if (o.from === end) o.from = tip; if (o.to === end) o.to = tip; rewired.push(o.id); }
      }
    // shape: แทรก link ต่อระหว่างเส้นเดิมกับขอบถัดไปที่ต่อที่ปลายนั้น
    for (const s of spec.shapes){
      const i = s.links.indexOf(id), n = s.links.length;
      if (i < 0) continue;
      const nb = k => byId(spec.links, s.links[(k + n) % n]);
      const atTip = o => !!o && linkEnds(o).includes(tip);
      if (atTip(nb(i - 1)) && !atTip(nb(i + 1))) s.links.splice(i, 0, nl.id);
      else s.links.splice(i + 1, 0, nl.id);
    }
    if (spec.polygons) spec.polygons = spec.polygons.filter(g => !g.links.includes(id) && !g.links.some(x => rewired.includes(x)));
    return { point: P, link: nl.id, tip, rewired };
  }

  // ---------- สลับ Auxiliary ----------
  // แผนสลับ point / link: { points, links (รวม link จริงที่ต้องเป็น aux ด้วยเพราะปลายเป็นจุดที่จะเป็น aux), hitLinks, shapes (ที่ต้องเอา link ออก) }
  function auxPlan(spec, objs, on){
    const P = new Set(objs.filter(o => o.type === "dpt").map(o => o.id)), L = new Set(objs.filter(o => o.type === "dlink").map(o => o.id));
    const hitLinks = on ? spec.links.filter(l => !isAux(l) && !L.has(l.id) && linkEnds(l).some(e => P.has(e))).map(l => l.id) : [];
    hitLinks.forEach(id => L.add(id));
    const shapes = on ? spec.shapes.filter(s => s.links.some(id => L.has(id))).map(s => s.id) : [];
    return { points: [...P], links: [...L], hitLinks, shapes };
  }
  // ทำตามแผน: ตั้ง / เอา auxiliary ออก (codes ไม่ลบ) · on = เอา link ออกจาก shape ในแผน + polygon ที่เสีย link เลิกเป็น polygon
  function applyAux(spec, plan, on){
    const P = new Set(plan.points), L = new Set(plan.links);
    for (const o of spec.points.filter(p => P.has(p.id)).concat(spec.links.filter(l => L.has(l.id)))){
      delete o.construction;
      if (on) o.auxiliary = true; else delete o.auxiliary;
    }
    if (on && plan.shapes.length){
      for (const s of spec.shapes) if (plan.shapes.includes(s.id)) s.links = s.links.filter(id => !L.has(id));
      if (spec.polygons) spec.polygons = spec.polygons.filter(g => !g.links.some(id => L.has(id)));
    }
  }

  // round 17b: "On the line between 2 points" Mode ratio t <-> distance dl · len = |a b| now (null = unknown)
  //   plain numbers are converted (dl = t · len, t = dl / len); anything else keeps its text -> { def, converted }
  function betweenMode(d, mode, len){
    const from = d.mode === "dl" ? "dl" : "t", to = mode === "dl" ? "dl" : "t";
    if (from === to) return { def: { ...d }, converted: true };
    const text = String((from === "dl" ? d.dl : d.t) ?? "").trim(), v = Number(text);
    const ok = text !== "" && isFinite(v) && len != null && len > 1e-9;
    const out = { ...d };
    delete out.t; delete out.dl; delete out.mode;
    const val = !ok ? (text || (to === "dl" ? "0" : "0.5")) : String(+(to === "dl" ? v * len : v / len).toPrecision(12));
    if (to === "dl"){ out.mode = "dl"; out.dl = String(val); } else out.t = String(val);
    return { def: out, converted: ok || text === "" };
  }

  // ---------- Offset Edges sets (round 17 · docs/prompts/prompt-17-design.md) ----------
  // spec.offsetSets = [{ id: "O1", side: 1 | -1 (left / right of each chain's travel direction, Side = Right frame), join: "miter" | "none",
  //                      distance (expression), linkCode, pointCode, aux, chains: [{ closed, edges: [{ link, rev, distance?, extStart?, extEnd? }] }],
  //                      made: { key: id }, free?: ["L2>L3", …] (round 17b: corners not joined although join = "miter") }]
  // The set keeps the meaning; its lines are ordinary points / links (offset, intersect, alongLine) rebuilt by buildOffsetSet with one stable
  // id per key: "L2.a" / "L2.b" offset ends of edge L2 (travel order), "L2>L3" miter corner, "L2.s" / "L2.e" extended ends, "L2.l" the line.
  const OSET_SHARP = 10;
  const OSET_CTX = { values: {}, codeParams: [], codePoints: [], surface: null, extendEnds: true, layout: true };
  let osetBusy = false;                                   // removeCascade called by a rebuild: no set hook
  const isStraightLink = l => !!(l && l.points && !l.type);
  const zeroText = v => /^[+-]?(0+(\.0*)?|\.0+)$/.test(String(v).trim());
  const extOn = v => v != null && String(v).trim() !== "" && !zeroText(v);
  const edgeEnds = (spec, e) => { const l = byId(spec.links, e.link); return !l || !l.points ? null : e.rev ? [l.points[1], l.points[0]] : [l.points[0], l.points[1]]; };
  const edgeDist = (g, e) => e.distance != null && String(e.distance).trim() !== "" ? String(e.distance).trim() : g.distance;
  // the set and key of a derived object (or null)
  function offsetSetOf(spec, id){
    for (const g of spec.offsetSets || []) for (const k of Object.keys(g.made || {})) if (g.made[k] === id) return { set: g, key: k };
    return null;
  }
  // the sets that use link id as a source edge
  const offsetSetsOfSource = (spec, id) => (spec.offsetSets || []).filter(g => g.chains.some(c => c.edges.some(e => e.link === id)));
  // chosen links -> chains joined end to end: { chains: [{ closed, edges: [{ link, rev }] }], skipped: [{ id, why }] } or { error }
  //   a chain runs in the stored direction of its first chosen link · arcs / follow-surface / auxiliary links are skipped with a reason
  function offsetChains(spec, ids){
    const skipped = [], use = [];
    for (const id of ids || []){
      if (use.includes(id) || skipped.some(x => x.id === id)) continue;
      const l = byId(spec.links, id);
      if (!l) skipped.push({ id, why: tx("spec.oset.noLink") });
      else if (!isStraightLink(l)) skipped.push({ id, why: tx("spec.oset.notStraight") });
      else if (isAux(l)) skipped.push({ id, why: tx("spec.oset.auxLink") });
      else use.push(id);
    }
    const at = {};
    for (const id of use) for (const p of byId(spec.links, id).points) (at[p] ||= []).push(id);
    const fork = Object.keys(at).find(p => at[p].length > 2);
    if (fork) return { error: tx("spec.oset.branching", { p: fork, v1: at[fork].join(", ") }) };
    const done = new Set(), chains = [];
    for (const first of use){
      if (done.has(first)) continue;
      const l0 = byId(spec.links, first);
      // walk back from the start of the first link to the start of the chain (or round a loop)
      let cur = first, node = l0.points[0], closed = false;
      const seen = new Set([first]);
      for (;;){
        const nx = (at[node] || []).find(x => x !== cur);
        if (!nx) break;
        if (nx === first){ closed = true; break; }
        if (seen.has(nx)) break;
        seen.add(nx);
        const ln = byId(spec.links, nx);
        node = ln.points[0] === node ? ln.points[1] : ln.points[0];
        cur = nx;
      }
      const edges = [];
      let lk = closed ? first : cur, nd = closed ? l0.points[0] : node;
      while (lk && !done.has(lk)){
        done.add(lk);
        const l = byId(spec.links, lk), rev = l.points[0] !== nd;
        edges.push({ link: lk, rev });
        nd = rev ? l.points[0] : l.points[1];
        lk = (at[nd] || []).find(x => x !== lk && !done.has(x));
      }
      chains.push({ closed: closed && edges.length > 1, edges });
    }
    return { chains, skipped };
  }
  // signed area of a closed chain (counter-clockwise +) from evaluated positions in the drawn frame
  function chainArea(spec, ch, P){
    let a = 0;
    for (const e of ch.edges){
      const se = edgeEnds(spec, e), A = se && P[se[0]], B = se && P[se[1]];
      if (!A || !B || A.err || B.err) return 0;
      a += A.x * B.y - B.x * A.y;
    }
    return a / 2;
  }
  function reverseChain(ch){
    ch.edges = ch.edges.slice().reverse().map(e => {
      const x = { ...e, rev: !e.rev };
      delete x.extStart; delete x.extEnd;
      if (e.extEnd != null) x.extStart = e.extEnd;
      if (e.extStart != null) x.extEnd = e.extStart;
      return x;
    });
  }
  // offsetChains + closed chains turned counter-clockwise (Side = Right frame) so that side 1 = Inside · an open chain whose links are all
  // edges of one shape (the two long sides of a pile) runs the way that shape's outline runs counter-clockwise, so side 1 = Inside too
  //   chain.inside = true when "left" means Inside (closed or part of a shape)
  function offsetChainsOriented(spec, ids, ctx){
    const c = offsetChains(spec, ids);
    if (c.error) return c;
    let r = null;
    const pos = () => r || (r = evaluate(spec, ctx || OSET_CTX));
    for (const ch of c.chains){
      if (ch.closed){
        if (chainArea(spec, ch, pos().pts) * pos().flip < 0) reverseChain(ch);
        ch.inside = true;
        continue;
      }
      const L = ch.edges.map(e => e.link);
      for (const s of spec.shapes){
        if (!L.every(id => s.links.includes(id))) continue;
        const loop = offsetChains(spec, s.links);
        if (loop.error || loop.skipped.length || loop.chains.length !== 1 || !loop.chains[0].closed) continue;
        const lc = loop.chains[0];
        if (chainArea(spec, lc, pos().pts) * pos().flip < 0) reverseChain(lc);
        const e0 = lc.edges.find(e => e.link === ch.edges[0].link);
        if (e0 && e0.rev !== ch.edges[0].rev) reverseChain(ch);
        ch.inside = true;
        break;
      }
    }
    return c;
  }
  // derived objects of a set: { points: [{ key, def }], links: [{ key, a, b }], nodes: Set(keys) } · "@key" in a def = the id of that key
  function osetPlan(spec, g, off, skip){
    const points = [], links = [], nodes = new Set();
    for (const ch of g.chains){
      const E = ch.edges, n = E.length;
      const ck = (i, j) => `${E[i].link}>${E[j].link}`;
      const joined = (i, j) => i >= 0 && j >= 0 && i !== j && g.join === "miter" && !skip.has(E[i].link) && !skip.has(E[j].link) && !off.has(ck(i, j));
      E.forEach((e, i) => {
        if (skip.has(e.link)) return;
        const se = edgeEnds(spec, e);
        if (!se) return;
        const K = e.link, d = edgeDist(g, e), p = i > 0 ? i - 1 : ch.closed ? n - 1 : -1, q = i + 1 < n ? i + 1 : ch.closed ? 0 : -1;
        points.push({ key: K + ".a", def: { type: "offset", a: se[0], b: se[1], end: "a", dist: d, side: g.side } });
        points.push({ key: K + ".b", def: { type: "offset", a: se[0], b: se[1], end: "b", dist: d, side: g.side } });
        let start = K + ".a", end = K + ".b";
        if (joined(p, i)) start = ck(p, i);
        else if (extOn(e.extStart)){ start = K + ".s"; points.push({ key: start, def: { type: "alongLine", from: `@${K}.a`, toward: `@${K}.b`, dist: String(e.extStart).trim(), clamp: true } }); }
        if (joined(i, q)){ end = ck(i, q); points.push({ key: end, def: { type: "intersect", a1: `@${K}.a`, a2: `@${K}.b`, b1: `@${E[q].link}.a`, b2: `@${E[q].link}.b` } }); }
        else if (extOn(e.extEnd)){ end = K + ".e"; points.push({ key: end, def: { type: "alongLine", from: `@${K}.b`, toward: `@${K}.a`, dist: String(e.extEnd).trim(), clamp: true } }); }
        nodes.add(start); nodes.add(end);
        links.push({ key: K + ".l", a: start, b: end });
      });
    }
    return { points, links, nodes };
  }
  // the branch of the derived objects: the one branch shared by every source link (else always occurs)
  function osetBranch(spec, g){
    const bs = new Set(g.chains.flatMap(c => c.edges).map(e => (byId(spec.links, e.link) || {}).branch || null));
    return bs.size === 1 ? [...bs][0] : null;
  }
  // write the plan into the spec: reuse the id of each key, new keys get new ids, keys no longer planned are removed -> removed ids
  //   codes: the set's code when it has one; else the codes already on a reused object stay (set by hand)
  function osetApply(spec, g, plan){
    const old = g.made || {}, made = {}, br = osetBranch(spec, g);
    const isP = id => !!byId(spec.points, id), isL = id => !!byId(spec.links, id);
    for (const x of plan.points) made[x.key] = old[x.key] && isP(old[x.key]) ? old[x.key] : addPoint(spec, { type: "origin" }, [], false);
    const res = v => typeof v === "string" && v[0] === "@" ? made[v.slice(1)] : v;
    for (const x of plan.points){
      const o = byId(spec.points, made[x.key]), node = plan.nodes.has(x.key), was = old[x.key] === made[x.key];
      const def = {};
      for (const k of Object.keys(x.def)) def[k] = res(x.def[k]);
      o.def = def;
      o.codes = node && !g.aux && g.pointCode ? [g.pointCode] : was ? o.codes || [] : [];
      if (g.aux || !node) o.auxiliary = true; else delete o.auxiliary;
      if (br) o.branch = br; else delete o.branch;
    }
    for (const x of plan.links){
      const a = made[x.a], b = made[x.b];
      let id = old[x.key] && isL(old[x.key]) ? old[x.key] : null;
      if (!id) id = addLink(spec, a, b, { points: [a, b] });
      made[x.key] = id;
      const l = byId(spec.links, id), was = old[x.key] === id;
      l.points = [a, b];
      l.codes = g.linkCode ? [g.linkCode] : was ? l.codes || [] : [];
      if (g.aux) l.auxiliary = true; else delete l.auxiliary;
      if (br) l.branch = br; else delete l.branch;
    }
    g.made = made;
    const keep = new Set(Object.values(made)), drop = Object.values(old).filter(id => !keep.has(id));
    const removed = [];
    osetBusy = true;
    try{ for (const id of drop) if (isP(id) || isL(id)) removed.push(...removeCascade(spec, isP(id) ? "point" : "link", id)); }
    finally{ osetBusy = false; }
    return removed;
  }
  // round 17b: the corner keys of a set in chain order ("A>B" = end of edge A / start of edge B, travel order; closed: last>first too)
  function osetCorners(g){
    const out = [];
    for (const ch of g.chains){
      const E = ch.edges;
      for (let i = 0; i + 1 < E.length; i++) out.push(`${E[i].link}>${E[i + 1].link}`);
      if (ch.closed && E.length > 1) out.push(`${E[E.length - 1].link}>${E[0].link}`);
    }
    return out;
  }
  // g.free in chain order, only real corners, no duplicates; empty = no key (old files stay as they were)
  function osetCleanFree(g){
    if (!g.free) return;
    const want = new Set(g.free), list = osetCorners(g).filter(k => want.has(k));
    if (list.length) g.free = list; else delete g.free;
  }
  // a corner's state: "joined" | "free" (user) | "none" (set-wide None) | null (not a corner of the set)
  function offsetCornerState(g, key){
    if (!osetCorners(g).includes(key)) return null;
    if (g.join === "none") return "none";
    return (g.free || []).includes(key) ? "free" : "joined";
  }
  // (re)build the derived objects of set g (already in spec.offsetSets): Miter corners that are parallel or sharper than
  // 10 × distance (current values in ctx, default = Layout with default values) become None · zero-length edges are skipped
  //   -> { warnings, removed }
  function buildOffsetSet(spec, g, ctx){
    ctx = ctx || OSET_CTX;
    const warnings = [], skip = new Set(), off = new Set();
    // round 17b: corners the user freed (g.free) are not joined, without a warning · keys no longer corners of the set are dropped
    osetCleanFree(g);
    if (g.join === "miter") for (const k of g.free || []) off.add(k);
    const r0 = evaluate(spec, ctx);
    for (const ch of g.chains) for (const e of ch.edges){
      const se = edgeEnds(spec, e), A = se && r0.pts[se[0]], B = se && r0.pts[se[1]];
      if (A && B && !A.err && !B.err && Math.hypot(B.x - A.x, B.y - A.y) < 1e-9){ skip.add(e.link); warnings.push(tx("spec.oset.zeroEdge", { id: g.id, link: e.link })); }
    }
    if (g.join === "miter"){
      const test = JSON.parse(JSON.stringify(spec)), tg = test.offsetSets.find(x => x.id === g.id);
      osetApply(test, tg, osetPlan(test, tg, off, skip));
      const r = evaluate(test, ctx);
      for (const key of Object.keys(tg.made)){
        if (!key.includes(">") || off.has(key)) continue;
        const q = r.pts[tg.made[key]], ka = key.split(">")[0];
        const e = tg.chains.flatMap(c => c.edges).find(x => x.link === ka), se = edgeEnds(test, e);
        const C = r.pts[se[1]], A = r.pts[tg.made[ka + ".b"]];
        if (!q || q.err){ off.add(key); warnings.push(tx("spec.oset.parallelCorner", { id: g.id, corner: key.replace(">", " / ") })); continue; }
        if (C && A && !C.err && !A.err && Math.hypot(q.x - C.x, q.y - C.y) > OSET_SHARP * Math.hypot(A.x - C.x, A.y - C.y) + 1e-9){
          off.add(key); warnings.push(tx("spec.oset.sharpCorner", { id: g.id, corner: key.replace(">", " / "), n: OSET_SHARP }));
        }
      }
    }
    const removed = osetApply(spec, g, osetPlan(spec, g, off, skip));
    return { warnings, removed };
  }
  // new set from chosen links · o = { distance, side (1 | -1), inside?, join, linkCode, pointCode, aux } -> { set, skipped, warnings } or { error }
  function addOffsetSet(spec, ids, o, ctx){
    o = o || {};
    const D = String(o.distance ?? "").trim();
    if (!D) return { error: tx("spec.enterTheOffsetDistance") };
    if (zeroText(D)) return { error: tx("spec.oset.zeroDistance") };
    const c = offsetChainsOriented(spec, ids, ctx);
    if (c.error) return { error: c.error };
    if (!c.chains.length) return { error: tx("spec.oset.nothing", { v1: c.skipped.map(x => `${x.id} (${x.why})`).join(", ") || "-" }) };
    spec.offsetSets = spec.offsetSets || [];
    let k = 0; for (const x of spec.offsetSets){ const m = /^O(\d+)$/.exec(x.id); if (m) k = Math.max(k, +m[1]); }
    const side = o.inside != null ? (o.inside ? 1 : -1) : o.side === -1 ? -1 : 1;
    for (const ch of c.chains) delete ch.inside;
    const g = { id: "O" + (k + 1), side, join: o.join === "none" ? "none" : "miter", distance: D,
                linkCode: String(o.linkCode || "").trim(), pointCode: String(o.pointCode || "").trim(), aux: !!o.aux, chains: c.chains, made: {} };
    spec.offsetSets.push(g);
    const b = buildOffsetSet(spec, g, ctx);
    return { set: g.id, skipped: c.skipped, warnings: c.skipped.map(x => tx("spec.oset.skipped", { link: x.id, why: x.why })).concat(b.warnings) };
  }
  // change a set: { distance, side, join, linkCode, pointCode, aux, edges: [{ link, distance?, extStart?, extEnd? }] } (edge fields: "" / null = clear)
  function updateOffsetSet(spec, id, patch, ctx){
    const g = (spec.offsetSets || []).find(x => x.id === id);
    if (!g) return { error: tx("spec.oset.noSet", { id }) };
    patch = patch || {};
    if (patch.distance != null){
      const D = String(patch.distance).trim();
      if (!D) return { error: tx("spec.enterTheOffsetDistance") };
      if (zeroText(D)) return { error: tx("spec.oset.zeroDistance") };
      g.distance = D;
    }
    if (patch.side != null) g.side = patch.side === -1 ? -1 : 1;
    if (patch.join != null) g.join = patch.join === "none" ? "none" : "miter";
    for (const k of ["linkCode", "pointCode"]) if (patch[k] != null) g[k] = String(patch[k]).trim();
    if (patch.aux != null) g.aux = !!patch.aux;
    // round 17b: free = the whole list of freed corners (keys as in made: "L2>L3")
    if (patch.free != null){
      if (!Array.isArray(patch.free)) return { error: tx("spec.oset.freeList") };
      const ok = new Set(osetCorners(g)), bad = patch.free.find(k => !ok.has(String(k)));
      if (bad != null) return { error: tx("spec.oset.noCorner", { id, corner: String(bad) }) };
      g.free = patch.free.map(String);
      osetCleanFree(g);
    }
    const all = g.chains.flatMap(c => c.edges);
    for (const ep of patch.edges || []){
      const e = all.find(x => x.link === ep.link);
      if (!e) return { error: tx("spec.oset.noEdge", { id, link: ep.link }) };
      for (const k of ["distance", "extStart", "extEnd"]) if (k in ep){
        const v = ep[k] == null ? "" : String(ep[k]).trim();
        if (v) e[k] = v; else delete e[k];
      }
    }
    return buildOffsetSet(spec, g, ctx);
  }
  // round 17b: one corner joined / free (a thin op over updateOffsetSet)
  function setOffsetCorner(spec, id, key, how, ctx){
    const g = (spec.offsetSets || []).find(x => x.id === id);
    if (!g) return { error: tx("spec.oset.noSet", { id }) };
    if (how !== "joined" && how !== "free") return { error: tx("spec.oset.cornerHow") };
    if (!osetCorners(g).includes(key)) return { error: tx("spec.oset.noCorner", { id, corner: String(key) }) };
    const free = (g.free || []).filter(k => k !== key).concat(how === "free" ? [key] : []);
    return updateOffsetSet(spec, id, { free }, ctx);
  }
  // Detach: the record goes, the points / links stay as ordinary objects
  function detachOffsetSet(spec, id){
    if (!(spec.offsetSets || []).some(x => x.id === id)) return { error: tx("spec.oset.noSet", { id }) };
    spec.offsetSets = spec.offsetSets.filter(x => x.id !== id);
    if (!spec.offsetSets.length) delete spec.offsetSets;
    return { set: id };
  }
  // Delete set: the record and its derived objects -> removed ids
  function removeOffsetSet(spec, id){
    const g = (spec.offsetSets || []).find(x => x.id === id);
    if (!g) return { error: tx("spec.oset.noSet", { id }) };
    detachOffsetSet(spec, id);
    const removed = [];
    osetBusy = true;
    try{
      for (const oid of Object.values(g.made)){
        const k = byId(spec.points, oid) ? "point" : byId(spec.links, oid) ? "link" : null;
        if (k) removed.push(...removeCascade(spec, k, oid));
      }
    }finally{ osetBusy = false; }
    return { set: id, removed };
  }
  // after removeCascade: a set that lost source links drops those edges (chains split there) and is rebuilt · a set that lost a
  // derived object while its sources exist is detached · -> { removed (more ids), notes: [{ set, kind: "edges" | "detached" | "empty", links }] }
  function osetAfterRemove(spec, goneLinks){
    const removed = [], notes = [];
    for (const g of (spec.offsetSets || []).slice()){
      const lost = new Set(g.chains.flatMap(c => c.edges).map(e => e.link).filter(l => goneLinks.has(l) || !byId(spec.links, l)));
      const explained = k => k.split(">").some(part => lost.has(part.split(".")[0]));
      const madeGone = Object.keys(g.made).filter(k => !byId(spec.points, g.made[k]) && !byId(spec.links, g.made[k]));
      if (madeGone.some(k => !explained(k))){ detachOffsetSet(spec, g.id); notes.push({ set: g.id, kind: "detached" }); continue; }
      if (!lost.size) continue;
      const chains = [];
      for (const ch of g.chains){
        if (!ch.edges.some(e => lost.has(e.link))){ chains.push(ch); continue; }
        let E = ch.edges;
        if (ch.closed){ const i = E.findIndex(e => lost.has(e.link)); E = E.slice(i + 1).concat(E.slice(0, i + 1)); }
        let run = [];
        for (const e of E){ if (lost.has(e.link)){ if (run.length) chains.push({ closed: false, edges: run }); run = []; } else run.push(e); }
        if (run.length) chains.push({ closed: false, edges: run });
      }
      g.chains = chains;
      if (!chains.length){ removed.push(...removeOffsetSet(spec, g.id).removed); notes.push({ set: g.id, kind: "empty", links: [...lost] }); continue; }
      removed.push(...buildOffsetSet(spec, g, null).removed);
      notes.push({ set: g.id, kind: "edges", links: [...lost] });
    }
    return { removed, notes };
  }
  // web-only notes (level "i", not in C#) on the evaluated sets: sharp miter, distance 0, offset passing the opposite edge
  function osetNotes(spec, g, pts, issues){
    const P = id => { const q = pts[id]; return q && !q.err ? q : null; };
    const note = msg => issues.push({ level: "i", obj: g.id, msg });
    const E = g.chains.flatMap(c => c.edges);
    let zero = false, cross = false;
    for (const e of E){
      const se = edgeEnds(spec, e), A = P(g.made[e.link + ".a"]), S0 = se && P(se[0]), S1 = se && P(se[1]);
      if (A && S0 && Math.hypot(A.x - S0.x, A.y - S0.y) < 1e-9) zero = true;
      const l = byId(spec.links, g.made[e.link + ".l"]), N0 = l && P(l.points[0]), N1 = l && P(l.points[1]);
      if (N0 && N1 && S0 && S1 && (N1.x - N0.x) * (S1.x - S0.x) + (N1.y - N0.y) * (S1.y - S0.y) < -1e-12) cross = true;
    }
    for (const key of Object.keys(g.made)){
      if (!key.includes(">")) continue;
      const q = P(g.made[key]), ka = key.split(">")[0], e = E.find(x => x.link === ka), se = e && edgeEnds(spec, e);
      const C = se && P(se[1]), A = P(g.made[ka + ".b"]);
      if (q && C && A && Math.hypot(q.x - C.x, q.y - C.y) > OSET_SHARP * Math.hypot(A.x - C.x, A.y - C.y) + 1e-9)
        note(tx("spec.oset.sharpNow", { id: g.id, corner: key.replace(">", " / "), n: OSET_SHARP }));
    }
    if (zero) note(tx("spec.oset.zeroNow", { id: g.id }));
    if (cross) note(tx("spec.oset.passes", { id: g.id }));
  }

  // ---------- กลุ่มหมุน ----------
  const rotationOf = (spec, id) => (spec.rotations || []).find(g => g.points.includes(id)) || null;
  function addRotation(spec, opt){
    spec.rotations = spec.rotations || [];
    let k = 0; for (const g of spec.rotations){ const m = /^R(\d+)$/.exec(g.id); if (m) k = Math.max(k, +m[1]); }
    const g = { id: "R" + (k + 1), pivot: opt.pivot, angle: String(opt.angle), points: opt.points.slice() };
    spec.rotations.push(g);
    return g;
  }

  return { setParamBounds, paramBoundsIssue, exprOpts, caseMatch, branchLabel, offLabel, branchChain, branchRisks, freeName, addIf, addCutFill, branchObjects, condUses, renameCond, decisionTree, removeDecision, POINT_TYPES, MEASURES, EXPR_FIELDS, LINK_TYPES, LINK_EXPR_FIELDS, ARC_TYPES, SEG_DEFAULT, SEG_MIN, SEG_MAX, isArc,
           newSpec, specForImported, evaluate, makeGround, projectSeg, lineX, refs, linkEnds, linkRefs, byId,
           UNITS, unitOf, fmtUnit, fmtParam, parseUnitValue, setParamUnit, SIDE_OPTIONS, paramOptions, optionsText, parseOptions, slopeRead, slopeWrite, slopeMagnitude, LOOP_MAX, LOOP_DEFAULT, LOOP_ROUND, addLastOf, arraySetPoint, withI, isAux, isAuxPoint, isAlias, auxEnd, GROUND_OFF, addExtendToGround, addFollowClipped, clipPath, addArray, updateArray, rebuildArray, arrayOf, normalize, auxPlan, applyAux, nextId, names, addPoint, addLink, findLink, addShape, removeCascade, cleanDisplay, pruneDisplay, renameInNotes, cascadePreview, dependsOn,
           chainOrder, walkShape, polygonVertexDefs, addPolygon, updatePolygon, rebuildPolygon, polygonOf,
           tangentPoint, arcGeom, segCount, arcPoints, addFillet, addIntersect, addOffset, exprSlots, rotatePt, rotationOf, addRotation,
           offsetChains, offsetChainsOriented, offsetSetOf, offsetSetsOfSource, addOffsetSet, updateOffsetSet, detachOffsetSet, removeOffsetSet, buildOffsetSet, osetAfterRemove, OSET_SHARP,
           osetCorners, offsetCornerState, setOffsetCorner, betweenMode };
})();
if (typeof module !== "undefined") module.exports = Spec;

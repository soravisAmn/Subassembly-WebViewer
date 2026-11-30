// Annotations of a drawn subassembly (round 10 M2, docs/display.md): pure helpers, no DOM / state (runs in node).
//   spec.display.dims   = [{ id: "D1", kind: "h" | "v" | "aligned", a, b, offset, label: "auto" | <parameter> | null, decimals?,
//                            prefix?, suffix?, arrow?, size?, textAt? }]                       (round 18: the ? fields are optional)
//   spec.display.slopes = [{ id: "G1", link, format: "auto" | "ratio" | "ratioHV" | "percent" | "degrees", decimals?, size?, at? }]
//   spec.display.notes  = [{ id: "N1", text, at: { point, dx, dy } | { x, y }, leader: null | <point id> | { x, y }, size?, arrow? }]
//                          (text may hold {expression}; round 18: a floating text / free leader tip = { x, y } in the Side = Right frame)
//   round 18b: spec.display.angles = [{ id: "A1", a, v, b, r?, decimals?, size? }]    (angle at v between v->a and v->b, 0-180)
//              spec.display.radii  = [{ id: "R1", link, decimals?, prefix?, size?, at? }] (an arc link: arc3 / arcR / fillet)
//              spec.display.levels = [{ id: "E1", point, dx, dy, decimals?, prefix?, size? }] (the point's Y)
// Missing optional fields take the Format defaults of the style file (annDefaults: dim.decimals / arrow / prefix / suffix,
// slope.format, text.size), else the built-in ones (round 18, docs/prompts/prompt-18-design.md §3).
// Project-level (cross-item, round 10 M3): the project file's display.dims with refs { item, point } (see "project-level" below).
// Annotations are bound to point / link ids (never coordinates), so they follow parameters, scenarios, branches and Side.
// Coordinates here are the evaluated ones (Spec.evaluate: pts / links, already mirrored for Side = Left).
// offset is stored in the Side = Right frame: the distance of the dimension line from the middle of the two points
//   (h: up +, v: outward +, aligned: to the left of a -> b in the Right frame). Side Left mirrors it with F = -1.
// Web only: the generated C# ignores spec.display.
"use strict";
const Display = (() => {
  const KINDS = ["h", "v", "aligned"];
  const SLOPE_FORMATS = ["auto", "ratio", "ratioHV", "percent", "degrees"];
  const ARROWS = ["tick", "arrow", "dot"];
  // built-in Format defaults (round 18): used when neither the annotation nor the style file says otherwise
  const DEFAULTS = { decimals: 2, arrow: "arrow", prefix: "", suffix: "", slopeFormat: "ratio" };
  const SLOPE_DECIMALS = { ratio: 2, ratioHV: 2, percent: 1, degrees: 1 };
  const AUTO_SLOPE = 0.05;            // auto: steeper than 5 % -> 1:x, else % (user answer 6)
  const DECIMALS = 2;                 // user answer 3
  const LISTS = { dim: "dims", slope: "slopes", note: "notes", angle: "angles", radius: "radii", level: "levels" };
  const PREFIX = { dim: "D", slope: "G", note: "N", angle: "A", radius: "R", level: "E" };
  // round 18b: built-in defaults of the new kinds (docs/prompts/prompt-18-design.md section 10)
  const ANGLE_R = 24, ANGLE_DECIMALS = 1, RADIUS_PREFIX = "R ", LEVEL_PREFIX = "EL ";

  const list = (spec, kind) => (spec && spec.display && Array.isArray(spec.display[LISTS[kind]]) ? spec.display[LISTS[kind]] : []);
  // every annotation of a spec: [{ kind: "dim" | "slope" | "note", ann }]
  const all = spec => Object.keys(LISTS).flatMap(kind => list(spec, kind).map(ann => ({ kind, ann })));
  const find = (spec, id) => all(spec).find(x => x.ann.id === id) || null;
  // next id of a kind (D1, G1, N1 …): never reused within a spec (display.seq keeps the highest one handed out; the Logic API updates it)
  function nextId(spec, kind){
    const seq = spec && spec.display && spec.display.seq;
    let k = +(seq && seq[PREFIX[kind]]) || 0;
    const re = new RegExp(`^${PREFIX[kind]}(\\d+)$`);
    for (const x of list(spec, kind)){ const m = re.exec(x.id || ""); if (m) k = Math.max(k, +m[1]); }
    return PREFIX[kind] + (k + 1);
  }
  // point / link ids an annotation is bound to
  function refs(kind, a){
    if (kind === "dim") return { points: [a.a, a.b], links: [] };
    if (kind === "slope") return { points: [], links: [a.link] };
    if (kind === "angle") return { points: [a && a.a, a && a.v, a && a.b].filter(x => typeof x === "string" && x), links: [] };
    if (kind === "radius") return { points: [], links: [a && a.link].filter(x => typeof x === "string" && x) };
    if (kind === "level") return { points: [a && a.point].filter(x => typeof x === "string" && x), links: [] };
    // note: only point ids (a floating text / a free leader tip { x, y } is bound to nothing); never throws on odd shapes
    const at = a && a.at && typeof a.at === "object" ? a.at : {};
    return { points: [at.point, a && a.leader].filter(x => typeof x === "string" && x), links: [] };
  }
  // ---------- round 18: Format defaults + optional fields ----------
  const isXY = o => !!o && typeof o === "object" && !Array.isArray(o) && typeof o.x === "number" && typeof o.y === "number" && isFinite(o.x) && isFinite(o.y);
  const isFloating = note => !!note && isXY(note.at) && typeof note.at.point !== "string";
  // the defaults of the style file (Style.parse result or null): { decimals, arrow, prefix, suffix, slopeFormat }
  function annDefaults(style){
    const d = style && style.dim && typeof style.dim === "object" ? style.dim : {}, g = style && style.slope && typeof style.slope === "object" ? style.slope : {};
    return { decimals: Number.isInteger(d.decimals) && d.decimals >= 0 && d.decimals <= 6 ? d.decimals : DEFAULTS.decimals,
             arrow: ARROWS.includes(d.arrow) ? d.arrow : DEFAULTS.arrow,
             prefix: typeof d.prefix === "string" ? d.prefix.slice(0, 20) : DEFAULTS.prefix,
             suffix: typeof d.suffix === "string" ? d.suffix.slice(0, 20) : DEFAULTS.suffix,
             slopeFormat: SLOPE_FORMATS.includes(g.format) ? g.format : DEFAULTS.slopeFormat };
  }
  const arrowOf = (a, defs) => ARROWS.includes(a && a.arrow) ? a.arrow : defs && ARROWS.includes(defs.arrow) ? defs.arrow : DEFAULTS.arrow;
  // per-object text size (whole px 6-48) or the style size
  const sizeOf = (a, base) => Number.isInteger(a && a.size) && a.size >= 6 && a.size <= 48 ? a.size : base;
  // fraction along a line (textAt of a dimension, at of a slope label): 0-1, default the middle
  const fracOf = v => typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
  // Dimension tool (decision 2): no Shift = aligned; Shift = h or v by the larger component of the mouse offset M from the middle
  //   of the two points (moved up / down = h, sideways = v), like DIMLINEAR
  function dimKindFor(A, B, M, shift){
    if (!shift) return "aligned";
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    return Math.abs(M.y - my) >= Math.abs(M.x - mx) ? "h" : "v";
  }
  const isStraight = l => !!l && Array.isArray(l.points) && l.points.length === 2 && !l.type;

  // ---------- auto parameter label (decision 8) ----------
  // The two points are joined by one definition whose measured part is exactly one parameter name (a leading minus is allowed):
  //   delta dx (h) / dy (v) / dx or dy when the other is 0 (aligned) · slopeLength length measured dx (h) / dy (v) / along (aligned)
  //   · polar length (aligned). An expression such as Wcrest/2 -> no label.
  function paramName(spec, src){
    const m = /^\s*-?\s*\(?\s*([A-Za-z_]\w*)\s*\)?\s*$/.exec(String(src ?? ""));
    return m && (spec.params || []).some(p => p.name === m[1]) ? m[1] : null;
  }
  const isZero = v => v == null || /^\s*-?0*(\.0*)?\s*$/.test(String(v));
  function autoLabel(spec, dim){
    const byId = id => (spec.points || []).find(p => p.id === id);
    // a point in a rotate group (addRotateGroup): the rotation can change the measured component -> no auto label
    const rotated = new Set((spec.rotations || []).flatMap(g => g.points || []));
    if (rotated.has(dim.a) || rotated.has(dim.b)) return null;
    const origin = ((spec.points || []).find(p => p.def && p.def.type === "origin") || {}).id;
    for (const [p, other] of [[byId(dim.b), dim.a], [byId(dim.a), dim.b]]){
      if (!p || !p.def) continue;
      const d = p.def;
      if ((d.from || origin) !== other) continue;
      let src = null;
      if (d.type === "delta"){
        if (dim.kind === "h") src = d.dx;
        else if (dim.kind === "v") src = d.dy;
        else if (isZero(d.dy)) src = d.dx;
        else if (isZero(d.dx)) src = d.dy;
      } else if (d.type === "slopeLength"){
        const m = d.measure === "dx" ? "h" : d.measure === "dy" ? "v" : "aligned";
        if (m === dim.kind) src = d.length;
      } else if (d.type === "polar" && dim.kind === "aligned") src = d.length;
      const n = src != null ? paramName(spec, src) : null;
      if (n) return n;
    }
    return null;
  }
  // the label shown after the value: "auto" -> autoLabel, a parameter name -> that name, null -> none
  function labelOf(spec, dim){
    if (dim.label === undefined || dim.label === "auto") return autoLabel(spec, dim);
    return typeof dim.label === "string" && dim.label ? dim.label : null;
  }

  // ---------- values ----------
  const pt = (res, id) => { const q = res && res.pts && res.pts[id]; return q && !q.err && isFinite(q.x) && isFinite(q.y) ? q : null; };
  // the measured value (drawing units) or null when a point does not exist now
  function dimValue(spec, res, dim){
    const A = pt(res, dim.a), B = pt(res, dim.b);
    if (!A || !B) return null;
    const dx = B.x - A.x, dy = B.y - A.y;
    return dim.kind === "h" ? Math.abs(dx) : dim.kind === "v" ? Math.abs(dy) : Math.hypot(dx, dy);
  }
  // decimals of a dimension: its own, else the Format default (defs = annDefaults(style)), else 2
  const decOf = (dim, defs) => Number.isInteger(dim.decimals) && dim.decimals >= 0 && dim.decimals <= 6 ? dim.decimals
    : defs && Number.isInteger(defs.decimals) ? defs.decimals : DECIMALS;
  const affix = (dim, defs, k) => typeof dim[k] === "string" ? dim[k] : defs && typeof defs[k] === "string" ? defs[k] : "";
  // value text with prefix / suffix (round 18): "W = " + "3.00" + " m"
  const fmtDim = (v, dim, defs) => affix(dim, defs, "prefix") + v.toFixed(decOf(dim, defs)) + affix(dim, defs, "suffix");
  function dimText(spec, res, dim, defs){
    const v = dimValue(spec, res, dim);
    if (v == null) return null;
    const lb = labelOf(spec, dim);
    return fmtDim(v, dim, defs) + (lb ? ` (${lb})` : "");
  }
  // dimension line in the evaluated frame: p1 / p2 = ends on the dimension line (extension lines run A -> p1, B -> p2)
  //   F = res.flip (Side Left = -1 mirrors the outward offsets) · offset defaults to dim.offset
  function dimGeom(dim, A, B, F, offset){
    const off = +(offset ?? dim.offset) || 0, f = F === -1 ? -1 : 1;
    const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    if (dim.kind === "h"){ const y = mid.y + off; return { p1: { x: A.x, y }, p2: { x: B.x, y } }; }
    if (dim.kind === "v"){ const x = mid.x + f * off; return { p1: { x, y: A.y }, p2: { x, y: B.y } }; }
    const n = normal(A, B), e = f * off;
    return { p1: { x: A.x + n.x * e, y: A.y + n.y * e }, p2: { x: B.x + n.x * e, y: B.y + n.y * e } };
  }
  function normal(A, B){
    const L = Math.hypot(B.x - A.x, B.y - A.y);
    return L < 1e-12 ? { x: 0, y: 1 } : { x: -(B.y - A.y) / L, y: (B.x - A.x) / L };
  }
  // the offset that puts the dimension line through M (dragging / placing with the mouse)
  function offsetAt(kind, A, B, F, M){
    const f = F === -1 ? -1 : 1, mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
    if (kind === "h") return M.y - mid.y;
    if (kind === "v") return f * (M.x - mid.x);
    const n = normal(A, B);
    return f * ((M.x - mid.x) * n.x + (M.y - mid.y) * n.y);
  }

  // ---------- slope labels ----------
  // g = { dx, dy } (run, rise) or an evaluated link { path } · no sign (the direction is in the drawing)
  //   ratio 1:x (V:H, x = run / rise) · ratioHV x:1 (H:V) · percent 5.0% · degrees 33.7° (vertical = 90.0°)
  //   auto = ratio when steeper than 5 %, else percent (round 10)
  //   decimals: the label's own (0-6), else ratio 2 / percent 1 / degrees 1 (round 18 answer 6) · ∞ when the divisor is 0
  function slopeText(g, format, decimals){
    if (g && g.path){ const a = g.path[0], b = g.path[g.path.length - 1]; g = { dx: b.x - a.x, dy: b.y - a.y }; }
    g = g || {};
    const run = Math.abs(+g.dx || 0), rise = Math.abs(+g.dy || 0);
    let fmt = SLOPE_FORMATS.includes(format) ? format : "auto";
    if (fmt === "auto") fmt = run < 1e-12 || rise / run > AUTO_SLOPE + 1e-12 ? "ratio" : "percent";
    const dec = Number.isInteger(decimals) && decimals >= 0 && decimals <= 6 ? decimals : SLOPE_DECIMALS[fmt];
    if (fmt === "ratio") return "1:" + (rise < 1e-12 ? "∞" : (run / rise).toFixed(dec));
    if (fmt === "ratioHV") return (run < 1e-12 ? "∞" : (rise / run).toFixed(dec)) + ":1";
    if (fmt === "percent") return (run < 1e-12 ? "∞" : (rise / run * 100).toFixed(dec)) + "%";
    return (run < 1e-12 && rise < 1e-12 ? 0 : Math.atan2(rise, run) * 180 / Math.PI).toFixed(dec) + "°";
  }
  // the format a slope label shows: its own, else the Format default
  const slopeFormatOf = (g, defs) => SLOPE_FORMATS.includes(g && g.format) ? g.format : (defs && defs.slopeFormat) || DEFAULTS.slopeFormat;

  // ---------- notes (M3) ----------
  // {expression} in note text -> its current value (same Expr as number fields: parameters, variables, PX / PY of points ...);
  // an unknown name / bad expression / not a number -> {?}. Values: up to 3 decimals, trailing zeros dropped.
  const EXPR_IN_TEXT = /\{([^{}]*)\}/g;
  function fmtNum(v){ const r = Math.round(v * 1000) / 1000; return String(Object.is(r, -0) ? 0 : r); }
  function exprCtx(spec, res){
    const F = res && res.flip === -1 ? -1 : 1;
    const need = id => { const q = pt(res, id); if (!q) throw new Error(`no point ${id}`); return q; };
    const conds = (res && res.logic && res.logic.conds) || {};
    return { px: id => F * need(id).x, py: id => need(id).y, exists: id => !!pt(res, id), hasGround: () => false,
             ground: () => { throw new Error("ground"); },
             isCond: n => n in conds, cond: n => { if (conds[n] == null) throw new Error("unknown"); return conds[n]; },
             count: id => { const L = res && res.logic && res.logic.loops, g = ((spec && spec.arrays) || []).find(a => a.id === id);
                            if (!g) throw new Error(`no array ${id}`); return L && L[id] != null ? L[id] : g.n; } };
  }
  // value of one {...} part: a number string, or null when it cannot be shown (Expr is loaded before display.js)
  function exprPart(spec, res, src){
    const t = String(src).trim();
    if (!t || !res || !res.env || typeof Expr === "undefined") return null;
    try{ const v = Expr.value(t, res.env, exprCtx(spec, res)); return typeof v === "number" && isFinite(v) ? fmtNum(v) : null; }
    catch{ return null; }
  }
  // the text shown for a note (res = Spec.evaluate result of the item): "{Hcrest}" -> "2.5", a bad part -> "{?}"
  const noteText = (spec, res, note) => String((note && note.text) ?? "").replace(EXPR_IN_TEXT, (m, e) => exprPart(spec, res, e) ?? "{?}");
  // position of the note text in the evaluated frame: anchor A + (F*dx, dy) (dx / dy stored in the Side = Right frame,
  // so Side Left mirrors the position; the text itself is never mirrored). anchor = SVG text-anchor (text grows away from the point)
  function noteGeom(note, A, F){
    const f = F === -1 ? -1 : 1, at = note.at || {}, dx = +at.dx || 0, dy = +at.dy || 0;
    return { T: { x: A.x + f * dx, y: A.y + dy }, anchor: f * dx < 0 ? "end" : "start" };
  }
  // dx / dy that put the note text at T (dragging the text)
  const noteOffsetAt = (A, F, T) => ({ dx: (F === -1 ? -1 : 1) * (T.x - A.x), dy: T.y - A.y });
  // round 18: a position in the evaluated frame <-> stored { x, y } (Side = Right frame; Side Left mirrors x)
  const fromStored = (p, F) => ({ x: (F === -1 ? -1 : 1) * p.x, y: p.y });
  const toStored = (P, F) => { const x = +((F === -1 ? -1 : 1) * P.x).toFixed(3), y = +(+P.y).toFixed(3); return { x: Object.is(x, -0) ? 0 : x, y: Object.is(y, -0) ? 0 : y }; };
  // leader tip in the evaluated frame: a point id -> that point (null when it does not occur now), { x, y } -> mirrored, else null
  function leaderTip(res, note, F){
    const L = note && note.leader;
    if (typeof L === "string") return pt(res, L);
    return isXY(L) ? fromStored(L, F) : null;
  }
  // where the text of any note is drawn (evaluated frame): { T, anchor, tip } | null (anchor point missing / bad shape)
  //   anchored: noteGeom as in round 10 · floating: T = (F·x, y); the text grows away from the leader tip, else to the right
  //   (to the left for Side Left, so the mirrored drawing reads the same); the text itself is never mirrored
  function notePlace(res, note, F){
    if (!note || !note.at || typeof note.at !== "object") return null;
    const tip = leaderTip(res, note, F);
    if (isFloating(note)){
      const T = fromStored(note.at, F);
      return { T, anchor: tip ? (tip.x > T.x ? "end" : "start") : F === -1 ? "end" : "start", tip };
    }
    const A = pt(res, note.at.point);
    if (!A) return null;
    return { ...noteGeom(note, A, F), tip };
  }

  // ---------- round 18b: Angle, Radius, Level ----------
  const nz = t => /^-0(\.0*)?$/.test(t) ? t.slice(1) : t;          // "-0.00" -> "0.00"
  const prefixOf = (a, def) => typeof (a && a.prefix) === "string" ? a.prefix : def;
  // angle at V between V->A and V->B in degrees (0-180) or null (a point missing / zero length)
  function angleValue(res, an){
    const A = pt(res, an.a), V = pt(res, an.v), B = pt(res, an.b);
    if (!A || !V || !B) return null;
    const ux = A.x - V.x, uy = A.y - V.y, vx = B.x - V.x, vy = B.y - V.y;
    if (Math.hypot(ux, uy) < 1e-12 || Math.hypot(vx, vy) < 1e-12) return null;
    return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) * 180 / Math.PI;
  }
  const angleDec = an => Number.isInteger(an && an.decimals) && an.decimals >= 0 && an.decimals <= 6 ? an.decimals : ANGLE_DECIMALS;
  function angleText(res, an){ const v = angleValue(res, an); return v == null ? null : nz(v.toFixed(angleDec(an))) + "°"; }
  // arc radius of an angle in px (whole 8-200, default 24)
  const angleR = an => Number.isInteger(an && an.r) && an.r >= 8 && an.r <= 200 ? an.r : ANGLE_R;
  // the arc of an angle in any frame with y up: a1 = direction of V->A (rad), sw = signed sweep to V->B (|sw| <= pi), mid = bisector
  function angleGeom(A, V, B){
    const a1 = Math.atan2(A.y - V.y, A.x - V.x), a2 = Math.atan2(B.y - V.y, B.x - V.x);
    let sw = a2 - a1;
    while (sw > Math.PI) sw -= 2 * Math.PI;
    while (sw < -Math.PI) sw += 2 * Math.PI;
    return { a1, sw, mid: a1 + sw / 2 };
  }
  // the arc of a radius label's link now: { cx, cy, r, a1, sw } or null (not an arc now: missing, error, fell back to straight)
  function radiusArc(res, rd){
    const q = res && res.links && rd && res.links[rd.link];
    const g = q && !q.err && q.arc;
    return g && isFinite(g.r) && g.r > 0 && isFinite(g.cx) && isFinite(g.cy) ? g : null;
  }
  function radiusText(res, rd, defs){
    const g = radiusArc(res, rd);
    return g ? prefixOf(rd, RADIUS_PREFIX) + nz(g.r.toFixed(decOf(rd, defs))) : null;
  }
  // the point at fraction t (0-1) of an arc's sweep
  const arcPointAt = (g, t) => { const a = g.a1 + g.sw * fracOf(t); return { x: g.cx + g.r * Math.cos(a), y: g.cy + g.r * Math.sin(a), ang: a }; };
  // fraction of the sweep nearest to the direction of M from the centre (dragging the text along the arc), 3 decimals
  function arcFracAt(g, M){
    const TAU = 2 * Math.PI, s = Math.abs(g.sw);
    if (s < 1e-12) return 0.5;
    const ang = Math.atan2(M.y - g.cy, M.x - g.cx);
    let d = g.sw >= 0 ? ang - g.a1 : g.a1 - ang;
    d = ((d % TAU) + TAU) % TAU;
    const t = d <= s ? d / s : (d - s < TAU - d ? 1 : 0);
    return +t.toFixed(3);
  }
  // level: the point's Y (subassembly frame, the same for both sides)
  function levelValue(res, lv){ const q = pt(res, lv && lv.point); return q ? q.y : null; }
  function levelText(res, lv, defs){
    const v = levelValue(res, lv);
    return v == null ? null : prefixOf(lv, LEVEL_PREFIX) + nz(v.toFixed(decOf(lv, defs)));
  }
  // where a level text is drawn (evaluated frame): the point + (F*dx, dy) like an anchored Text · { P, T, anchor } | null
  function levelPlace(res, lv, F){
    const P = pt(res, lv && lv.point);
    return P ? { P, ...noteGeom({ at: { dx: lv.dx, dy: lv.dy } }, P, F) } : null;
  }

  // ---------- show flags ----------
  // which display groups are drawn now: Civil 3D preview hides all four and keeps their values (decision 11)
  // bar = state.bar, showCodes = state.showCodes (codes are not a bar value)
  function showFlags(bar, showCodes){
    bar = bar || {};
    const c3d = !!bar.c3d;
    return { style: !c3d && bar.style !== false, annot: !c3d && bar.annot !== false, codes: !c3d && !!showCodes, ptnames: !c3d && !!bar.ptnames };
  }

  // ---------- project-level (cross-item) annotations (M3) ----------
  // The project file's "display" = { dims: [{ id, kind, a: { item, point }, b: { item, point }, offset, label: "auto" | null, decimals }], seq }.
  // The Logic API works on a "project doc" { display, items: { <item id>: { points: [ids] | null } } } (projDoc), so the same
  // addDim / updateAnnotation / removeAnnotation validate item-qualified refs. Only dimensions span items (a note / slope label belongs to one item).
  // items = [{ id, spec }] (workspace items; one without a spec has points: null: nothing can be added on it, existing ones stay hidden)
  function projDoc(display, items){
    const doc = { items: {} };
    if (display && typeof display === "object") doc.display = JSON.parse(JSON.stringify(display));
    for (const it of items || []) doc.items[it.id] = { points: it.spec ? (it.spec.points || []).map(p => p.id) : null };
    return doc;
  }
  const isRef = r => !!r && typeof r === "object" && typeof r.item === "string" && typeof r.point === "string";
  const refText = r => isRef(r) ? `${r.item}:${r.point}` : JSON.stringify(r);
  // world points of a project dimension. look(ref) -> { x, y, flip } | null (item missing / not placed / point not occurring)
  function projPoints(dim, look){
    const A = isRef(dim.a) ? look(dim.a) : null, B = isRef(dim.b) ? look(dim.b) : null;
    return A && B ? { A, B, F: A.flip === -1 ? -1 : 1 } : null;
  }
  // text of a project dimension: the value only (no parameter label: the two points are in different items)
  function projDimText(dim, A, B, defs){
    const v = dimValue(null, { pts: { a: A, b: B } }, { kind: dim.kind, a: "a", b: "b" });
    return v == null ? null : fmtDim(v, dim, defs);
  }
  // remove project annotations bound to a removed item / point. items = [{ id, spec }] now in the workspace.
  //   An item with no spec (file missing) keeps its annotations (hidden); only a removed item or a point gone from a loaded spec removes them.
  //   Returns { display (cleaned copy, or null when empty), lost: [{ id, why }] }
  function projPrune(display, items){
    const by = new Map((items || []).map(it => [it.id, it]));
    const lost = [];
    if (!display || typeof display !== "object") return { display: null, lost };
    const d = JSON.parse(JSON.stringify(display));
    const why = r => {
      if (!isRef(r)) return "bad reference";
      const it = by.get(r.item);
      if (!it) return `subassembly ${r.item} removed`;
      if (it.spec && !(it.spec.points || []).some(p => p.id === r.point)) return `point ${r.point} removed`;
      return null;
    };
    for (const k of Object.values(LISTS)) if (Array.isArray(d[k])) d[k] = d[k].filter(x => {
      const w = [x.a, x.b].map(why).find(Boolean);
      if (w) lost.push({ id: x.id, why: w });
      return !w;
    });
    for (const k of Object.values(LISTS)) if (k in d && (!Array.isArray(d[k]) || !d[k].length)) delete d[k];
    if ("seq" in d && (!d.seq || typeof d.seq !== "object" || !Object.keys(d.seq).length)) delete d.seq;
    return { display: Object.keys(d).length ? d : null, lost };
  }

  // ---------- visibility ----------
  // opts: { annot (View › Show › Annotations, default on), c3d (Civil 3D preview hides every annotation) }
  // an annotation whose point / link does not exist in the current branch / scenario is hidden
  function visible(spec, res, kind, a, opts){
    opts = opts || {};
    if (opts.c3d || opts.annot === false) return false;
    if (kind === "dim") return !!(pt(res, a.a) && pt(res, a.b));
    if (kind === "slope"){ const q = res && res.links && res.links[a.link]; return !!(q && !q.err && q.path && q.path.length >= 2); }
    if (kind === "angle") return angleValue(res, a || {}) != null;
    if (kind === "radius") return !!radiusArc(res, a);
    if (kind === "level") return levelValue(res, a) != null;
    if (!a || !a.at || typeof a.at !== "object") return false;
    if (isFloating(a)) return true;                // round 18: a floating text is always there (it is bound to nothing)
    return !!pt(res, a.at.point);                  // note: its anchor point (a leader point that does not occur only hides the leader)
  }
  // upright text angle (degrees, screen): normalised to -90 … 90 (vertical = -90, read from the right as in AutoCAD)
  // so text is never upside down or mirrored
  function upright(deg){
    let a = ((deg % 360) + 360) % 360;
    if (a > 180) a -= 360;
    if (a >= 90) a -= 180; else if (a < -90) a += 180;
    return a;
  }

  return { KINDS, SLOPE_FORMATS, ARROWS, DEFAULTS, SLOPE_DECIMALS, AUTO_SLOPE, DECIMALS, PREFIX, list, all, find, nextId, refs, isStraight, paramName,
           autoLabel, labelOf, dimValue, dimText, fmtDim, dimGeom, offsetAt, slopeText, slopeFormatOf, visible, upright, decOf,
           annDefaults, arrowOf, sizeOf, fracOf, dimKindFor, isXY, isFloating, fromStored, toStored, leaderTip, notePlace,
           noteText, noteGeom, noteOffsetAt, showFlags,
           ANGLE_R, ANGLE_DECIMALS, RADIUS_PREFIX, LEVEL_PREFIX, prefixOf, angleValue, angleText, angleDec, angleR, angleGeom, radiusArc,
           radiusText, arcPointAt, arcFracAt, levelValue, levelText, levelPlace, projDoc, isRef, refText, projPoints, projDimText, projPrune, pt };
})();
if (typeof module !== "undefined") module.exports = Display;

// Round 17b: Select tool + grips — pure part, no DOM / page state (node tests: SA.Tests/js/grips.test.js).
// The page part (drawing the grips, the drag loop, the Select button) is js/gripsui.js. Design: docs/prompts/prompt-17b-design.md §5.
//
//   isSelectState(c)        the Select state = no draw tool, command, annotation tool, Reference command or add-surface mode
//   escStep(c)              what Esc does next (the order of §5.2, from the drag of a grip down to clearing the selection)
//   gripsFor(sel, o)        grips of the selection: [{ key, kind, at: {x, y}, drag: bool, hint?, … }] (+ notes for objects without grips)
//   dragPointVector, extFromDrag, underlayGripMatrix, roundStep, isClick   the drag maths
//
// Coordinates: drawn objects in the item's drawn frame (Spec.evaluate().pts: right +, up +, x already mirrored for Side = Left);
// underlays in world coordinates (UnderlayMath). Lengths are the same in both frames.
"use strict";

const Grips = (() => {
  // read when used: the page loads underlay.js after this file
  const SP = { byId: (...a) => Spec.byId(...a), offsetSetOf: (...a) => Spec.offsetSetOf(...a) };
  const OP = { plan: (...a) => Ops.plan(...a) };
  const UMx = () => typeof UnderlayMath !== "undefined" ? UnderlayMath : null;
  const tr = (k, v) => typeof tx === "function" ? tx(k, v) : k;
  const MAX = 60;            // more grips than this = none (the page says so)
  const CLICK_PX = 3;        // a drag shorter than this is a click

  // ---------- state ----------
  const isSelectState = c => !c.tool && !c.cmdRunning && !c.annTool && !c.ulTool && !c.ulCal && !c.addMode;
  // c = { gripDrag, ix, oeSide, chain, tool, addMode, box, picked } -> "grip" | "intersect" | "oedges" | "chain" | "tool" | "addMode" | "box" | "clear" | null
  //   (dialogs, the Reference commands, Annotate, tracking points and Move / Copy / Rotate take Esc earlier in main.js)
  function escStep(c){
    if (c.gripDrag) return "grip";
    if (c.ix) return "intersect";
    if (c.oeSide) return "oedges";
    if (c.tool && c.chain) return "chain";
    if (c.tool) return "tool";
    if (c.addMode) return "addMode";
    if (c.box) return "box";
    return c.picked ? "clear" : null;
  }

  // ---------- grips of the selection ----------
  const isStraight = l => !!(l && l.points && l.points.length === 2 && !l.type);
  const P = (pos, id) => { const q = pos && pos[id]; return q && !q.err && isFinite(q.x) && isFinite(q.y) ? { x: q.x, y: q.y } : null; };
  // a point can be dragged when the Move op can move it on its own (meaning kept) and it is not made by an Offset Set
  function pointInfo(spec, id){
    const p = SP.byId(spec.points, id);
    if (!p) return { drag: false, hint: "" };
    const os = SP.offsetSetOf(spec, id);
    if (os) return { drag: false, hint: tr("grip.hint.setPoint", { id, set: os.set.id }), set: os.set.id };
    const pl = OP.plan(spec, [id], false);
    if (pl.blocked.length) return { drag: false, hint: tr("grip.hint.derived", { id, why: pl.blocked[0].why }) };
    return { drag: true };
  }
  // the ends of a line made by an Offset Set: free ends only (joined corners have no grip)
  function setLineGrips(spec, g, key, l, pos, out, notes){
    const E = key.slice(0, -2), made = g.made;
    const nodeKey = id => Object.keys(made).find(k => made[k] === id);
    [["start", 0, "extStart", ".a", ".b"], ["end", 1, "extEnd", ".b", ".a"]].forEach(([end, i, field, base, other]) => {
      const nk = nodeKey(l.points[i]) || "";
      if (nk.includes(">")){ notes.push(tr("grip.hint.joined", { link: E, corner: nk.replace(">", " / "), set: g.id })); return; }
      const at = P(pos, l.points[i]), B = P(pos, made[E + base]), O = P(pos, made[E + other]);
      if (!at || !B || !O) return;
      const n = Math.hypot(B.x - O.x, B.y - O.y);
      if (n < 1e-12) return;
      out.push({ key: `oe:${g.id}:${E}:${end}`, kind: "oeEnd", at, drag: true, set: g.id, edge: E, field, end,
                 base: B, dir: { x: (B.x - O.x) / n, y: (B.y - O.y) / n } });
    });
  }
  // sel = list of selected objects: { type: "dpt" | "dlink" | "ul", id } · o = { spec, pos, underlays, size(u) -> {w, h} }
  //   -> { grips: [...], notes: [hint text for objects without a usable grip], tooMany }
  function gripsFor(sel, o){
    const out = [], notes = [], spec = o.spec, seen = new Set();
    const addPt = (id, role, extra) => {
      if (seen.has(id)) return;
      const at = P(o.pos, id);
      if (!at) return;
      seen.add(id);
      const inf = pointInfo(spec, id);
      out.push({ key: "pt:" + id, kind: "point", id, role, at, drag: inf.drag, ...(inf.hint ? { hint: inf.hint } : {}), ...(extra || {}) });
    };
    for (const s of sel || []){
      if (s.type === "ul" && UMx() && o.underlays){
        const u = o.underlays.find(x => x.id === s.id);
        if (!u || u.visible === false) continue;
        if (u.locked){ notes.push(tr("grip.hint.locked", { name: u.name || u.id })); continue; }
        const { w, h } = (o.size && o.size(u)) || { w: u.w || 1000, h: u.h || 750 };
        UMx().corners(u.m, w, h).forEach((c, i) => out.push({ key: `ul:${u.id}:c${i}`, kind: "ulCorner", id: u.id, corner: i, at: c, drag: true }));
        out.push({ key: `ul:${u.id}:m`, kind: "ulCentre", id: u.id, at: UMx().centre(u.m, w, h), drag: true });
        continue;
      }
      if (!spec) continue;
      if (s.type === "dpt"){ addPt(s.id, "point"); continue; }
      if (s.type !== "dlink") continue;
      const l = SP.byId(spec.links, s.id);
      if (!isStraight(l)) continue;
      const os = SP.offsetSetOf(spec, s.id);
      if (os && os.key.endsWith(".l")){ setLineGrips(spec, os.set, os.key, l, o.pos, out, notes); continue; }
      const [a, b] = l.points;
      addPt(a, "end", { link: l.id }); addPt(b, "end", { link: l.id });
      const A = P(o.pos, a), B = P(o.pos, b);
      if (A && B){
        const ok = pointInfo(spec, a).drag && pointInfo(spec, b).drag;
        out.push({ key: "mid:" + l.id, kind: "mid", id: l.id, ends: [a, b], at: { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, drag: ok,
                   ...(ok ? {} : { hint: tr("grip.hint.midBlocked", { id: l.id }) }) });
      }
    }
    if (out.length > MAX) return { grips: [], notes: [tr("grip.hint.tooMany", { n: out.length, max: MAX })], tooMany: true };
    return { grips: out, notes };
  }

  // ---------- drag maths ----------
  const isClick = (dxPx, dyPx) => Math.hypot(dxPx, dyPx) < CLICK_PX;
  // a value rounded to the grid step (step 0 / none = 3 decimals), as text without float noise
  function roundStep(v, step){
    const r = step > 0 ? Math.round(v / step) * step : v;
    const t = +r.toFixed(step > 0 ? Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) + 1e-9))) : 3);
    return Object.is(t, -0) ? 0 : t;
  }
  const dragPointVector = (from, to) => ({ x: to.x - from.x, y: to.y - from.y });
  // Offset Edges end grip: the cursor projected on the line through the end's base (offset end without extension), outward +
  //   -> the Start ± / End ± value as text ("+" extends, as the round 17 alongLine), rounded to step; "" = 0 (no extension)
  function extFromDrag(g, cur, step){
    const v = roundStep((cur.x - g.base.x) * g.dir.x + (cur.y - g.base.y) * g.dir.y, step);
    return v === 0 ? "" : String(v);
  }
  const fmtExt = v => { const n = Number(v); return !String(v || "").trim() ? "0" : isFinite(n) ? (n > 0 ? "+" : "") + n.toFixed(3) : String(v); };
  // underlay grip: the new matrix · corner i = scale about the opposite corner in the image's own (pixel) axes, one factor unless free;
  //   centre = move · start / cur in world coordinates · -> m or null (a factor too small / the image cannot be inverted)
  function underlayGripMatrix(u, g, start, cur, w, h, free){
    const m = u.m;
    if (g.kind === "ulCentre") return UMx().compose(UMx().translate(cur.x - start.x, cur.y - start.y), m);
    const inv = UMx().inverse(m);
    if (!inv) return null;
    const px = [[0, 0], [w, 0], [w, h], [0, h]], c = px[g.corner], o = px[(g.corner + 2) % 4];
    const q = UMx().apply(inv, cur.x, cur.y);
    const ex = c[0] - o[0], ey = c[1] - o[1];
    let kx, ky;
    if (free){ kx = (q.x - o[0]) / ex; ky = (q.y - o[1]) / ey; }
    else { kx = ky = ((q.x - o[0]) * ex + (q.y - o[1]) * ey) / (ex * ex + ey * ey); }
    if (!(kx > 1e-3) || !(ky > 1e-3)) return null;
    return UMx().compose(m, UMx().scaleAbout(o[0], o[1], kx, ky));
  }
  // the underlay under world point (x, y): the top one in draw order (last in order), visible only · size(u) -> { w, h } · -> id | null
  function underlayAt(list, x, y, size){
    const UM = UMx();
    const l = (list || []).filter(u => u.visible !== false).slice().sort((a, b) => b.order - a.order);
    for (const u of l){
      const inv = UM.inverse(u.m);
      if (!inv) continue;
      const q = UM.apply(inv, x, y), { w, h } = (size && size(u)) || { w: u.w || 1000, h: u.h || 750 };
      if (q.x >= 0 && q.x <= w && q.y >= 0 && q.y <= h) return u.id;
    }
    return null;
  }
  // the world transform T with T ∘ m = m2 (what UnderlayModel.transform applies)
  const worldTransform = (m, m2) => { const inv = UMx().inverse(m); return inv ? UMx().compose(m2, inv) : null; };

  // ---------- round 18: annotation grips (docs/prompts/prompt-18-design.md §7) ----------
  // o = { kind: "dim" | "slope" | "note" | "angle" | "radius" | "level", ann, owner (item id, or "" for a project dimension), F (flip of the frame),
  //       dim: { A, B } · slope: { a, b } (link ends) · note: { T, tip, corner } (corner = top-right of the text box)
  //       · angle: { A, V, B, arcAt } · radius: { arc } (world { cx, cy, r, a1, sw }) · level: { P, T } (round 18b) }
  // all positions in world coordinates (the page adds the item's origin). Keys: "ann:<owner>:<id>:<role>".
  // -> [{ key, kind: "annOff" | "annText" | "annEnd" | "annSlope" | "annMove" | "annSize" | "annTip", at, drag, hint?, … }]
  function annGrips(o){
    const a = o.ann || {}, k = role => `ann:${o.owner || ""}:${a.id}:${role}`, out = [];
    const base = { annKind: o.kind, id: a.id, owner: o.owner || "", F: o.F === -1 ? -1 : 1 };
    const ok = q => !!q && isFinite(q.x) && isFinite(q.y);
    if (o.kind === "dim" && o.dim && ok(o.dim.A) && ok(o.dim.B) && typeof Display !== "undefined"){
      const { A, B } = o.dim, { p1, p2 } = Display.dimGeom(a, A, B, o.F);
      out.push({ key: k("end:a"), kind: "annEnd", at: A, drag: false, hint: tr("grip.hint.annEnd", { id: a.id, pt: a.a && a.a.point || a.a }), ...base });
      out.push({ key: k("end:b"), kind: "annEnd", at: B, drag: false, hint: tr("grip.hint.annEnd", { id: a.id, pt: a.b && a.b.point || a.b }), ...base });
      out.push({ key: k("off1"), kind: "annOff", at: p1, drag: true, A, B, ...base });
      out.push({ key: k("off2"), kind: "annOff", at: p2, drag: true, A, B, ...base });
      const t = Display.fracOf(a.textAt);
      out.push({ key: k("text"), kind: "annText", at: { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t }, drag: true, p1, p2, ...base });
    } else if (o.kind === "slope" && o.slope && ok(o.slope.a) && ok(o.slope.b) && typeof Display !== "undefined"){
      const { a: P, b: Q } = o.slope, t = Display.fracOf(a.at);
      out.push({ key: k("text"), kind: "annSlope", at: { x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t }, drag: true, p1: P, p2: Q, ...base });
    } else if (o.kind === "angle" && o.angle && ok(o.angle.A) && ok(o.angle.V) && ok(o.angle.B)){
      // round 18b: the three points (not draggable: they are the bound points) + the arc grip on the bisector (drag = radius px)
      for (const [role, P, id] of [["end:a", o.angle.A, a.a], ["end:v", o.angle.V, a.v], ["end:b", o.angle.B, a.b]])
        out.push({ key: k(role), kind: "annEnd", at: P, drag: false, hint: tr("grip.hint.annEnd", { id: a.id, pt: id }), ...base });
      if (ok(o.angle.arcAt)) out.push({ key: k("arc"), kind: "annArc", at: o.angle.arcAt, drag: true, V: o.angle.V, ...base });
    } else if (o.kind === "radius" && o.radius && o.radius.arc && typeof Display !== "undefined"){
      // the text grip on the arc (drag = position along the sweep)
      const g = o.radius.arc, P = Display.arcPointAt(g, a.at);
      if (ok(P)) out.push({ key: k("text"), kind: "annRad", at: { x: P.x, y: P.y }, drag: true, arc: g, ...base });
    } else if (o.kind === "level" && o.level && ok(o.level.P) && ok(o.level.T)){
      // the point (hint) + the text grip (drag = dx / dy)
      out.push({ key: k("end:p"), kind: "annEnd", at: o.level.P, drag: false, hint: tr("grip.hint.annEnd", { id: a.id, pt: a.point }), ...base });
      out.push({ key: k("move"), kind: "annLevel", at: o.level.T, drag: true, P: o.level.P, ...base });
    } else if (o.kind === "note" && o.note && ok(o.note.T)){
      out.push({ key: k("move"), kind: "annMove", at: o.note.T, drag: true, ...base });
      if (ok(o.note.corner)) out.push({ key: k("size"), kind: "annSize", at: o.note.corner, drag: true, T: o.note.T, ...base });
      if (ok(o.note.tip)) out.push({ key: k("tip"), kind: "annTip", at: o.note.tip, drag: true, ...base });
    }
    return out;
  }
  const isAnnGrip = g => !!g && typeof g.kind === "string" && g.kind.startsWith("ann");
  // fraction of M projected on P1 -> P2, clamped 0-1, 3 decimals (text position of a dimension / slope label)
  function fracOnLine(P1, P2, M){
    const dx = P2.x - P1.x, dy = P2.y - P1.y, L = dx * dx + dy * dy;
    if (L < 1e-24) return 0.5;
    const t = Math.max(0, Math.min(1, ((M.x - P1.x) * dx + (M.y - P1.y) * dy) / L));
    return +t.toFixed(3);
  }
  // text size from the size grip: the grip sits half a text height above the text's middle line, so the new size is twice the
  // vertical screen distance from that line to the cursor, whole px, 6-48 (the style file rule)
  const sizeFromDrag = dyPx => Math.max(6, Math.min(48, Math.round(2 * Math.abs(+dyPx || 0))));
  // round 18b: angle arc radius from the arc grip: the screen distance from the vertex, whole px, 8-200
  const angleRFromDrag = distPx => Math.max(8, Math.min(200, Math.round(Math.abs(+distPx || 0))));

  return { MAX, CLICK_PX, isSelectState, escStep, gripsFor, pointInfo, isClick, roundStep, dragPointVector, extFromDrag, fmtExt,
           underlayGripMatrix, worldTransform, underlayAt, annGrips, isAnnGrip, fracOnLine, sizeFromDrag, angleRFromDrag };
})();
if (typeof module !== "undefined") module.exports = Grips;

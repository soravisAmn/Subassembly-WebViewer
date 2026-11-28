// Round 16: image underlays (Reference tab, docs/underlay.md). Pure part, no DOM (node tests: SA.Tests/js/underlay.test.js).
//   UnderlayMath  = the image matrix m = [a, b, c, d, e, f]: image pixel (px, py; origin top-left, y down) -> world (x, y; y up)
//                     x = a·px + c·py + e,  y = b·px + d·py + f
//                   calibration fits (similarity "aspect" from 2+ points, affine "free" from 3+), errors, frames, transforms.
//   UnderlayModel = the project's list "underlays" (normalise, ids, operations that return a new list + an undo label).
// The page part (layer, palette, tools) is js/underlaypal.js. Underlays are a drawing aid only: never in the spec / .cs.
"use strict";

const UnderlayMath = (() => {
  const EPS = 1e-12;
  const fin = v => typeof v === "number" && isFinite(v);
  const apply = (m, px, py) => ({ x: m[0] * px + m[2] * py + m[4], y: m[1] * px + m[3] * py + m[5] });
  const det = m => m[0] * m[3] - m[1] * m[2];
  // world -> pixel (null when m cannot be inverted)
  function inverse(m){
    const D = det(m);
    if (!fin(D) || Math.abs(D) < 1e-300) return null;
    const a = m[3] / D, b = -m[1] / D, c = -m[2] / D, d = m[0] / D;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  }
  // T after m (T in the same [a, b, c, d, e, f] form, acting on world points)
  const compose = (T, m) => [T[0] * m[0] + T[2] * m[1], T[1] * m[0] + T[3] * m[1],
                             T[0] * m[2] + T[2] * m[3], T[1] * m[2] + T[3] * m[3],
                             T[0] * m[4] + T[2] * m[5] + T[4], T[1] * m[4] + T[3] * m[5] + T[5]];
  const translate = (dx, dy) => [1, 0, 0, 1, dx, dy];
  // rotation about (cx, cy), deg counter-clockwise (world, y up)
  function rotateAbout(cx, cy, deg){
    const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    // quarter turns exact (no 6e-17 noise)
    const q = ((deg % 360) + 360) % 360;
    const C = q === 0 ? 1 : q === 90 ? 0 : q === 180 ? -1 : q === 270 ? 0 : c;
    const S = q === 0 ? 0 : q === 90 ? 1 : q === 180 ? 0 : q === 270 ? -1 : s;
    return [C, S, -S, C, cx - C * cx + S * cy, cy - S * cx - C * cy];
  }
  const scaleAbout = (cx, cy, kx, ky = kx) => [kx, 0, 0, ky, cx - kx * cx, cy - ky * cy];
  const corners = (m, w, h) => [[0, 0], [w, 0], [w, h], [0, h]].map(([px, py]) => apply(m, px, py));
  const centre = (m, w, h) => apply(m, w / 2, h / 2);
  function bounds(m, w, h){
    const c = corners(m, w, h), xs = c.map(p => p.x), ys = c.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }
  // index of the corner (screen points) within tol px of (px, py), nearest first; -1 = none
  function hitHandle(pts, px, py, tol = 8){
    let best = -1, bd = tol * tol;
    pts.forEach((p, i) => { const d = (p.x - px) ** 2 + (p.y - py) ** 2; if (d <= bd){ bd = d; best = i; } });
    return best;
  }
  // a new image placed in the view: centred, `part` of the view width, no rotation (view = { cx, cy, scale px/m, W })
  function provisional(view, w, h, part = 0.6){
    const s = (view.W * part / view.scale) / Math.max(1, w);
    return [s, 0, 0, -s, view.cx - s * w / 2, view.cy + s * h / 2];
  }
  // decompose for display: scale of the pixel x / y axes (world units per pixel), rotation (deg), shear (deg), mirrored
  function describe(m){
    const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
    const rot = Math.atan2(m[1], m[0]) * 180 / Math.PI;
    // angle from the pixel x axis (a, b) to the pixel y axis (c, d): -90° for a normal picture (y down = world down),
    // +90° for a mirrored one; shear = how far from that
    const ang = Math.atan2(det(m), m[0] * m[2] + m[1] * m[3]) * 180 / Math.PI;
    const mirrored = det(m) > 0;
    return { scaleX: sx, scaleY: sy, rotation: norm180(rot), shear: norm180(mirrored ? ang - 90 : ang + 90), mirrored };
  }
  const norm180 = d => { let v = ((d + 180) % 360 + 360) % 360 - 180; if (Math.abs(v) < 1e-9) v = 0; return v; };

  // ---------- frames: the numbers the user types (status bar) <-> world ----------
  //   { kind: "bar", bx, oe }  Offset = x - bx, Elev = oe + y (the status bar, js/ui.js renderXY)
  //   { kind: "edit", ox, oy } x, y from the origin of the subassembly in Edit (Move / Copy typing)
  function toWorld(f, X, Y){
    if (f && f.kind === "edit") return { x: X + f.ox, y: Y + f.oy };
    const bx = f ? f.bx : 0, oe = f ? f.oe : 0;
    return { x: X + bx, y: Y - oe };
  }
  function fromWorld(f, x, y){
    if (f && f.kind === "edit") return { X: x - f.ox, Y: y - f.oy };
    const bx = f ? f.bx : 0, oe = f ? f.oe : 0;
    return { X: x - bx, Y: y + oe };
  }
  // rows of the Calibrate window -> world points. Row 0 = absolute; later rows with rel = offset (dx, dy) from row 0.
  //   row = { px, py, X, Y, rel }; rows without a pixel or with a non-number are left out (with their index in skipped)
  function rowsToPoints(rows, frame){
    const out = [], skipped = [];
    if (!rows.length) return { points: out, skipped };
    const r0 = rows[0];
    rows.forEach((r, i) => {
      if (!fin(r.px) || !fin(r.py) || !fin(r.X) || !fin(r.Y) || (i > 0 && r.rel && (!fin(r0.X) || !fin(r0.Y)))){ skipped.push(i); return; }
      const X = i > 0 && r.rel ? r0.X + r.X : r.X, Y = i > 0 && r.rel ? r0.Y + r.Y : r.Y;
      const w = toWorld(frame, X, Y);
      out.push({ px: r.px, py: r.py, x: w.x, y: w.y, row: i });
    });
    return { points: out, skipped };
  }
  // saved world points -> rows in a frame (rel rows shown as offsets from row 0)
  function pointsToRows(points, frame){
    const rows = points.map((p, i) => {
      const f = fromWorld(frame, p.x, p.y);
      return { px: p.px, py: p.py, X: f.X, Y: f.Y, rel: i > 0 && p.rel !== false };
    });
    for (let i = 1; i < rows.length; i++) if (rows[i].rel){ rows[i].X -= rows[0].X; rows[i].Y -= rows[0].Y; }
    return rows;
  }

  // ---------- fits ----------
  // -> { ok: true, m, errors: [..], rms, worst: index | -1 } | { ok: false, msg: key, vars }
  function errorsOf(m, pts){
    const errors = pts.map(p => { const w = apply(m, p.px, p.py); return Math.hypot(w.x - p.x, w.y - p.y); });
    const rms = errors.length ? Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length) : 0;
    // a point whose error is much larger than the others ("check Xn"): > 3 × the median of the others and not tiny
    let worst = -1;
    if (pts.length >= 3){
      const i = errors.indexOf(Math.max(...errors));
      const rest = errors.filter((_, k) => k !== i).sort((a, b) => a - b);
      const med = rest[Math.floor((rest.length - 1) / 2)];
      if (errors[i] > 1e-6 && errors[i] > 3 * Math.max(med, 1e-9)) worst = i;
    }
    return { errors, rms, worst };
  }
  function dupPixels(pts){
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
      if (Math.abs(pts[i].px - pts[j].px) < 1e-9 && Math.abs(pts[i].py - pts[j].py) < 1e-9) return [i, j];
    return null;
  }
  function dupWorld(pts){
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
      if (Math.abs(pts[i].x - pts[j].x) < 1e-12 && Math.abs(pts[i].y - pts[j].y) < 1e-12) return [i, j];
    return null;
  }
  // similarity (one scale, rotation, shift) with the y flip of the picture; closed-form least squares
  function fitAspect(pts){
    if (pts.length < 2) return { ok: false, msg: "ul.fit.need2" };
    const dp = dupPixels(pts);
    if (dp && pts.length === 2) return { ok: false, msg: "ul.fit.samePixel", vars: { a: dp[0] + 1, b: dp[1] + 1 } };
    const n = pts.length;
    const q = pts.map(p => ({ x: p.px, y: -p.py }));
    const qm = { x: q.reduce((s, p) => s + p.x, 0) / n, y: q.reduce((s, p) => s + p.y, 0) / n };
    const wm = { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
    let qq = 0, A = 0, B = 0, ww = 0;
    pts.forEach((p, i) => {
      const qx = q[i].x - qm.x, qy = q[i].y - qm.y, wx = p.x - wm.x, wy = p.y - wm.y;
      qq += qx * qx + qy * qy; ww += wx * wx + wy * wy;
      A += qx * wx + qy * wy; B += qx * wy - qy * wx;
    });
    if (qq < EPS) return { ok: false, msg: "ul.fit.samePixel", vars: { a: 1, b: 2 } };
    if (ww < EPS * 1e-6){ const dw = dupWorld(pts) || [0, 1]; return { ok: false, msg: "ul.fit.samePos", vars: { a: dw[0] + 1, b: dw[1] + 1 } }; }
    const al = A / qq, be = B / qq;
    if (Math.hypot(al, be) < 1e-300) return { ok: false, msg: "ul.fit.samePos", vars: { a: 1, b: 2 } };
    const e = wm.x - (al * qm.x - be * qm.y), f = wm.y - (be * qm.x + al * qm.y);
    const m = [al, be, be, -al, e, f];
    return { ok: true, m, ...errorsOf(m, pts) };
  }
  // affine (scale X ≠ scale Y, shear) by least squares; 3+ non-collinear points
  function fitFree(pts){
    if (pts.length < 3) return { ok: false, msg: "ul.fit.need3" };
    const n = pts.length;
    const pm = { x: pts.reduce((s, p) => s + p.px, 0) / n, y: pts.reduce((s, p) => s + p.py, 0) / n };
    const wm = { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
    let Sxx = 0, Syy = 0, Sxy = 0, Xx = 0, Xy = 0, Yx = 0, Yy = 0, ww = 0;
    for (const p of pts){
      const u = p.px - pm.x, v = p.py - pm.y, X = p.x - wm.x, Y = p.y - wm.y;
      Sxx += u * u; Syy += v * v; Sxy += u * v;
      Xx += X * u; Xy += X * v; Yx += Y * u; Yy += Y * v; ww += X * X + Y * Y;
    }
    const D = Sxx * Syy - Sxy * Sxy;
    if (Sxx + Syy < EPS || D <= 1e-9 * (Sxx + Syy) ** 2) return { ok: false, msg: "ul.fit.collinear" };
    if (ww < EPS * 1e-6){ const dw = dupWorld(pts) || [0, 1]; return { ok: false, msg: "ul.fit.samePos", vars: { a: dw[0] + 1, b: dw[1] + 1 } }; }
    // [a c] = [Xx Xy]·S⁻¹ ; [b d] = [Yx Yy]·S⁻¹   (S = [[Sxx, Sxy], [Sxy, Syy]])
    const i11 = Syy / D, i12 = -Sxy / D, i22 = Sxx / D;
    const a = Xx * i11 + Xy * i12, c = Xx * i12 + Xy * i22;
    const b = Yx * i11 + Yy * i12, d = Yx * i12 + Yy * i22;
    const m = [a, b, c, d, wm.x - a * pm.x - c * pm.y, wm.y - b * pm.x - d * pm.y];
    if (Math.abs(det(m)) < 1e-300) return { ok: false, msg: "ul.fit.collinear" };
    return { ok: true, m, ...errorsOf(m, pts) };
  }
  // the point that spoils the fit ("check Xn"): with one point left out the others fit 3 × better (needs a point to spare:
  //   4+ points in keep-aspect mode, 5+ in free mode); with fewer points: an error > 3 × the median of the others (errorsOf)
  function markWorst(r, pts, mode){
    if (!r.ok) return r;
    const need = mode === "free" ? 4 : 3;
    if (pts.length - 1 < need || r.rms < 1e-6) return r;
    let best = -1, bestRms = Infinity;
    pts.forEach((_, i) => {
      const o = (mode === "free" ? fitFree : fitAspect)(pts.filter((_, k) => k !== i));
      if (o.ok && o.rms < bestRms){ bestRms = o.rms; best = i; }
    });
    return { ...r, worst: bestRms < r.rms / 3 ? best : -1 };
  }
  const fit = (pts, mode) => markWorst(mode === "free" ? fitFree(pts) : fitAspect(pts), pts, mode);

  return { apply, inverse, compose, translate, rotateAbout, scaleAbout, corners, centre, bounds, hitHandle, provisional, describe,
           toWorld, fromWorld, rowsToPoints, pointsToRows, fitAspect, fitFree, fit, errorsOf, det, fin };
})();

const UnderlayModel = (() => {
  const tr = typeof t === "function" ? t : require("./i18n.js").t;
  const M = UnderlayMath;
  const DEFAULT_OPACITY = 55;
  const EXTS = [".png", ".jpg", ".jpeg", ".webp", ".bmp"];
  const MAX_BYTES = 50 * 1024 * 1024;
  const WARN_PIXELS = 40e6;
  const isImageName = n => typeof n === "string" && EXTS.some(e => n.toLowerCase().endsWith(e) && n.length > e.length);
  const clone = v => JSON.parse(JSON.stringify(v));
  const okM = m => Array.isArray(m) && m.length === 6 && m.every(M.fin) && Math.abs(M.det(m)) > 1e-300;

  // one entry from a project file / the page (unknown fields kept; bad values replaced by defaults)
  function normEntry(o, i){
    const u = { ...o };
    u.id = typeof o.id === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(o.id) ? o.id : null;
    u.name = typeof o.name === "string" && o.name ? o.name : (typeof o.path === "string" ? o.path.split(/[\\/]/).pop() : "image");
    u.path = typeof o.path === "string" ? o.path : "";
    u.m = okM(o.m) ? o.m.slice() : [0.01, 0, 0, -0.01, 0, 0];
    u.points = Array.isArray(o.points) ? o.points.filter(p => p && ["px", "py", "x", "y"].every(k => M.fin(p[k]))).map(p => ({ ...p })) : [];
    u.mode = o.mode === "free" ? "free" : "aspect";
    u.opacity = M.fin(o.opacity) ? Math.max(0, Math.min(100, Math.round(o.opacity))) : DEFAULT_OPACITY;
    u.whiteTransparent = o.whiteTransparent === true;
    u.visible = o.visible !== false;
    u.locked = o.locked === true;
    u.order = Number.isInteger(o.order) ? o.order : i;
    if (!(M.fin(o.w) && o.w > 0)) delete u.w;
    if (!(M.fin(o.h) && o.h > 0)) delete u.h;
    if (o.stale !== true) delete u.stale;
    return u;
  }
  // a list from a project file: entries normalised, missing / duplicate ids replaced, sorted by order
  function normalize(list){
    if (!Array.isArray(list)) return [];
    const out = list.filter(o => o && typeof o === "object").map(normEntry);
    const seen = new Set();
    for (const u of out){ if (!u.id || seen.has(u.id)) u.id = null; else seen.add(u.id); }
    for (const u of out) if (!u.id){ u.id = nextId([...seen]); seen.add(u.id); }
    return out.sort((a, b) => a.order - b.order);
  }
  function nextId(taken){
    let n = 1;
    const set = new Set(taken || []);
    for (const id of set){ const k = /^U(\d+)$/.exec(id); if (k) n = Math.max(n, +k[1] + 1); }
    while (set.has("U" + n)) n++;
    return "U" + n;
  }
  const byId = (list, id) => (list || []).find(u => u.id === id) || null;
  const sorted = list => (list || []).slice().sort((a, b) => a.order - b.order);
  // what the project file stores (the page keeps the same shape; nothing is dropped)
  const toProject = list => list && list.length ? clone(sorted(list)) : undefined;

  // ---------- operations: (list, …) -> { list, label } | { error } (the list given is not changed) ----------
  function change(list, id, fn, label, geometry){
    const u = byId(list, id);
    if (!u) return { error: tr("ul.err.noImage") };
    if (geometry && u.locked) return { error: tr("ul.err.locked", { name: u.name }) };
    const out = list.map(x => x.id === id ? fn(clone(x)) : x);
    return { list: out, label };
  }
  function add(list, entry){
    const l = list || [];
    const order = l.reduce((m, u) => Math.max(m, u.order + 1), 0);
    const u = normEntry({ ...entry, order }, order);
    if (!u.id || byId(l, u.id)) u.id = nextId(l.map(x => x.id));
    return { list: [...l, u], label: tr("ul.h.attach"), id: u.id };
  }
  const remove = (list, id) => byId(list, id) ? { list: list.filter(u => u.id !== id), label: tr("ul.h.remove") } : { error: tr("ul.err.noImage") };
  // m changed by a tool: the saved calibration points no longer fit -> stale until the next Calibrate
  const geo = (u, m) => { u.m = m; if (u.points.length) u.stale = true; return u; };
  const transform = (list, id, T, label) => change(list, id, u => geo(u, M.compose(T, u.m)), label, true);
  const move = (list, id, dx, dy) => transform(list, id, M.translate(dx, dy), tr("ul.h.move"));
  const rotate = (list, id, cx, cy, deg) => transform(list, id, M.rotateAbout(cx, cy, deg), tr("ul.h.rotate"));
  const scale = (list, id, cx, cy, kx, ky) => {
    const u = byId(list, id);
    if (u && u.mode !== "free" && ky != null && ky !== kx) ky = kx;
    if (!(M.fin(kx) && kx > 0) || (ky != null && !(M.fin(ky) && ky > 0))) return { error: tr("ul.err.factor") };
    return transform(list, id, M.scaleAbout(cx, cy, kx, ky == null ? kx : ky), tr("ul.h.scale"));
  };
  // Rotate 90° CW (-90) / CCW (90) / 180 about the image centre (w, h = its size in pixels)
  function rotateQuarter(list, id, deg, w, h){
    const u = byId(list, id);
    if (!u) return { error: tr("ul.err.noImage") };
    const c = M.centre(u.m, w || u.w || 1000, h || u.h || 750);
    const r = rotate(list, id, c.x, c.y, deg);
    if (r.list) r.label = deg === 180 ? tr("ul.h.rot180") : deg > 0 ? tr("ul.h.rot90ccw") : tr("ul.h.rot90cw");
    return r;
  }
  const calibrate = (list, id, m, points, mode) => change(list, id, u => {
    u.m = m.slice(); u.points = points.map(p => ({ px: p.px, py: p.py, x: p.x, y: p.y, ...(p.rel === false ? { rel: false } : {}) }));
    u.mode = mode === "free" ? "free" : "aspect"; delete u.stale; return u;
  }, tr("ul.h.calibrate"), true);
  const setOpacity = (list, id, v) => change(list, id, u => { u.opacity = Math.max(0, Math.min(100, Math.round(+v || 0))); return u; }, tr("ul.h.opacity"));
  const setVisible = (list, id, on) => change(list, id, u => { u.visible = !!on; return u; }, on ? tr("ul.h.show") : tr("ul.h.hide"));
  const setLocked = (list, id, on) => change(list, id, u => { u.locked = !!on; return u; }, on ? tr("ul.h.lock") : tr("ul.h.unlock"));
  const setWhite = (list, id, on) => change(list, id, u => { u.whiteTransparent = !!on; return u; }, tr("ul.h.white"));
  const relink = (list, id, path, name) => change(list, id, u => { u.path = path; if (name) u.name = name; return u; }, tr("ul.h.locate"));
  // size read when the picture loads (not an undo step: the page stores it with History.rebase)
  const setSize = (list, id, w, h) => change(list, id, u => { u.w = w; u.h = h; return u; }, "");
  // list order (draw order): dir -1 = one step down (drawn earlier), +1 = up
  function reorder(list, id, dir){
    const s = sorted(list), i = s.findIndex(u => u.id === id), j = i + dir;
    if (i < 0) return { error: tr("ul.err.noImage") };
    if (j < 0 || j >= s.length) return { list, label: "" };
    [s[i], s[j]] = [s[j], s[i]];
    return { list: s.map((u, k) => ({ ...u, order: k })), label: tr("ul.h.order") };
  }

  return { DEFAULT_OPACITY, EXTS, MAX_BYTES, WARN_PIXELS, isImageName, normEntry, normalize, nextId, byId, sorted, toProject,
           add, remove, transform, move, rotate, scale, rotateQuarter, calibrate, setOpacity, setVisible, setLocked, setWhite, relink, setSize, reorder };
})();

if (typeof module !== "undefined") module.exports = { UnderlayMath, UnderlayModel };

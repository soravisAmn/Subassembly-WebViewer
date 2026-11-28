// Round 17b: Select tool + grips — page part (the pure part is js/grips.js; design docs/prompts/prompt-17b-design.md §5).
//   selectTool()      the Select button / V: ends the draw tool, command, annotation tool or Reference command; keeps the selection
//   renderGrips()     small squares on the selection (only in the Select state), drawn after the drawing (workspace.js render)
//   gripDown / gripMove / gripUp / gripCancel   the drag loop, called from workspace.js pointer events and main.js (Esc)
//   gripUl            the image underlay picked on the canvas (click on the picture where nothing else is): corner / centre grips, Delete
// A drag shows a ghost and commits on release as one Undo step; < 3 px = a click (shows the grip's hint when it cannot be dragged).
// Offset Edges end grips: the value goes to Start ± / End ± of that edge; Tab / a digit while dragging types the value (Enter applies).
"use strict";

let gripDrag = null;          // { g, it?, base, cur, ghost: [paths], value?, typing? } · base / cur: drawn frame, or world for underlays
let gripUl = null;            // id of the underlay picked on the canvas (M4)

function selectCtx(){
  const U = typeof Underlay !== "undefined" && Underlay ? Underlay : null;
  return { tool: draw.tool, cmdRunning: !!cmd.name, annTool: ann.tool, ulTool: U && U.tool ? U.tool.name : null, ulCal: !!(U && U.cal), addMode };
}
const inSelectState = () => Grips.isSelectState(selectCtx());
const ulOn = () => typeof Underlay !== "undefined" && Underlay && (typeof Edition === "undefined" || Edition.on("underlay"));

// the Select button / V
function selectTool(){
  if (gripDrag) gripCancel();
  const U = typeof Underlay !== "undefined" && Underlay ? Underlay : null;
  if (U && (U.tool || U.cal)) U.leave();
  if (ann.tool) annEnd();
  if (cmd.name) endCmd();
  if (draw.ix) intersectCancel();
  if (draw.tool) setTool(null);
  if (addMode) setAddMode(false);
  showBanner("");
  render();
  if (typeof updateRibbon === "function") updateRibbon();
}

// ---------- the picked underlay ----------
// a click on empty canvas (workspace.js endDrag): the picture under it becomes the selection -> true; else the pick is cleared
function gripPickUnderlay(px, py){
  const prev = gripUl;
  gripUl = null;
  if (!ulOn() || !inSelectState()) return false;
  const id = Grips.underlayAt(Underlay.list(), wx(px), wy(py), u => Underlay.sizeOf(u));
  if (!id){ if (prev) render(); return false; }
  gripUl = id;
  Underlay.select(id);
  setSelList([]);
  const u = Underlay.get(id);
  if (u && u.locked) flashBanner(t("grip.hint.locked", { name: u.name || u.id }));
  render();
  return true;
}
// the pick counts while nothing of the drawing is selected (a later click / box on the drawing replaces it)
const gripUlNow = () => gripUl && ulOn() && Underlay.get(gripUl) && !pickedList().length ? gripUl : null;
// Delete with a picked underlay: remove it (the palette's Remove; one undo step) -> true when done
function gripDeleteUnderlay(){
  const id = gripUlNow();
  if (!id) return false;
  gripUl = null;
  Underlay.remove(id);
  return true;
}

// ---------- grips of the selection ----------
function currentGrips(){
  const none = { grips: [], notes: [] };
  if (!inSelectState()) return none;
  const ul = gripUlNow();
  if (ul) return Grips.gripsFor([{ type: "ul", id: ul }], { underlays: Underlay.list(), size: u => Underlay.sizeOf(u) });
  // round 18: annotation grips (outside Edit too; js/annot.js annGripList), with the edited item's point / link grips
  const ann = typeof annGripList === "function" ? annGripList() : [];
  const it = state.editing ? editItem() : null, r = it && drawRes[it.id];
  const sel = it && it.spec && r ? selList().filter(s => s.item === it.id && (s.type === "dpt" || s.type === "dlink")).map(s => ({ type: s.type, id: s.id })) : [];
  const res = sel.length ? Grips.gripsFor(sel, { spec: it.spec, pos: r.pts }) : { grips: [], notes: [] };
  if (!ann.length) return res;
  const grips = [...res.grips, ...ann];
  if (grips.length > Grips.MAX) return { grips: [], notes: [t("grip.hint.tooMany", { n: grips.length, max: Grips.MAX })], tooMany: true };
  return { grips, notes: res.notes };
}
const isUlGrip = g => g.kind === "ulCorner" || g.kind === "ulCentre";
// grips placed in world coordinates (underlays, round 18 annotations); the others are in the edited item's frame
const isWorldGrip = g => isUlGrip(g) || Grips.isAnnGrip(g);
function gripScreen(at, world){
  if (world) return { x: sx(at.x), y: sy(at.y) };
  const r = drawRes[state.editing]; return { x: sx(r.ox + at.x), y: sy(r.oy + at.y) };
}
const pathD = (P, world) => P.map((q, j) => { const c = gripScreen(q, world); return (j ? "L" : "M") + c.x + " " + c.y; }).join(" ");
function renderGrips(){
  if (gripDrag){
    const w = isWorldGrip(gripDrag.g);
    for (const p of gripDrag.ghost || []) el("path", { d: pathD(p, w), class: "rubber" }, svg);
    const c = gripScreen(gripDrag.cur, w);
    el("rect", { x: c.x - 5, y: c.y - 5, width: 10, height: 10, class: "grip hot" }, svg);
    return;
  }
  const ul = gripUlNow();
  if (ul && inSelectState()){
    // the picked picture's outline (also when it is locked and has no grips)
    const u = Underlay.get(ul), { w, h } = Underlay.sizeOf(u);
    el("path", { d: pathD(UnderlayMath.corners(u.m, w, h), true) + " Z", class: "ul-pick" }, svg);
  }
  for (const g of currentGrips().grips){
    const c = gripScreen(g.at, isWorldGrip(g));
    el("rect", { x: c.x - 4, y: c.y - 4, width: 8, height: 8, class: "grip" + (g.drag ? "" : " off") + (g.kind === "mid" || g.kind === "ulCentre" ? " mid" : "") + (g.kind === "oeEnd" ? " oe" : "") + (Grips.isAnnGrip(g) ? " ann-grip" : ""),
                 "data-kind": "grip", "data-key": g.key }, svg);
  }
}

// ---------- the drag ----------
// snap while dragging: the drawing's object snaps (not the grip's own place) else grid / Ortho from the start, like Move
function gripSnap(m, base){
  const list = editSnapList(m, base, false).filter(c => Math.hypot(c.x - base.x, c.y - base.y) > 1e-9);
  return pickSnap(list, () => cmdFree(m, base));
}
const gripStep = () => state.bar.snap && state.bar.gridStep > 0 ? state.bar.gridStep : 0;
// the points a grip moves (point / link end = that point · mid = both ends)
const gripIds = g => g.kind === "mid" ? g.ends : [g.id];
function gripApply(spec, it, g, v){
  const r = drawRes[it.id];
  Ops.apply(spec, Ops.plan(spec, gripIds(g), false), v, r.flip, posOf(r), r.raw);
}
// links whose points moved after fn(trial copy) — the ghost
function gripGhost(it, fn){
  const r = drawRes[it.id], trial = JSON.parse(JSON.stringify(it.spec));
  const res = fn(trial);
  if (res && res.ok === false) return [];
  const ev = Spec.evaluate(trial, specCtx(it, { x: r.ox, y: r.oy })), moved = new Set();
  for (const id in ev.pts){
    const a = ev.pts[id], b = r.pts[id];
    if (!a.err && (!b || b.err || Math.abs(a.x - b.x) > 1e-9 || Math.abs(a.y - b.y) > 1e-9)) moved.add(id);
  }
  return trial.links.filter(l => ev.links[l.id] && ev.links[l.id].path && Spec.linkEnds(l).some(p => moved.has(p))).map(l => ev.links[l.id].path);
}
const oePatch = (g, value) => ({ edges: [{ link: g.edge, [g.field]: value }] });
// pointerdown on a grip (data-kind "grip") -> true = handled (workspace.js sets the pointer capture)
function gripDown(t, px, py){
  const g = currentGrips().grips.find(x => x.key === t.dataset.key);
  if (!g) return false;
  if (!g.drag){ if (g.hint) flashBanner(g.hint); return true; }
  drag = { type: "grip", px, py, moved: false };
  gripDrag = { g, it: isWorldGrip(g) ? null : editItem(), base: g.at, cur: g.at, ghost: [], start: isUlGrip(g) ? { x: wx(px), y: wy(py) } : null };
  return true;
}
function gripMove(px, py, e){
  const d = gripDrag;
  if (!d || d.typing) return;
  if (!drag.moved){ if (Grips.isClick(px - drag.px, py - drag.py)) return; drag.moved = true; }
  draw.lastPx = px; draw.lastPy = py;
  const g = d.g;
  if (Grips.isAnnGrip(g)){
    // round 18: annotation grip -> a patch shown live (annLive) and applied on release
    const M = { x: wx(px), y: wy(py) }, s = annGripPatch(g, M, px, py);
    d.patch = s ? s.patch : null;
    d.cur = g.kind === "annSize" || g.kind === "annText" || g.kind === "annSlope" ? g.at : { x: snapV(M.x), y: snapV(M.y) };
    annGripPreview(g, d.patch);
    render();
    if (s) showTip(px, py, s.tip);
    return;
  }
  if (isUlGrip(g)){
    // corner: the cursor (grid snap) is the corner's new place · centre: moved by the cursor's (grid-snapped) way from where it was pressed
    const u = Underlay.get(g.id), { w, h } = Underlay.sizeOf(u), cur = { x: snapV(wx(px)), y: snapV(wy(py)) };
    d.cur = g.kind === "ulCorner" ? cur : { x: g.at.x + cur.x - snapV(d.start.x), y: g.at.y + cur.y - snapV(d.start.y) };
    const m = Grips.underlayGripMatrix(u, g, g.at, d.cur, w, h, !!(e && e.shiftKey) && u.mode === "free");
    d.m = m;
    d.ghost = m ? [UnderlayMath.corners(m, w, h).concat([UnderlayMath.corners(m, w, h)[0]])] : [];
    render();
    const k = m ? Math.hypot(m[0], m[1]) / Math.hypot(u.m[0], u.m[1]) : null;
    showTip(px, py, g.kind === "ulCentre" ? t("cmdline.tip.dxdy", { dx: f3(d.cur.x - g.at.x), dy: f3(d.cur.y - g.at.y), len: f3(Math.hypot(d.cur.x - g.at.x, d.cur.y - g.at.y)) })
                                          : m ? t("grip.tip.scale", { k: k.toFixed(4) }) : t("ul.err.factor"));
    return;
  }
  const m = cmdLocal(px, py);
  if (g.kind === "oeEnd"){
    d.value = Grips.extFromDrag(g, m, gripStep());
    const v = Number(d.value || 0);
    d.cur = { x: g.base.x + g.dir.x * v, y: g.base.y + g.dir.y * v };
    d.ghost = gripGhost(d.it, sp => Logic.updateOffsetSet(sp, g.set, oePatch(g, d.value), oeOpts(d.it)));
    render();
    showTip(px, py, `${t(g.field === "extStart" ? "oe.dlg.start" : "oe.dlg.end")} ${Grips.fmtExt(d.value)}  (${g.edge})\n${t("grip.tip.type")}`);
    return;
  }
  const c = gripSnap(m, d.base);
  d.cur = { x: c.x, y: c.y };
  const v = Grips.dragPointVector(d.base, d.cur);
  d.ghost = gripGhost(d.it, sp => gripApply(sp, d.it, g, v));
  render();
  showTip(px, py, (c.label ? c.label + "\n" : "") + t("cmdline.tip.dxdy", { dx: f3(v.x), dy: f3(v.y), len: f3(Math.hypot(v.x, v.y)) }));
}
function gripCommit(gd){
  const g = gd.g;
  if (Grips.isAnnGrip(g)) return annGripCommit(g, gd.patch);
  if (isUlGrip(g)){
    if (!gd.m) return flashBanner(t("ul.err.factor"));
    const u = Underlay.get(g.id), T = Grips.worldTransform(u.m, gd.m);
    if (T) Underlay.apply(UnderlayModel.transform(Underlay.list(), g.id, T, t(g.kind === "ulCentre" ? "ul.h.move" : "ul.h.scale")));
    return;
  }
  if (g.kind === "oeEnd"){
    const r = specEdit(sp => Logic.updateOffsetSet(sp, g.set, oePatch(g, gd.value || ""), oeOpts(gd.it)), gd.it,
                       t("grip.undo.oe", { set: g.set, edge: g.edge, v: Grips.fmtExt(gd.value) }));
    if (r && r.ok && r.warnings && r.warnings.length) flashBanner(r.warnings.filter(w => !/^Removed/.test(w)).join(" · "));
    renderProps(true);
    return;
  }
  const v = Grips.dragPointVector(gd.base, gd.cur);
  if (Math.hypot(v.x, v.y) < 1e-12) return;
  specEdit(spec => gripApply(spec, gd.it, g, v), gd.it, t("grip.undo.move", { ids: gripIds(g).join(", ") }));
  renderProps(true);
}
function gripUp(d){
  const gd = gripDrag;
  if (gd && gd.typing) return;            // the typed value decides (Enter / Esc in the box)
  gripDrag = null;
  tip.style.display = "none";
  if (!gd || !d.moved){ render(); return; }
  gripCommit(gd);
  render();
}
function gripCancel(){
  if (gripDrag && Grips.isAnnGrip(gripDrag.g)) annGripPreview(gripDrag.g, null);
  gripDrag = null;
  if (drag && drag.type === "grip") drag = null;
  closeGripTyping();
  tip.style.display = "none";
  render();
}
// Offset Edges end grip: Tab / a digit while dragging = type Start ± / End ± (expressions allowed) · Enter applies · Esc cancels the drag
function gripTyping(first){
  const d = gripDrag;
  if (!d || d.g.kind !== "oeEnd") return false;
  d.typing = true;
  const box = $("dyn"), g = d.g;
  box.innerHTML = `<div class="dyn-h">${esc(t("grip.typeHead", { edge: g.edge }))}</div><label>${esc(t(g.field === "extStart" ? "oe.dlg.start" : "oe.dlg.end"))}<input data-f="grip"></label>`;
  const inp = box.querySelector("input");
  inp.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape"){ e.preventDefault(); gripCancel(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = inp.value.trim(), it = d.it;
    const test = Logic.updateOffsetSet(JSON.parse(JSON.stringify(it.spec)), g.set, oePatch(g, v), oeOpts(it));
    if (!test.ok){ inp.classList.add("bad"); flashBanner(test.error); return; }
    d.value = v;
    closeGripTyping();
    gripDrag = null; if (drag && drag.type === "grip") drag = null;
    tip.style.display = "none";
    gripCommit(d);
    render();
  });
  box.style.left = Math.max(4, (draw.lastPx || 40) + 16) + "px";
  box.style.top = Math.max(4, (draw.lastPy || 40) + 16) + "px";
  box.hidden = false;
  inp.focus();
  if (first) inp.value = first;
  return true;
}
function closeGripTyping(){ const b = $("dyn"); if (b && !b.hidden && b.querySelector("[data-f=grip]")){ b.hidden = true; b.innerHTML = ""; } }

// double-click on a line / point made by an Offset Set = Edit Offset Set… (the set itself has no grips)
svg.addEventListener("dblclick", e => {
  const k = e.target.dataset && e.target.dataset.kind;
  if ((k !== "dlink" && k !== "dpt") || !state.editing || e.target.dataset.id !== state.editing || !inSelectState()) return;
  const it = editItem(), os = it && it.spec && Spec.offsetSetOf(it.spec, e.target.dataset.sid);
  if (os){ e.preventDefault(); openOffsetSet(it, os.set.id); }
});

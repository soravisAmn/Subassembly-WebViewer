// Annotate tab on the page (round 10 M2 / M3, docs/display.md): Note / Note with leader, Dimension (h / v / aligned) and Slope label
// commands, drawing the annotations of a drawn item and the project's cross-item dimensions, selecting / dragging / deleting them
// and their Properties section.
//   Pure rules (values, auto label, slope text, note text, geometry, visibility, project helpers): js/display.js (Display).
//   Every spec change goes through the Logic API (addNote / addDim / addSlopeLabel / updateAnnotation / removeAnnotation) via specEdit
//   = one Undo step. Works outside Edit too: the item becomes unsaved (●) until Save (.cs).
//   A dimension whose two points are in different items is stored in the project file (WS().display, refs { item, point }) through
//   projEdit = the same Logic functions on a project doc, one Undo step (History covers WS().display); saved with Save project.
"use strict";

// tool: null | "dim" (free, round 18) | "h" | "v" | "aligned" (locked kinds: the round 10 aliases) | "text" | "leader" | "slope"
//   | "angle" | "radius" | "level" (round 18b)
//   (the round 10 tool names "note" / "noteL" are mapped to "text" / "leader" by annStart)
// stage: a (first point / text position / leader tip / level point) | b (second point / angle vertex) | c (angle: third point)
//   | place (dimension line / leader text) | text (typing) | link (slope) | arc (radius: an arc link)
// a / b = { item, id } (a real point) · ann.free = { item, x, y } (round 18: a free position in that item's evaluated frame)
// ann.shift = Shift held (Dimension: h / v)
const ann = { tool: null, stage: null, a: null, b: null, free: null, mouse: null, hover: null, shift: false };
// while dragging: { item, id, offset } (dimension line) | { item, id, at } (note text) | { proj: true, id, offset }
let annDrag = null;
const projMsgs = [];                 // project-level messages for the Messages palette (cross-item annotations removed)
const ANN_TOOL_NAME = { dim: "Dimension", text: "Text", leader: "Leader", h: tx("annot.dimH"), v: tx("annot.dimV"), aligned: tx("annot.dimA"), slope: "Slope label",
                        angle: "Angle", radius: "Radius", level: "Level" };
const ANN_KIND_TH = { h: tx("annot.horizontal"), v: tx("annot.vertical"), aligned: tx("annot.aligned") };
const isNoteTool = t => t === "text" || t === "leader";
const isDimTool = t => t === "dim" || t === "h" || t === "v" || t === "aligned";
const annTextPx = () => Style.textSize(curStyle());
const annFmt = () => Display.annDefaults(curStyle());       // round 18: Format defaults (style file)

// ---------------- the command ----------------
function annStart(tool){
  if (draw.tool) setTool(null);
  if (cmd.name) endCmd();
  closeTyping();
  const items = annItems();
  if (!items.length) return flashBanner(tx("annot.noDrawn"));
  tool = tool === "note" ? "text" : tool === "noteL" ? "leader" : tool;       // round 10 names (scripts / AI)
  Object.assign(ann, { tool, stage: tool === "slope" ? "link" : tool === "radius" ? "arc" : "a", a: null, b: null, free: null, mouse: null, hover: null, shift: false });
  if (!showNow().annot) flashBanner(state.bar.c3d ? tx("annot.c3dHidden") : tx("annot.offHidden"));
  annBanner(); render();
  if (typeof updateRibbon === "function") updateRibbon();
}
function annEnd(msg){
  if (!ann.tool) return;
  Object.assign(ann, { tool: null, stage: null, a: null, b: null, free: null, mouse: null, hover: null, shift: false });
  closeTyping(); tip.style.display = "none"; showBanner("");
  if (msg) flashBanner(msg);
  render();
  if (typeof updateRibbon === "function") updateRibbon();
}
function annBanner(){
  const N = ANN_TOOL_NAME[ann.tool];
  const st = ann.stage;
  if (ann.tool === "text"){
    showBanner(st === "a" ? tx("annot.p.text", { N }) : tx("annot.p.textType", { N }));
    return;
  }
  if (ann.tool === "leader"){
    showBanner(st === "a" ? tx("annot.p.leaderTip", { N }) : st === "place" ? tx("annot.p.leaderText", { N }) : tx("annot.p.textType", { N }));
    return;
  }
  // round 18b
  if (ann.tool === "angle"){
    showBanner(st === "a" ? tx("annot.p.angle1", { N }) : st === "b" ? tx("annot.p.angle2", { N, id: ann.a.id }) : tx("annot.p.angle3", { N, id: ann.a.id, v3: ann.b.id }));
    return;
  }
  if (ann.tool === "radius"){ showBanner(tx("annot.p.radius", { N })); return; }
  if (ann.tool === "level"){ showBanner(tx("annot.p.level", { N })); return; }
  if (ann.tool === "dim" && st === "place"){
    showBanner(tx("annot.p.dimFree", { N, id: ann.a.id, v3: ann.b.id, kind: ANN_KIND_TH[annKindNow()] }));
    return;
  }
  showBanner(st === "a" ? (ann.tool === "dim" ? tx("annot.p.dimStart", { N }) : tx("annot.p.dim1", { N }))
           : st === "b" ? tx("annot.p.dim2", { N, id: ann.a.id })
           : st === "place" ? tx("annot.p.dimPlace", { N, id: ann.a.id, v3: ann.b.id })
           : tx("annot.p.slope", { N }));
}
// the kind of the dimension being placed: a locked tool's own, else the Shift rule (Display.dimKindFor) from the mouse
function annKindNow(){
  if (ann.tool !== "dim") return ann.tool;
  const P = ann.a && ann.b ? annPickPts() : null;
  if (!P || !ann.mouse) return "aligned";
  return Display.dimKindFor(P.A, P.B, { x: wx(ann.mouse.px), y: wy(ann.mouse.py) }, ann.shift);
}
// a drawn item whose .cs cannot be written (hand-written file without an SA-DRAWING block): no display data, it could never be saved
const annCantSave = it => it && it.spec && !canSaveDrawing(it) ? tx("annot.noBlock", { v1: itemLabel(it) }) : null;
// items that can take annotation picks now: drawn items (sa-spec) · in Edit only the edited one · not while an AI proposal
// is pending on it (its annotations are hidden then, and accepting replaces its spec)
const annItems = () => allItems().filter(it => it.spec && drawRes[it.id] && (!state.editing || it.id === state.editing) && !Proposals.pendingFor(it.id));
const annLocal = (it, px, py) => { const r = drawRes[it.id]; return { x: wx(px) - r.ox, y: wy(py) - r.oy }; };
// world position of a picked point { item, id } (+ flip of its item) or null
function annWorld(ref){
  const it = ref && itemById(ref.item), r = it && drawRes[it.id], q = r && Display.pt(r, ref.id);
  return q ? { x: r.ox + q.x, y: r.oy + q.y, flip: r.flip } : null;
}
// world position of a project ref { item, point }: null when the item is missing / has no drawing (file missing) / has a pending
// AI proposal / the point does not occur now
function projLook(ref){
  const it = itemById(ref.item);
  if (!it || !it.spec || Proposals.pendingFor(it.id)) return null;
  return annWorld({ item: it.id, id: ref.point });
}
// nearest real point (point id) of a drawn item within SNAP_PX
function annPickPoint(px, py){
  let best = null, bestD = SNAP_PX;
  for (const it of annItems()){
    const r = drawRes[it.id];
    for (const p of it.spec.points){
      const q = r.pts[p.id];
      if (!q || q.err || Spec.isAux(p) && !auxShown()) continue;
      const d = Math.hypot(sx(r.ox + q.x) - px, sy(r.oy + q.y) - py);
      if (d < bestD){ bestD = d; best = { item: it.id, id: p.id }; }
    }
  }
  return best;
}
// nearest straight link within 7 px
function annPickLink(px, py){
  let best = null, bestD = 7;
  for (const it of annItems()){
    const r = drawRes[it.id];
    for (const l of it.spec.links){
      const q = r.links[l.id];
      if (!Display.isStraight(l) || !q || q.err || !q.path || Spec.isAux(l) && !auxShown()) continue;
      const a = q.path[0], b = q.path[q.path.length - 1];
      const d = segDistPx(px, py, sx(r.ox + a.x), sy(r.oy + a.y), sx(r.ox + b.x), sy(r.oy + b.y));
      if (d < bestD){ bestD = d; best = { item: it.id, id: l.id }; }
    }
  }
  return best;
}
// round 18b: nearest arc link (drawn as an arc now: res.links[id].arc) within 7 px of its drawn path
function annPickArc(px, py){
  let best = null, bestD = 7;
  for (const it of annItems()){
    const r = drawRes[it.id];
    for (const l of it.spec.links){
      const q = r.links[l.id];
      if (!q || q.err || !q.arc || !q.path || Spec.isAux(l) && !auxShown()) continue;
      for (let j = 1; j < q.path.length; j++){
        const a = q.path[j - 1], b = q.path[j];
        const d = segDistPx(px, py, sx(r.ox + a.x), sy(r.oy + a.y), sx(r.ox + b.x), sy(r.oy + b.y));
        if (d < bestD){ bestD = d; best = { item: it.id, id: l.id }; }
      }
    }
  }
  return best;
}
function segDistPx(px, py, ax, ay, bx, by){
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function annMove(px, py, shift){
  if (ann.stage === "text") return;
  ann.mouse = { px, py };
  if (shift !== undefined) ann.shift = !!shift;
  ann.hover = ann.stage === "link" ? annPickLink(px, py) : ann.stage === "arc" ? annPickArc(px, py) : ann.stage === "place" ? null : annPickPoint(px, py);
  if (ann.tool === "dim" && ann.stage === "place") annBanner();
  render();
}
// round 18: the item a free position (floating text / free leader tip) belongs to: the edited one in Edit, else the drawn item
// with a point nearest to the mouse (its evaluated frame stores the position)
function annItemNear(px, py){
  const items = annItems();
  if (state.editing) return items.find(it => it.id === state.editing) || null;
  let best = null, bestD = Infinity;
  for (const it of items){
    const r = drawRes[it.id];
    for (const p of it.spec.points){
      const q = r.pts[p.id];
      if (!q || q.err) continue;
      const d = Math.hypot(sx(r.ox + q.x) - px, sy(r.oy + q.y) - py);
      if (d < bestD){ bestD = d; best = it; }
    }
  }
  return best;
}
// a free position at the mouse: { item, x, y } in that item's evaluated frame, or null (no drawn item)
function annFreeAt(px, py, itemId){
  const it = itemId ? itemById(itemId) : annItemNear(px, py);
  if (!it || !drawRes[it.id]) return null;
  const L = annLocal(it, px, py);
  return { item: it.id, x: L.x, y: L.y };
}
function annClick(px, py, shift){
  if (ann.stage === "text") return;                         // the text box is open: Enter / Esc
  if (shift !== undefined) ann.shift = !!shift;
  if (ann.stage === "link"){
    const h = annPickLink(px, py);
    if (!h) return flashBanner(tx("annot.needLink"));
    const it = itemById(h.item);
    if (annCantSave(it)) return flashBanner(annCantSave(it));
    const r = specEdit(sp => Logic.addSlopeLabel(sp, { link: h.id, format: annFmt().slopeFormat }), it, `Slope label ${h.id}`);
    return annDone(it, r);
  }
  // round 18b: Radius = a click on an arc link
  if (ann.stage === "arc"){
    const h = annPickArc(px, py);
    if (!h) return flashBanner(tx("annot.needArc"));
    const it = itemById(h.item);
    if (annCantSave(it)) return flashBanner(annCantSave(it));
    return annDone(it, specEdit(sp => Logic.addRadius(sp, { link: h.id }), it, `Radius ${h.id}`));
  }
  // Level = a click on a point (text 10 px right and up from it, Side = Right frame)
  if (ann.tool === "level"){
    const h = annPickPoint(px, py);
    if (!h) return flashBanner(tx("annot.needPoint"));
    const it = itemById(h.item);
    if (annCantSave(it)) return flashBanner(annCantSave(it));
    const o = { point: h.id, dx: +Math.abs(wx(10) - wx(0)).toFixed(3), dy: +Math.abs(wy(0) - wy(10)).toFixed(3) };
    return annDone(it, specEdit(sp => Logic.addLevel(sp, o), it, `Level ${h.id}`));
  }
  // Angle = point 1 -> vertex -> point 2 (three different points of one subassembly)
  if (ann.tool === "angle"){
    const h = annPickPoint(px, py);
    if (!h) return flashBanner(tx("annot.needPoint"));
    if (ann.stage === "a"){
      if (annCantSave(itemById(h.item))) return flashBanner(annCantSave(itemById(h.item)));
      ann.a = h; ann.stage = "b"; annBanner(); render(); return;
    }
    if (h.item !== ann.a.item) return flashBanner(tx("annot.sameItem"));
    if (h.id === ann.a.id || (ann.b && h.id === ann.b.id)) return flashBanner(tx("annot.otherPoint"));
    if (ann.stage === "b"){ ann.b = h; ann.stage = "c"; annBanner(); render(); return; }
    const it = itemById(h.item), o = { a: ann.a.id, v: ann.b.id, b: h.id };
    return annDone(it, specEdit(sp => Logic.addAngle(sp, o), it, `Angle ${o.a}–${o.v}–${o.b}`));
  }
  // round 18: Text = one click (a point = anchored, elsewhere = floating) then type
  if (ann.tool === "text" && ann.stage === "a"){
    const h = annPickPoint(px, py), f = h ? null : annFreeAt(px, py);
    const it = itemById(h ? h.item : f && f.item);
    if (!it) return flashBanner(tx("annot.noDrawn"));
    if (annCantSave(it)) return flashBanner(annCantSave(it));
    const r = drawRes[it.id];
    let at;
    if (h){
      // anchored: 8 px right / up from the point (Side = Right frame), so the text does not sit on it
      at = { point: h.id, dx: +Math.abs(wx(8) - wx(0)).toFixed(3), dy: +Math.abs(wy(0) - wy(8)).toFixed(3) };
    } else at = Display.toStored(f, r.flip);
    return annTextBox(it, { at, leader: null }, px, py);
  }
  // Leader: the tip (a point = attached: the text is anchored to it and the leader follows it; elsewhere = a free tip)
  if (ann.tool === "leader" && ann.stage === "a"){
    const h = annPickPoint(px, py), f = h ? null : annFreeAt(px, py);
    const it = itemById(h ? h.item : f && f.item);
    if (!it) return flashBanner(tx("annot.noDrawn"));
    if (annCantSave(it)) return flashBanner(annCantSave(it));
    if (h) ann.a = h; else ann.free = f;
    ann.stage = "place"; ann.mouse = { px, py }; annBanner(); render(); return;
  }
  if (ann.tool === "leader" && ann.stage === "place"){
    const itemId = ann.a ? ann.a.item : ann.free.item, it = itemById(itemId), r = it && drawRes[it.id];
    if (!r) return annEnd();
    const T = annLocal(it, px, py);
    if (ann.a){
      const A = Display.pt(r, ann.a.id);
      if (!A) return annEnd(tx("annot.pointOff"));
      const o = Display.noteOffsetAt(A, r.flip, T);
      return annTextBox(it, { at: { point: ann.a.id, dx: +o.dx.toFixed(3), dy: +o.dy.toFixed(3) }, leader: ann.a.id }, px, py);
    }
    return annTextBox(it, { at: Display.toStored(T, r.flip), leader: Display.toStored(ann.free, r.flip) }, px, py);
  }
  if (ann.stage === "a" || ann.stage === "b"){
    const h = annPickPoint(px, py);
    if (!h){ flashBanner(tx("annot.needPoint")); return; }
    if (ann.stage === "a" && annCantSave(itemById(h.item))){ flashBanner(annCantSave(itemById(h.item))); return; }
    if (ann.stage === "a"){ ann.a = h; ann.stage = "b"; ann.mouse = { px, py }; annBanner(); render(); return; }
    if (h.item === ann.a.item && h.id === ann.a.id){ flashBanner(tx("annot.otherPoint")); return; }
    // same item: its .cs (an item that cannot be saved is refused) · another item: the project file
    if (h.item === ann.a.item && annCantSave(itemById(h.item))){ flashBanner(annCantSave(itemById(h.item))); return; }
    ann.b = h; ann.stage = "place"; ann.mouse = { px, py }; annBanner(); render(); return;
  }
  if (ann.stage === "place") annCommit(annOffsetAt(px, py), annKindNow());
}
// dimension being placed: world points of the two picks (the same formula serves one item and two items)
function annPickPts(){
  const A = annWorld(ann.a), B = annWorld(ann.b);
  return A && B ? { A, B, F: A.flip === -1 ? -1 : 1 } : null;
}
// offset from the mouse position (dimension line through the mouse) for the kind shown now
function annOffsetAt(px, py, kind){
  const P = annPickPts();
  return P ? Display.offsetAt(kind || annKindNow(), P.A, P.B, P.F, { x: wx(px), y: wy(py) }) : 0;
}
// decimals are not stored (round 18): the dimension shows the Format default until Properties sets its own
function annCommit(offset, kind){
  const off = +(+offset).toFixed(3), K = kind || annKindNow();
  const name = ann.tool === "dim" ? `${ANN_TOOL_NAME.dim} ${ANN_KIND_TH[K]}` : ANN_TOOL_NAME[ann.tool];
  if (ann.a.item === ann.b.item){
    const it = itemById(ann.a.item);
    const o = { kind: K, a: ann.a.id, b: ann.b.id, offset: off };
    return annDone(it, specEdit(sp => Logic.addDim(sp, o), it, `${name} ${o.a}–${o.b}`));
  }
  // two items: a project-level dimension (project file), refs { item, point }
  const o = { kind: K, a: { item: ann.a.item, point: ann.a.id }, b: { item: ann.b.item, point: ann.b.id }, offset: off };
  const r = projEdit(doc => Logic.addDim(doc, o), tx("annot.crossUndo", { v1: name, id: ann.a.id, v3: ann.b.id }));
  if (!r || r.ok === false) return;
  annEnd();
  setSel({ type: "pann", id: r.result });
  flashBanner(tx("annot.crossSaved", { result: r.result }));
}
function annDone(it, r){
  if (!r || r.ok === false) return;           // the error is in the banner (specEdit)
  annEnd();
  setSel({ type: "dann", item: it.id, id: r.result });
}
// Text / Leader: a multi-line box at the clicked place (round 18: Enter = OK, Shift+Enter = new line, Esc = cancel)
//   o = { at, leader } as addNote takes them
function annTextBox(it, o, px, py){
  ann.stage = "text"; ann.mouse = { px, py }; ann.pending = { item: it.id, ...o }; annBanner(); render();
  const box = $("dyn");
  draw.typing = true;
  box.innerHTML = tx("annot.textBox", { v1: esc(ANN_TOOL_NAME[ann.tool]) });
  const inp = box.querySelector("textarea");
  inp.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey){
      e.preventDefault();
      const text = inp.value.replace(/\s+$/, "").replace(/^\s*\n/, "");
      if (!text.trim()) return;
      closeTyping();
      const res = specEdit(sp => Logic.addNote(sp, { text, ...o }), it, `${ANN_TOOL_NAME[ann.tool]} ${typeof o.at.point === "string" ? o.at.point : ""}`.trim());
      if (res && res.ok === false) return annEnd();
      annDone(it, res);
    } else if (e.key === "Escape"){ e.preventDefault(); annEnd(); }
    e.stopPropagation();
  });
  const mr = main.getBoundingClientRect();
  box.style.left = Math.max(4, Math.min(mr.width - 330, px + 8)) + "px";
  box.style.top = Math.max(4, Math.min(mr.height - 130, py + 12)) + "px";
  box.hidden = false; tip.style.display = "none";
  inp.focus();
}
// Tab / a digit while placing a dimension: type the distance of the dimension line (drawing units, sign = side);
// the kind shown when the box opened is kept (Shift does not change it while typing)
function annTyping(first){
  if (ann.stage !== "place" || !isDimTool(ann.tool)) return;
  const K = annKindNow();
  const box = $("dyn"), m = ann.mouse ? annOffsetAt(ann.mouse.px, ann.mouse.py, K) : 0;
  draw.typing = true;
  box.innerHTML = tx("annot.offBox", { v1: esc(ann.tool === "dim" ? `${ANN_TOOL_NAME.dim} ${ANN_KIND_TH[K]}` : ANN_TOOL_NAME[ann.tool]), v2: f3(m) });
  const inp = box.querySelector("input");
  inp.addEventListener("input", () => { const ok = !inp.value.trim() || isFinite(Expr.value(inp.value.trim(), {})); inp.classList.toggle("bad", !ok); });
  inp.addEventListener("keydown", e => {
    if (e.key === "Enter"){
      e.preventDefault();
      const t = inp.value.trim(), v = t ? Expr.value(t, {}) : m;
      if (!isFinite(v)) return;
      closeTyping(); annCommit(v, K);
    } else if (e.key === "Escape"){ e.preventDefault(); closeTyping(); }
    e.stopPropagation();
  });
  const mr = main.getBoundingClientRect(), p = ann.mouse || { px: mr.width / 2, py: mr.height / 2 };
  box.style.left = Math.max(4, Math.min(mr.width - 330, p.px + 16)) + "px";
  box.style.top = Math.max(4, Math.min(mr.height - 90, p.py + 20)) + "px";
  box.hidden = false; tip.style.display = "none";
  inp.focus();
  if (first){ inp.value = first; inp.dispatchEvent(new Event("input")); }
}
// keys while the command runs (main.js): true = handled
function annKey(e){
  if (!ann.tool) return false;
  if (e.key === "Escape"){ annEnd(); return true; }
  if (e.key === "Shift" && ann.tool === "dim"){ annShift(true); return false; }
  if (!isDimTool(ann.tool) || ann.stage !== "place") return false;
  if (e.key === "Tab"){ e.preventDefault(); annTyping(); return true; }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9.\-]$/.test(e.key)){ e.preventDefault(); annTyping(e.key); return true; }
  return false;
}
// Shift pressed / released while the Dimension tool runs: the preview switches between aligned and h / v at once
function annShift(on){
  if (ann.tool !== "dim" || ann.shift === on || draw.typing) return;
  ann.shift = on;
  if (ann.stage === "place") annBanner();
  render();
}
document.addEventListener("keyup", e => { if (e.key === "Shift") annShift(false); });
window.addEventListener("blur", () => annShift(false));

// ---------------- project-level annotations ----------------
// one Undo step on the project's display (WS().display) through the Logic API on a project doc (Display.projDoc)
function projEdit(fn, label){
  History.act(label || tx("annot.crossEdit"));
  const doc = Display.projDoc(WS().display, allItems());
  const r = fn(doc);
  if (r && r.ok === false){
    if (r.error) flashBanner(r.error);
    persist(); renderAll();                 // like specEdit: nothing changed, so History drops the label (the next change does not inherit it)
    return r;
  }
  if (doc.display) WS().display = doc.display; else delete WS().display;
  persist(); renderAll();
  return r;
}
// project-level messages belong to the workspace as it was: cleared on project open / new / scratch and on Undo / Redo
function projMsgsClear(){ projMsgs.length = 0; }
const projAnnFind = id => { const d = WS().display; return d ? Display.find({ display: d }, id) : null; };
// after an item / a point is removed (removeItem, removeAsm, specEdit): drop the project annotations bound to it, in the same
// Undo step, with a warning in Messages. An item whose .cs is missing (no spec) keeps its annotations, hidden.
function projCascade(){
  if (!WS().display) return;
  const { display, lost } = Display.projPrune(WS().display, allItems());
  if (!lost.length) return;
  if (display) WS().display = display; else delete WS().display;
  const msg = tx("annot.crossDelete", { v1: lost.map(x => x.id).join(", "), v2: [...new Set(lost.map(x => x.why))].join("; ") });
  projMsgs.push(msg);
  if (projMsgs.length > 5) projMsgs.shift();
  flashBanner(msg);
}

// ---------------- drawing ----------------
// end markers (round 18: Format › Arrow = tick | arrow | dot): screen-constant, oriented along the line
function annDefs(){
  if (svg.querySelector("#ann-arr")) return;
  const defs = el("defs", {}, svg);
  const mk = (id, refX) => el("marker", { id, viewBox: "0 0 10 10", refX, refY: 5, markerWidth: 9, markerHeight: 9,
                                          markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, defs);
  el("path", { d: "M0 1.5L10 5L0 8.5Z", class: "ann-arrow" }, mk("ann-arr", 10));
  el("path", { d: "M2 9L8 1", class: "ann-tick" }, mk("ann-tick", 5));
  el("circle", { cx: 5, cy: 5, r: 2.6, class: "ann-arrow" }, mk("ann-dot", 5));
}
const ANN_MARK = { arrow: "url(#ann-arr)", tick: "url(#ann-tick)", dot: "url(#ann-dot)" };
const annMark = arrow => ANN_MARK[arrow] || ANN_MARK.arrow;
// one dimension: A / B / p1 / p2 in screen px, text, classes, data attributes of the hit targets
//   o = { arrow, at (text position along the line 0-1) }
function drawDim(g, s, txt, fs, cls, attrs, o){
  annDefs();
  o = o || {};
  for (const [P, S] of [[s.A, s.p1], [s.B, s.p2]]) extLine(P, S, g, cls);
  const m = annMark(o.arrow);
  el("path", { d: `M${s.p1.x} ${s.p1.y}L${s.p2.x} ${s.p2.y}`, class: cls + " ann-line", "marker-start": m, "marker-end": m }, g);
  if (attrs) el("path", { d: `M${s.p1.x} ${s.p1.y}L${s.p2.x} ${s.p2.y}`, class: "ann-hit", ...attrs }, g);
  annText(txt, s.p1, s.p2, fs, g, cls, attrs || {}, o.at);
}
// screen points of a dimension from points in a frame placed at (ox, oy)
function dimScreen(d, A, B, F, off, ox, oy){
  const { p1, p2 } = Display.dimGeom(d, A, B, F, off);
  const S = p => ({ x: sx(ox + p.x), y: sy(oy + p.y) });
  return { A: S(A), B: S(B), p1: S(p1), p2: S(p2) };
}
// the result an annotation is drawn from: the current one, or (editing the item with "show all cases") the all-branches
// result, ghosted, when its point / link does not occur now (prompt 1.2)
function annRes(it, r, kind, a){
  if (Display.visible(it.spec, r, kind, a, {})) return { res: r, ghost: false };
  if (r.ghost && showAllCases(it) && Display.visible(it.spec, r.ghost, kind, a, {})) return { res: r.ghost, ghost: true };
  return null;
}
// the annotations of one drawn item (annotations layer, called from renderSpec through layers.ann)
//   round 18: Format defaults (decimals, prefix / suffix, arrow, slope format) and per-object size / arrow / text position
function renderAnnots(it, r, grp){
  const spec = it.spec;
  if (!spec.display || !showNow().annot) return;
  const X = p => sx(r.ox + p.x), Y = p => sy(r.oy + p.y), fs = annTextPx(), F = annFmt();
  const g = el("g", { class: "annots" }, grp);
  const live = x => annLive(x, it.id);
  for (const d0 of Display.list(spec, "dim")){
    const d = live(d0), v = annRes(it, r, "dim", d);
    if (!v) continue;
    const cls = "ann" + (selHas("dann", it.id, d.id) ? " sel" : "") + (v.ghost ? " ghost" : "");
    const s = dimScreen(d, v.res.pts[d.a], v.res.pts[d.b], r.flip, d.offset, r.ox, r.oy);
    drawDim(g, s, Display.dimText(spec, v.res, d, F), Display.sizeOf(d, fs), cls, { "data-kind": "dann", "data-id": it.id, "data-sid": d.id },
            { arrow: Display.arrowOf(d, F), at: Display.fracOf(d.textAt) });
  }
  for (const s0 of Display.list(spec, "slope")){
    const s = live(s0), v = annRes(it, r, "slope", s);
    if (!v) continue;
    const q = v.res.links[s.link], a = q.path[0], b = q.path[q.path.length - 1];
    const cls = "ann ann-slope" + (selHas("dann", it.id, s.id) ? " sel" : "") + (v.ghost ? " ghost" : "");
    annText(Display.slopeText(q, Display.slopeFormatOf(s, F), s.decimals), { x: X(a), y: Y(a) }, { x: X(b), y: Y(b) }, Display.sizeOf(s, fs), g, cls,
            { "data-kind": "dann", "data-id": it.id, "data-sid": s.id }, Display.fracOf(s.at));
  }
  for (const n0 of Display.list(spec, "note")){
    const n = live(n0), v = annRes(it, r, "note", n);
    if (!v) continue;
    const pl = Display.notePlace(v.res, n, r.flip);
    if (!pl) continue;
    const cls = "ann" + (selHas("dann", it.id, n.id) ? " sel" : "") + (v.ghost ? " ghost" : "");
    noteDraw(g, Display.noteText(spec, v.res, n), { x: X(pl.T), y: Y(pl.T) }, pl.anchor, pl.tip && { x: X(pl.tip), y: Y(pl.tip) }, Display.sizeOf(n, fs), cls,
             { "data-kind": "dann", "data-id": it.id, "data-sid": n.id }, Display.arrowOf(n, F));
  }
  // round 18b: angles, radius labels, levels (the arrow is the Format default: no per-object arrow for these kinds)
  const S = q => ({ x: X(q), y: Y(q) }), cl = (a, v) => "ann" + (selHas("dann", it.id, a.id) ? " sel" : "") + (v.ghost ? " ghost" : "");
  const hit = a => ({ "data-kind": "dann", "data-id": it.id, "data-sid": a.id });
  for (const a0 of Display.list(spec, "angle")){
    const a = live(a0), v = annRes(it, r, "angle", a);
    if (!v) continue;
    const P = v.res.pts;
    drawAngle(g, S(P[a.a]), S(P[a.v]), S(P[a.b]), Display.angleR(a), Display.angleText(v.res, a), Display.sizeOf(a, fs), cl(a, v), hit(a), Display.arrowOf({}, F));
  }
  for (const a0 of Display.list(spec, "radius")){
    const a = live(a0), v = annRes(it, r, "radius", a);
    if (!v) continue;
    const arc = Display.radiusArc(v.res, a), P = Display.arcPointAt(arc, a.at);
    drawRadius(g, S({ x: arc.cx, y: arc.cy }), S(P), Display.radiusText(v.res, a, F), Display.sizeOf(a, fs), cl(a, v), hit(a), Display.arrowOf({}, F));
  }
  for (const a0 of Display.list(spec, "level")){
    const a = live(a0), v = annRes(it, r, "level", a);
    if (!v) continue;
    const pl = Display.levelPlace(v.res, a, r.flip);
    drawLevel(g, S(pl.P), S(pl.T), pl.anchor, Display.levelText(v.res, a, F), Display.sizeOf(a, fs), cl(a, v), hit(a));
  }
}
// round 18b: an angle (screen points A, V, B): the arc of r px at V from V->A to V->B (the smaller side, Format arrow at both ends),
//   the text outside the arc on its bisector (horizontal); a wide invisible arc is the hit target
function drawAngle(g, A, V, B, rPx, txt, fs, cls, attrs, arrow){
  annDefs();
  const k = Display.angleGeom(A, V, B);
  const e1 = { x: V.x + rPx * Math.cos(k.a1), y: V.y + rPx * Math.sin(k.a1) }, e2 = { x: V.x + rPx * Math.cos(k.a1 + k.sw), y: V.y + rPx * Math.sin(k.a1 + k.sw) };
  const d = `M${e1.x} ${e1.y}A${rPx} ${rPx} 0 0 ${k.sw >= 0 ? 1 : 0} ${e2.x} ${e2.y}`, m = annMark(arrow);
  el("path", { d, class: cls + " ann-line", fill: "none", "marker-start": m, "marker-end": m }, g);
  if (attrs) el("path", { d, class: "ann-hit", fill: "none", ...attrs }, g);
  if (!txt) return;
  const tr = rPx + 4 + fs * 0.7, T = { x: V.x + tr * Math.cos(k.mid), y: V.y + tr * Math.sin(k.mid) };
  const t = el("text", { x: T.x, y: T.y, dy: "0.35em", class: cls + " ann-txt", "text-anchor": "middle", "font-size": fs, ...(attrs || {}) }, g);
  t.textContent = txt;
}
// round 18b: a radius label: a line from the centre C to the arc point P (Format arrow at P), a small centre mark, the text just
//   outside the arc (horizontal, growing away from the centre). A centre far off (> 200 px) gets a 60 px line only.
function drawRadius(g, C, P, txt, fs, cls, attrs, arrow){
  annDefs();
  const L = Math.hypot(P.x - C.x, P.y - C.y), u = L > 1e-9 ? { x: (P.x - C.x) / L, y: (P.y - C.y) / L } : { x: 1, y: 0 };
  const far = L > 200, S0 = far ? { x: P.x - u.x * 60, y: P.y - u.y * 60 } : C;
  const d = `M${S0.x} ${S0.y}L${P.x} ${P.y}`;
  el("path", { d, class: cls + " ann-line", "marker-end": annMark(arrow) }, g);
  if (!far) el("path", { d: `M${C.x - 4} ${C.y}L${C.x + 4} ${C.y}M${C.x} ${C.y - 4}L${C.x} ${C.y + 4}`, class: cls + " ann-ext" }, g);
  if (attrs) el("path", { d, class: "ann-hit", ...attrs }, g);
  if (!txt) return;
  const T = { x: P.x + u.x * 6, y: P.y + u.y * 6 };
  const t = el("text", { x: T.x, y: T.y, dy: u.y > 0.5 ? "0.9em" : u.y < -0.5 ? "-0.2em" : "0.35em", class: cls + " ann-txt",
                         "text-anchor": u.x >= 0 ? "start" : "end", "font-size": fs, ...(attrs || {}) }, g);
  t.textContent = txt;
}
// round 18b: a level: a triangle with its tip on the point P, the text at T (anchor start / end as an anchored Text), a thin line
//   from the triangle to the text when the text was moved away
function drawLevel(g, P, T, anchor, txt, fs, cls, attrs){
  el("path", { d: `M${P.x} ${P.y}L${P.x - 4.5} ${P.y - 7}L${P.x + 4.5} ${P.y - 7}Z`, class: cls + " ann-level", ...(attrs || {}) }, g);
  const sx0 = T.x + (anchor === "end" ? 3 : -3);
  if (Math.hypot(sx0 - P.x, T.y - P.y) > 12) el("path", { d: `M${P.x} ${P.y - 7}L${sx0} ${T.y}`, class: cls + " ann-ext" }, g);
  if (!txt) return;
  const t = el("text", { x: T.x, y: T.y, dy: "0.35em", class: cls + " ann-txt", "text-anchor": anchor, "font-size": fs, ...(attrs || {}) }, g);
  t.textContent = txt;
}
// the annotation as drawn now: while a drag / grip drag runs on it, its fields with the dragged values (annDrag: offset | at |
// patch) · owner = item id, or null for a project dimension
function annLive(a, owner){
  const d = annDrag;
  if (!d || d.id !== a.id || (owner == null ? !d.proj : d.proj || d.item !== owner)) return a;
  return { ...a, ...(d.patch || {}), ...(d.offset != null ? { offset: d.offset } : {}), ...(d.at ? { at: d.at } : {}) };
}
// note: text lines from T (upright, never mirrored; anchor start / end = grows away from the point) + leader with a marker at L
function noteDraw(g, txt, T, anchor, L, fs, cls, attrs, arrow){
  if (L){
    annDefs();
    const sx0 = T.x + (anchor === "end" ? 3 : -3);
    if (Math.hypot(L.x - sx0, L.y - T.y) > 6) el("path", { d: `M${sx0} ${T.y}L${L.x} ${L.y}`, class: cls + " ann-line", "marker-end": annMark(arrow) }, g);
  }
  const t = el("text", { x: T.x, y: T.y, class: cls + " ann-txt ann-note", "text-anchor": anchor, "font-size": fs, ...attrs }, g);
  String(txt).split("\n").forEach((line, i) => {
    const sp = el("tspan", { x: T.x, dy: i ? "1.25em" : "0.35em", ...attrs }, t);     // attrs: the click may land on a tspan
    sp.textContent = line || " ";
  });
  return t;
}
// the project's cross-item dimensions (annotations layer, after the items'); hidden when an item is missing / not drawn /
// has a pending AI proposal, or a point does not occur now · in Edit they are dimmed and cannot be picked, like other items
function renderProjAnnots(L){
  const d = WS().display;
  if (!d || !showNow().annot) return;
  const fs = annTextPx(), F = annFmt(), g = el("g", { class: "item proj-ann" + (state.editing ? " locked" : "") }, L);
  for (const dim0 of Display.list({ display: d }, "dim")){
    const dim = annLive(dim0, null), P = Display.projPoints(dim, projLook);
    if (!P) continue;
    const s = dimScreen(dim, P.A, P.B, P.F, dim.offset, 0, 0);
    drawDim(g, s, Display.projDimText(dim, P.A, P.B, F), Display.sizeOf(dim, fs), "ann" + (selHas("pann", dim.id) ? " sel" : ""), { "data-kind": "pann", "data-sid": dim.id },
            { arrow: Display.arrowOf(dim, F), at: Display.fracOf(dim.textAt) });
  }
}
// extension line: a small gap at the point, a little past the dimension line
function extLine(P, S, g, cls){
  const dx = S.x - P.x, dy = S.y - P.y, L = Math.hypot(dx, dy);
  if (L < 4) return;
  const ux = dx / L, uy = dy / L;
  el("path", { d: `M${P.x + ux * 3} ${P.y + uy * 3}L${S.x + ux * 4} ${S.y + uy * 4}`, class: cls + " ann-ext" }, g);
}
// text on the segment s1-s2 (screen) at fraction t (default the middle), above it, kept upright
function annText(txt, s1, s2, fs, g, cls, attrs, t){
  if (!txt) return;
  const f = t == null ? 0.5 : t;
  const ang = Display.upright(Math.atan2(s2.y - s1.y, s2.x - s1.x) * 180 / Math.PI), rad = ang * Math.PI / 180;
  const mx = s1.x + (s2.x - s1.x) * f + Math.sin(rad) * 4, my = s1.y + (s2.y - s1.y) * f - Math.cos(rad) * 4;    // 4 px to the upper side of the line
  const e = el("text", { x: mx, y: my, class: cls + " ann-txt", "text-anchor": "middle", "font-size": fs, transform: `rotate(${ang.toFixed(2)} ${mx} ${my})`, ...attrs }, g);
  e.textContent = txt;
}
// the running command: picked points, hover, preview of the dimension line / text / leader
function renderAnnOverlay(){
  if (!ann.tool) return;
  const mark = (h, cls) => {
    const w = h && ann.stage !== "link" && ann.stage !== "arc" ? annWorld(h) : null;
    if (w) el("circle", { cx: sx(w.x), cy: sy(w.y), r: 7, class: "snap" + (cls ? " " + cls : "") }, svg);
  };
  if ((ann.stage === "link" || ann.stage === "arc") && ann.hover){
    const it = itemById(ann.hover.item), r = drawRes[it.id], q = r.links[ann.hover.id];
    if (q && q.path) el("path", { d: q.path.map((p, j) => (j ? "L" : "M") + sx(r.ox + p.x) + " " + sy(r.oy + p.y)).join(" "), class: "sel-link" }, svg);
    return;
  }
  mark(ann.a, "hot"); mark(ann.b, "hot"); mark(ann.hover, "");
  if (!ann.mouse) return;
  const fs = annTextPx(), F = annFmt();
  // round 18b: Angle preview (vertex picked): the arms and the arc to the hovered point / the mouse
  if (ann.tool === "angle"){
    const A = annWorld(ann.a), V = ann.b && annWorld(ann.b);
    if (!A || !V) return;
    const B = ann.hover && ann.hover.item === ann.a.item ? annWorld(ann.hover) : { x: wx(ann.mouse.px), y: wy(ann.mouse.py) };
    const g = el("g", { class: "annots preview" }, svg), S = p => ({ x: sx(p.x), y: sy(p.y) });
    el("path", { d: `M${S(A).x} ${S(A).y}L${S(V).x} ${S(V).y}L${S(B).x} ${S(B).y}`, class: "ann ann-ext" }, g);
    const v = Display.angleValue({ pts: { a: A, v: V, b: B } }, { a: "a", v: "v", b: "b" });
    drawAngle(g, S(A), S(V), S(B), Display.ANGLE_R, v == null ? "" : v.toFixed(Display.ANGLE_DECIMALS) + "°", fs, "ann", null, F.arrow);
    return;
  }
  if (isNoteTool(ann.tool)){
    const g = el("g", { class: "annots preview" }, svg);
    if (ann.stage === "a"){
      if (ann.tool === "text" && !ann.hover) noteDraw(g, tx("annot.textDots"), { x: ann.mouse.px + 4, y: ann.mouse.py }, "start", null, fs, "ann", {});
      return;
    }
    // the leader tip picked (a point or a free tip) and the text following the mouse (or the text box open at its place)
    const tipW = ann.a ? annWorld(ann.a) : ann.free ? (() => { const r = drawRes[ann.free.item]; return r && { x: r.ox + ann.free.x, y: r.oy + ann.free.y }; })() : null;
    const tipS = tipW && { x: sx(tipW.x), y: sy(tipW.y) };
    const T = { x: ann.mouse.px, y: ann.mouse.py };
    const anchor = tipS && tipS.x > T.x ? "end" : "start";
    if (tipS && !ann.a) el("circle", { cx: tipS.x, cy: tipS.y, r: 4, class: "snap hot" }, svg);
    noteDraw(g, ann.stage === "text" ? "" : tx("annot.textDots"), T, anchor, tipS, fs, "ann", {}, F.arrow);
    return;
  }
  if (ann.stage !== "place") return;
  const g = el("g", { class: "annots preview" }, svg);
  const P = annPickPts();
  if (!P) return;
  const K = annKindNow();
  const d = { kind: K, a: ann.a.id, b: ann.b.id, offset: annOffsetAt(ann.mouse.px, ann.mouse.py, K), label: "auto" };
  const it = itemById(ann.a.item);
  const txt = ann.a.item === ann.b.item ? Display.dimText(it.spec, drawRes[it.id], d, F) : Display.projDimText(d, P.A, P.B, F);
  drawDim(g, dimScreen(d, P.A, P.B, P.F, d.offset, 0, 0), txt, fs, "ann", null, { arrow: F.arrow });
}

// ---------------- select / drag / delete ----------------
// pointerdown on an annotation (workspace.js): drag a dimension line = offset only, a note text = dx / dy only; a click selects
function annPointerDown(t, px, py){
  const sid = t.dataset.sid;
  if (t.dataset.kind === "pann"){
    if (state.editing || !projAnnFind(sid)) return false;            // dimmed and locked in Edit, like other items
    drag = { type: "ann", proj: true, id: sid, kind: "dim", px, py, moved: false };
    return true;
  }
  const id = t.dataset.id;
  if (state.editing && id !== state.editing) return false;          // other items are locked in Edit
  const it = itemById(id), f = it && it.spec && Display.find(it.spec, sid);
  if (!f) return false;
  drag = { type: "ann", item: id, id: sid, kind: f.kind, px, py, moved: false };
  if (f.kind === "note"){
    // grab offset: where in the text the mouse took it (the text follows the mouse without a jump)
    const r = drawRes[id], pl = r && (Display.notePlace(r, f.ann, r.flip) || (r.ghost && Display.notePlace(r.ghost, f.ann, r.flip)));
    if (!pl) return false;
    const T = pl.T, M = annLocal(it, px, py);
    drag.grab = { x: M.x - T.x, y: M.y - T.y };
  }
  if (f.kind === "level"){
    // round 18b: dragging a level moves its text (dx / dy), like an anchored Text
    const r = drawRes[id], pl = r && (Display.levelPlace(r, f.ann, r.flip) || (r.ghost && Display.levelPlace(r.ghost, f.ann, r.flip)));
    if (!pl) return false;
    const M = annLocal(it, px, py);
    drag.grab = { x: M.x - pl.T.x, y: M.y - pl.T.y };
  }
  return true;
}
function annDragMove(px, py){
  if (drag.proj){
    const f = projAnnFind(drag.id), P = f && Display.projPoints(f.ann, projLook);
    if (!P) return;
    annDrag = { proj: true, id: drag.id, offset: Display.offsetAt(f.ann.kind, P.A, P.B, P.F, { x: wx(px), y: wy(py) }) };
    return render();
  }
  if (drag.kind === "slope" || drag.kind === "angle" || drag.kind === "radius") return;     // grips move these (Select state)
  const it = itemById(drag.item), r = drawRes[it.id], a = Display.find(it.spec, drag.id).ann;
  const pt = id => Display.pt(r, id) || (r.ghost && Display.pt(r.ghost, id));
  if (drag.kind === "level"){
    const P = pt(a.point);
    if (!P) return;
    const M = annLocal(it, px, py), o = Display.noteOffsetAt(P, r.flip, { x: M.x - drag.grab.x, y: M.y - drag.grab.y });
    annDrag = { item: it.id, id: a.id, patch: { dx: +o.dx.toFixed(3), dy: +o.dy.toFixed(3) } };
    return render();
  }
  if (drag.kind === "note"){
    const M = annLocal(it, px, py);
    if (Display.isFloating(a)){          // round 18: a floating text moves its { x, y }
      annDrag = { item: it.id, id: a.id, at: Display.toStored({ x: M.x - drag.grab.x, y: M.y - drag.grab.y }, r.flip) };
      return render();
    }
    const A = pt(a.at.point);
    if (!A) return;
    const o = Display.noteOffsetAt(A, r.flip, { x: M.x - drag.grab.x, y: M.y - drag.grab.y });
    annDrag = { item: it.id, id: a.id, at: { ...a.at, dx: +o.dx.toFixed(3), dy: +o.dy.toFixed(3) } };
    return render();
  }
  const A = pt(a.a), B = pt(a.b);
  if (!A || !B) return;
  annDrag = { item: it.id, id: a.id, offset: Display.offsetAt(a.kind, A, B, r.flip, annLocal(it, px, py)) };
  render();
}
function annDragEnd(d){
  const cur = annDrag && annDrag.id === d.id && d.moved ? annDrag : null;
  annDrag = null;
  if (d.proj){
    if (cur) projEdit(doc => Logic.updateAnnotation(doc, d.id, { offset: +cur.offset.toFixed(3) }), tx("annot.moveDim", { id: d.id }));
    return setSel({ type: "pann", id: d.id });
  }
  const it = itemById(d.item);
  if (cur && it && cur.patch){       // round 18b: a level text
    specEdit(sp => Logic.updateAnnotation(sp, d.id, cur.patch), it, tx("annot.moveNote", { id: d.id }));
  } else if (cur && it){
    const patch = cur.at ? { at: "point" in cur.at ? { dx: cur.at.dx, dy: cur.at.dy } : { x: cur.at.x, y: cur.at.y } } : { offset: +cur.offset.toFixed(3) };
    specEdit(sp => Logic.updateAnnotation(sp, d.id, patch), it, cur.at ? tx("annot.moveNote", { id: d.id }) : tx("annot.moveDim", { id: d.id }));
  }
  setSel({ type: "dann", item: d.item, id: d.id });
}
// Delete with annotations selected: one Undo step (an item's annotations, or the project's)
// item annotations (dann, any number of items) and project ones (pann) together = one Undo step (History.batch)
function deleteAnnots(list){
  const proj = list.filter(o => o.type === "pann").map(o => o.id);
  const byItem = new Map();
  for (const o of list) if (o.type === "dann") byItem.set(o.item, [...(byItem.get(o.item) || []), o.id]);
  const all = [...proj, ...[...byItem.values()].flat()];
  if (!all.length) return;
  let ok = true;
  History.batch(tx("annot.delete", { v1: all.join(", ") }), () => {
    if (proj.length){ const r = projEdit(doc => Logic.removeAnnotation(doc, proj)); ok = ok && !!(r && r.ok); }
    for (const [id, ids] of byItem){
      const it = itemById(id);
      if (!it) continue;
      const r = specEdit(sp => Logic.removeAnnotation(sp, ids), it);
      ok = ok && !!(r && r.ok);
    }
  });
  persist(); renderAll();
  const one = byItem.size === 1 && !proj.length ? [...byItem.keys()][0] : null;
  if (ok) setSel(state.editing ? { type: "item", item: state.editing } : one ? { type: "item", item: one } : { type: "ws" });
}

// ---------------- Properties: "Display" of an annotation ----------------
function annField(g, label, small, input){ const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, g); row.appendChild(input); return input; }
function annSelect(opts, val, on){ const x = document.createElement("select"); x.innerHTML = opts.map(([v, t]) => `<option value="${esc(String(v))}">${esc(t)}</option>`).join(""); x.value = String(val); x.onchange = () => on(x.value); return x; }
function annNumber(val, step, on, min, max){
  const x = document.createElement("input"); x.type = "number"; x.step = step; x.value = val;
  if (min != null) x.min = min; if (max != null) x.max = max;
  x.onchange = () => { const v = +x.value; if (x.value !== "" && isFinite(v)) on(v); else renderProps(true); };
  return x;
}
// kind / decimals / offset rows of a dimension (item or project)
function annDimRows(g, a, edit){
  annField(g, tx("annot.direction"), "", annSelect(Display.KINDS.map(k => [k, ANN_KIND_TH[k]]), a.kind, v => edit({ kind: v }, tx("annot.directionUndo", { id: a.id, v2: ANN_KIND_TH[v] }))));
  const F = annFmt();
  // round 18: empty = the Format default (the field is removed); a value = this dimension's own
  annField(g, tx("annot.decimals"), tx("annot.optHint", { v: F.decimals }), annOptNum(a.decimals, 1, F.decimals, 0, 6, true, v => edit({ decimals: v }, tx("annot.decimalsUndo", { id: a.id }))));
  annField(g, tx("annot.offset"), tx("annot.offsetHint"), annNumber(a.offset, 0.1, v => edit({ offset: v }, tx("annot.offsetUndo", { id: a.id }))));
  annField(g, tx("annot.prefix"), tx("annot.optHint", { v: F.prefix ? `"${F.prefix}"` : "—" }), annOptText(a.prefix, 20, v => edit({ prefix: v }, tx("annot.prefixUndo", { id: a.id }))));
  annField(g, tx("annot.suffix"), tx("annot.optHint", { v: F.suffix ? `"${F.suffix}"` : "—" }), annOptText(a.suffix, 20, v => edit({ suffix: v }, tx("annot.suffixUndo", { id: a.id }))));
  annOptCommon(g, a, edit, true);
  annField(g, tx("annot.textAt"), tx("annot.textAtHint"), annOptNum(a.textAt, 0.05, 0.5, 0, 1, false, v => edit({ textAt: v }, tx("annot.textAtUndo", { id: a.id }))));
}
// round 18: size (and arrow) rows shared by every kind: empty / Default = the Format default
function annOptCommon(g, a, edit, arrow){
  const F = annFmt();
  annField(g, tx("annot.size"), tx("annot.optHint", { v: annTextPx() + " px" }), annOptNum(a.size, 1, annTextPx(), 6, 48, true, v => edit({ size: v }, tx("annot.sizeUndo", { id: a.id }))));
  if (arrow) annField(g, tx("ribbon.fmt.arrow"), "", annSelect([["~default", tx("annot.defaultOf", { v: tx("annot.arrow." + F.arrow) })], ...Display.ARROWS.map(x => [x, tx("annot.arrow." + x)])],
          a.arrow || "~default", v => edit({ arrow: v === "~default" ? null : v }, tx("annot.arrowUndo", { id: a.id }))));
}
// a number that may be left empty (= null = the default); whole = integers only
function annOptNum(val, step, def, min, max, whole, on){
  const x = document.createElement("input"); x.type = "number"; x.step = step; x.min = min; x.max = max;
  x.value = val ?? ""; x.placeholder = String(def);
  x.onchange = () => {
    if (x.value === "") return on(null);
    const v = +x.value;
    if (isFinite(v) && v >= min && v <= max && (!whole || Number.isInteger(v))) on(v); else renderProps(true);
  };
  return x;
}
// a short text that may be left empty (= the default)
function annOptText(val, maxLen, on){
  const x = document.createElement("input"); x.type = "text"; x.maxLength = maxLen; x.value = val ?? "";
  x.onchange = () => on(x.value === "" ? null : x.value);
  return x;
}
// round 18b: the prefix of a radius / level label: the box shows the prefix in use; typing the built-in default (or leaving it as
//   it is) keeps the default, an empty box = no prefix, anything else = this label's own
function annPrefixRow(g, a, def, edit){
  const x = document.createElement("input"); x.type = "text"; x.maxLength = 20;
  x.value = typeof a.prefix === "string" ? a.prefix : def;
  x.onchange = () => edit({ prefix: x.value === def ? null : x.value }, tx("annot.prefixUndo", { id: a.id }));
  annField(g, tx("annot.prefix"), tx("annot.prefixDefHint", { v: def.trim() }), x);
}
function annHidden(g){
  if (!showNow().annot) div("hint", state.bar.c3d ? tx("annot.c3dNoShow") : tx("annot.offNoShow"), g);
}
function propsAnnot(box, it, s){
  const f = Display.find(it.spec, s.id);
  if (!f) return;
  const a = f.ann, r = drawRes[it.id];
  const edit = (patch, label) => { specEdit(sp => Logic.updateAnnotation(sp, a.id, patch), it, label || tx("annot.editUndo", { id: a.id })); renderProps(true); };
  const g = group(box, "Display");
  if (f.kind === "dim"){
    const val = r ? Display.dimValue(it.spec, r, a) : null;
    kv(g, [[tx("annot.kind"), "Dimension " + ANN_KIND_TH[a.kind]], [tx("annot.points"), `${a.a} – ${a.b}`], [tx("annot.value"), val == null ? tx("annot.pointOffHidden") : r && Display.dimText(it.spec, r, a, annFmt())]]);
    const auto = Display.autoLabel(it.spec, a);
    const params = it.spec.params.filter(p => p.name !== (it.spec.side && it.spec.side.param)).map(p => p.name);
    const cur = a.label === null ? "\~none" : a.label === undefined || a.label === "auto" ? "auto" : a.label;
    annField(g, tx("annot.paramLabel"), "", annSelect([["auto", tx("annot.auto", { v1: auto ? ` (${auto})` : tx("annot.notFound") })], ...params.map(p => [p, p]), ["\~none", tx("annot.noLabel")]], cur,
          v => edit({ label: v === "\~none" ? null : v }, tx("annot.paramLabelUndo", { id: a.id }))));
    annDimRows(g, a, edit);
  } else if (f.kind === "slope"){
    const q = r && r.links[a.link];
    const fmt = Display.slopeFormatOf(a, annFmt());
    kv(g, [[tx("annot.kind"), "Slope label"], ["Link", a.link], [tx("annot.value"), q && !q.err && q.path ? Display.slopeText(q, fmt, a.decimals) : tx("annot.linkOffHidden")]]);
    annField(g, tx("annot.format"), "", annSelect(annSlopeFormats(), fmt, v => edit({ format: v }, tx("annot.formatUndo", { id: a.id }))));
    const dd = Display.SLOPE_DECIMALS[fmt === "auto" ? "ratio" : fmt];
    annField(g, tx("annot.decimals"), tx("annot.optHint", { v: dd }), annOptNum(a.decimals, 1, dd, 0, 6, true, v => edit({ decimals: v }, tx("annot.decimalsUndo", { id: a.id }))));
    annOptCommon(g, a, edit, false);
    annField(g, tx("annot.textAt"), tx("annot.slopeAtHint"), annOptNum(a.at, 0.05, 0.5, 0, 1, false, v => edit({ at: v }, tx("annot.textAtUndo", { id: a.id }))));
  } else if (f.kind === "angle"){
    // round 18b: the three points (vertex in the middle), arc radius px, decimals, size
    const shown = r && Display.angleText(r, a);
    kv(g, [[tx("annot.kind"), "Angle"], [tx("annot.value"), shown || tx("annot.pointOffHidden")]]);
    const pts = it.spec.points.filter(p => !Spec.isAux(p)).map(p => [p.id, p.id]);
    for (const [k, lb] of [["a", tx("annot.angleA")], ["v", tx("annot.angleV")], ["b", tx("annot.angleB")]])
      annField(g, lb, "", annSelect(pts, a[k], v => edit({ [k]: v }, tx("annot.pointsUndo", { id: a.id }))));
    annField(g, tx("annot.arcR"), tx("annot.optHint", { v: Display.ANGLE_R + " px" }), annOptNum(a.r, 1, Display.ANGLE_R, 8, 200, true, v => edit({ r: v }, tx("annot.arcRUndo", { id: a.id }))));
    annField(g, tx("annot.decimals"), tx("annot.optHint", { v: Display.ANGLE_DECIMALS }), annOptNum(a.decimals, 1, Display.ANGLE_DECIMALS, 0, 6, true, v => edit({ decimals: v }, tx("annot.decimalsUndo", { id: a.id }))));
    annOptCommon(g, a, edit, false);
  } else if (f.kind === "radius"){
    const shown = r && Display.radiusText(r, a, annFmt());
    kv(g, [[tx("annot.kind"), "Radius"], ["Link", a.link], [tx("annot.value"), shown || tx("annot.arcOffHidden")]]);
    const arcs = it.spec.links.filter(l => ["arc3", "arcR", "fillet"].includes(l.type)).map(l => [l.id, l.id]);
    annField(g, "Link", "", annSelect(arcs, a.link, v => edit({ link: v }, tx("annot.linkUndo", { id: a.id }))));
    annPrefixRow(g, a, Display.RADIUS_PREFIX, edit);
    const F = annFmt();
    annField(g, tx("annot.decimals"), tx("annot.optHint", { v: F.decimals }), annOptNum(a.decimals, 1, F.decimals, 0, 6, true, v => edit({ decimals: v }, tx("annot.decimalsUndo", { id: a.id }))));
    annOptCommon(g, a, edit, false);
    annField(g, tx("annot.textAt"), tx("annot.arcAtHint"), annOptNum(a.at, 0.05, 0.5, 0, 1, false, v => edit({ at: v }, tx("annot.textAtUndo", { id: a.id }))));
  } else if (f.kind === "level"){
    const shown = r && Display.levelText(r, a, annFmt());
    kv(g, [[tx("annot.kind"), "Level"], [tx("annot.value"), shown || tx("annot.pointOffHidden")]]);
    const pts = it.spec.points.filter(p => !Spec.isAux(p)).map(p => [p.id, p.id]);
    annField(g, tx("annot.levelPoint"), "", annSelect(pts, a.point, v => edit({ point: v }, tx("annot.attachUndo", { id: a.id, v }))));
    annPrefixRow(g, a, Display.LEVEL_PREFIX, edit);
    const F = annFmt();
    annField(g, tx("annot.decimals"), tx("annot.optHint", { v: F.decimals }), annOptNum(a.decimals, 1, F.decimals, 0, 6, true, v => edit({ decimals: v }, tx("annot.decimalsUndo", { id: a.id }))));
    annField(g, "dx", tx("annot.dxHint"), annNumber(a.dx, 0.1, v => edit({ dx: v }, `${a.id}: dx`)));
    annField(g, "dy", tx("annot.dyHint"), annNumber(a.dy, 0.1, v => edit({ dy: v }, `${a.id}: dy`)));
    annOptCommon(g, a, edit, false);
    div("hint", tx("annot.levelHint"), g);
  } else {
    const shown = r && Display.visible(it.spec, r, "note", a, {}) ? Display.noteText(it.spec, r, a) : tx("annot.pointOffHidden");
    kv(g, [[tx("annot.kind"), a.leader ? "Leader" : "Text"], [tx("annot.shownNow"), shown]]);
    // round 18: several lines (a new line in this box is a new line of the text)
    const txt = document.createElement("textarea"); txt.rows = 2; txt.value = a.text; txt.maxLength = 500; txt.className = "wide";
    txt.onchange = () => { const v = txt.value.replace(/\s+$/, ""); if (v.trim()) edit({ text: v }, tx("annot.textUndo", { id: a.id })); else renderProps(true); };
    annField(g, tx("annot.text"), tx("annot.textHint"), txt);
    const pts = it.spec.points.filter(p => !Spec.isAux(p)).map(p => [p.id, p.id]);
    if (Display.isFloating(a)){
      // round 18: a floating text (x, y from the origin, Side = Right frame); it follows nothing
      div("hint", tx("annot.floatingHint"), g);
      annField(g, tx("annot.attachTo"), "", annSelect([["~float", tx("annot.floating")], ...pts], "~float", v => { if (v !== "~float") edit({ at: { point: v } }, tx("annot.attachUndo", { id: a.id, v })); }));
      annField(g, "x", tx("annot.xHint"), annNumber(a.at.x, 0.1, v => edit({ at: { x: v } }, `${a.id}: x`)));
      annField(g, "y", "", annNumber(a.at.y, 0.1, v => edit({ at: { y: v } }, `${a.id}: y`)));
      const ldF = a.leader === null || a.leader === undefined ? "\~none" : typeof a.leader === "string" ? a.leader : "\~free";
      annField(g, tx("annot.leader"), "", annSelect([["\~none", tx("annot.none")], ...(ldF === "\~free" ? [["\~free", tx("annot.freeTip")]] : []), ...pts], ldF,
            v => { if (v !== "\~free") edit({ leader: v === "\~none" ? null : v }, tx("annot.leaderUndo", { id: a.id })); }));
    } else {
    // a leader that pointed at the old anchor moves with it
    annField(g, tx("annot.attachTo"), "", annSelect(pts, a.at.point, v => edit({ at: { point: v }, ...(a.leader && a.leader === a.at.point ? { leader: v } : {}) }, tx("annot.attachUndo", { id: a.id, v }))));
    const ld = a.leader === null || a.leader === undefined ? "\~none" : typeof a.leader === "string" ? a.leader : "\~free";
    annField(g, tx("annot.leader"), "", annSelect([["\~none", tx("annot.none")], ...(ld === "\~free" ? [["\~free", tx("annot.freeTip")]] : []), ...pts.map(([id]) => [id, id === a.at.point ? tx("annot.attachedPoint", { id }) : id])], ld,
          v => edit({ leader: v === "\~none" ? null : v }, tx("annot.leaderUndo", { id: a.id }))));
    annField(g, "dx", tx("annot.dxHint"), annNumber(a.at.dx, 0.1, v => edit({ at: { dx: v } }, `${a.id}: dx`)));
    annField(g, "dy", tx("annot.dyHint"), annNumber(a.at.dy, 0.1, v => edit({ at: { dy: v } }, `${a.id}: dy`)));
    }
    annOptCommon(g, a, edit, !!a.leader);
    // round 18: anchored <-> floating (keeps the text where it is now)
    if (r && Display.visible(it.spec, r, "note", a, {})){
      const pl = Display.notePlace(r, a, r.flip);
      if (pl && !Display.isFloating(a)) div("btns", null, g).append(btn(tx("annot.makeFloating"), () => edit({ at: Display.toStored(pl.T, r.flip) }, tx("annot.floatUndo", { id: a.id })), false, tx("annot.makeFloatingTip")));
    }
  }
  div("btns", null, g).append(btn(tx("sc.delete"), () => deleteAnnots([{ type: "dann", item: it.id, id: a.id }]), false, tx("annot.deleteTip")));
  annHidden(g);
  div("hint", tx("annot.inCs"), g);
}
// a project-level (cross-item) dimension: same options, stored in the project file
function propsProjAnnot(box, s){
  const f = projAnnFind(s.id);
  if (!f) return;
  const a = f.ann, P = Display.projPoints(a, projLook);
  const edit = (patch, label) => { projEdit(doc => Logic.updateAnnotation(doc, a.id, patch), label || tx("annot.editUndo", { id: a.id })); renderProps(true); };
  const name = ref => `${itemById(ref.item) ? itemLabel(itemById(ref.item)) : ref.item}:${ref.point}`;
  const g = group(box, "Display");
  kv(g, [[tx("annot.kind"), tx("annot.crossKind", { v1: ANN_KIND_TH[a.kind] })], [tx("annot.points"), `${name(a.a)} – ${name(a.b)}`],
         [tx("annot.value"), P ? Display.projDimText(a, P.A, P.B) : tx("annot.crossOffHidden")]]);
  annDimRows(g, a, edit);
  div("btns", null, g).append(btn(tx("sc.delete"), () => deleteAnnots([{ type: "pann", id: a.id }]), false, tx("annot.deleteTip")));
  annHidden(g);
  div("hint", tx("annot.inProject"), g);
}
// double-click an annotation = its options in Properties
// round 18: a Text / Leader edits its text in place (Select state); other annotations open Properties
svg.addEventListener("dblclick", e => {
  const k = e.target.dataset && e.target.dataset.kind;
  if (k !== "dann" && k !== "pann") return;
  if (k === "dann" && !ann.tool && !draw.typing){
    const it = itemById(e.target.dataset.id), R = svg.getBoundingClientRect();
    if (it && (!state.editing || it.id === state.editing) && annEditText(it, e.target.dataset.sid, e.clientX - R.left, e.clientY - R.top)){ e.preventDefault(); return; }
  }
  if (typeof Dock !== "undefined") Dock.show("props");
});

// ---------------- round 18: Delete all, Format panel ----------------
// slope format choices (labels in the string table; the values are the stored ones)
const annSlopeFormats = () => [["ratio", tx("annot.fmt.ratio")], ["ratioHV", tx("annot.fmt.ratioHV")], ["percent", tx("annot.fmt.percent")],
                               ["degrees", tx("annot.fmt.degrees")], ["auto", tx("annot.formatAuto")]];
// Annotate › Show › Delete all annotations: every annotation of every drawn item + the project's, after a question, one Undo step
function annDeleteAll(){
  const list = [];
  for (const it of allItems()) if (it.spec && (!state.editing || it.id === state.editing))
    for (const x of Display.all(it.spec)) list.push({ type: "dann", item: it.id, id: x.ann.id });
  if (!state.editing && WS().display) for (const x of Display.all({ display: WS().display })) list.push({ type: "pann", id: x.ann.id });
  if (!list.length) return flashBanner(tx("annot.noneToDelete"));
  if (!confirm(tx("annot.deleteAllAsk", { n: list.length }))) return;
  deleteAnnots(list);
}
// Format defaults live in the style file (Style.setAnn): a draft until Save style, no Undo step (like the Style palette)
function annFormatSet(grp, key, v){
  const st = StyleNow.style ? JSON.parse(JSON.stringify(StyleNow.style)) : Style.empty();
  try{ Style.setAnn(st, grp, key, v); }catch(e){ flashBanner(e.message); annFormatSync(true); return; }
  StyleNow.style = st;
  if (!StyleNow.file) StyleNow.file = styleFileName();
  styleChanged();
  annFormatSync(true);
}
// the widget of the Format panel (ribbon.js ribbonWidget "annfmt"): Text size, Decimals, Arrow, Slope format
function annFormatWidget(){
  const box = document.createElement("div"); box.className = "rb-fmt";
  const row = (label, tip, input) => {
    const l = document.createElement("label"); l.className = "rb-sc"; l.title = tip;
    l.innerHTML = `<span class="rl">${esc(label)}</span>`; l.appendChild(input); box.appendChild(l); return input;
  };
  const num = (id, min, max, on) => {
    const x = document.createElement("input"); x.type = "number"; x.id = id; x.min = min; x.max = max; x.step = 1;
    x.onchange = () => { const v = +x.value; if (x.value !== "" && Number.isInteger(v) && v >= min && v <= max) on(v); else annFormatSync(true); };
    return x;
  };
  const sel = (id, opts, on) => {
    const x = document.createElement("select"); x.id = id;
    x.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
    x.onchange = () => on(x.value); return x;
  };
  row(t("ribbon.fmt.size"), t("ribbon.fmt.sizeTip"), num("rb-fmt-size", 6, 48, v => annFormatSet("text", "size", v)));
  row(t("ribbon.fmt.decimals"), t("ribbon.fmt.decimalsTip"), num("rb-fmt-dec", 0, 6, v => annFormatSet("dim", "decimals", v)));
  row(t("ribbon.fmt.arrow"), t("ribbon.fmt.arrowTip"), sel("rb-fmt-arrow", Display.ARROWS.map(a => [a, t("annot.arrow." + a)]), v => annFormatSet("dim", "arrow", v)));
  row(t("ribbon.fmt.slope"), t("ribbon.fmt.slopeTip"), sel("rb-fmt-slope", annSlopeFormats(), v => annFormatSet("slope", "format", v)));
  return box;
}
// show the current defaults (updateRibbon); a control being typed in is left alone unless force
function annFormatSync(force){
  const F = annFmt(), vals = { "rb-fmt-size": annTextPx(), "rb-fmt-dec": F.decimals, "rb-fmt-arrow": F.arrow, "rb-fmt-slope": F.slopeFormat };
  for (const [id, v] of Object.entries(vals)){
    const x = $(id);
    if (x && (force || document.activeElement !== x)) x.value = String(v);
  }
}

// ---------------- round 18 M3: grips of the selected annotations (pure part: Grips.annGrips, js/grips.js) ----------------
// grips in world coordinates for every selected annotation that is shown and can be edited now (not in another item in Edit,
// not an item with a pending AI proposal, not a project dimension in Edit, not while Show › Annotations is off)
function annGripList(){
  const out = [];
  if (!showNow().annot) return out;
  for (const s of selList()){
    if (s.type === "dann"){
      const it = itemById(s.item), r = it && drawRes[it.id];
      if (!it || !it.spec || !r || (state.editing && it.id !== state.editing) || Proposals.pendingFor(it.id)) continue;
      const f = Display.find(it.spec, s.id);
      if (!f || !Display.visible(it.spec, r, f.kind, f.ann, {})) continue;
      const W = p => p ? { x: r.ox + p.x, y: r.oy + p.y } : null, a = f.ann;
      const o = { kind: f.kind, ann: a, owner: it.id, F: r.flip };
      if (f.kind === "dim") o.dim = { A: W(Display.pt(r, a.a)), B: W(Display.pt(r, a.b)) };
      else if (f.kind === "slope"){ const q = r.links[a.link]; o.slope = { a: W(q.path[0]), b: W(q.path[q.path.length - 1]) }; }
      else if (f.kind === "angle"){
        // round 18b: the arc grip sits on the bisector at the arc radius (px), worked out on screen like the drawing
        const A = W(Display.pt(r, a.a)), V = W(Display.pt(r, a.v)), B = W(Display.pt(r, a.b)), S = p => ({ x: sx(p.x), y: sy(p.y) });
        const k = Display.angleGeom(S(A), S(V), S(B)), rp = Display.angleR(a), sv = S(V);
        o.angle = { A, V, B, arcAt: { x: wx(sv.x + rp * Math.cos(k.mid)), y: wy(sv.y + rp * Math.sin(k.mid)) } };
      } else if (f.kind === "radius"){
        const g = Display.radiusArc(r, a);
        o.radius = { arc: { ...g, cx: r.ox + g.cx, cy: r.oy + g.cy } };
      } else if (f.kind === "level"){
        const pl = Display.levelPlace(r, a, r.flip);
        o.level = { P: W(pl.P), T: W(pl.T) };
      } else {
        const pl = Display.notePlace(r, a, r.flip);
        if (!pl) continue;
        o.note = { T: W(pl.T), tip: W(pl.tip), corner: annTextCorner(it.id, a.id, W(pl.T), Display.sizeOf(a, annTextPx())) };
      }
      out.push(...Grips.annGrips(o));
    } else if (s.type === "pann" && !state.editing){
      const f = projAnnFind(s.id), P = f && Display.projPoints(f.ann, projLook);
      if (P) out.push(...Grips.annGrips({ kind: "dim", ann: f.ann, owner: "", F: P.F, dim: { A: P.A, B: P.B } }));
    }
  }
  return out;
}
// the size grip of a text: the far top corner of its drawn box (world), half a text height above the first line's middle
function annTextCorner(item, id, T, size){
  const t = [...svg.querySelectorAll(".annots .ann-note")].find(e => e.dataset.id === item && e.dataset.sid === id);
  if (!t || !T) return null;
  const b = t.getBoundingClientRect(), R = svg.getBoundingClientRect();
  const end = t.getAttribute("text-anchor") === "end";
  return { x: wx((end ? b.left : b.right) - R.left), y: wy(sy(T.y) - size / 2) };
}
// one step of a grip drag on an annotation: { patch, tip } (the patch for updateAnnotation; tip = text for the cursor tip)
//   g = the grip (Grips.annGrips) · M = cursor (world) · px / py = cursor (screen)
function annGripPatch(g, M, px, py){
  if (g.kind === "annOff"){
    const step = state.bar.snap && state.bar.gridStep > 0 ? state.bar.gridStep : 0;
    const f = g.owner ? Display.find(itemById(g.owner).spec, g.id) : projAnnFind(g.id);
    const off = Grips.roundStep(Display.offsetAt(f.ann.kind, g.A, g.B, g.F, M), step);
    return { patch: { offset: off }, tip: `${tx("annot.offset")} ${f3(off)}` };
  }
  if (g.kind === "annText" || g.kind === "annSlope"){
    const t = Grips.fracOnLine(g.p1, g.p2, M);
    return { patch: g.kind === "annText" ? { textAt: t } : { at: t }, tip: tx("grip.tip.annAt", { t: t.toFixed(3) }) };
  }
  // round 18b: angle arc radius (px from the vertex), radius text along the arc
  if (g.kind === "annArc"){
    const rp = Grips.angleRFromDrag(Math.hypot(px - sx(g.V.x), py - sy(g.V.y)));
    return { patch: { r: rp }, tip: tx("grip.tip.annArc", { n: rp }) };
  }
  if (g.kind === "annRad"){
    const t = Display.arcFracAt(g.arc, M);
    return { patch: { at: t }, tip: tx("grip.tip.annAt", { t: t.toFixed(3) }) };
  }
  const it = itemById(g.owner), r = it && drawRes[it.id];
  if (!r) return null;
  const a = Display.find(it.spec, g.id).ann, L = { x: snapV(M.x) - r.ox, y: snapV(M.y) - r.oy };
  if (g.kind === "annLevel"){
    const P = Display.pt(r, a.point);
    if (!P) return null;
    const o = Display.noteOffsetAt(P, r.flip, L), patch = { dx: +o.dx.toFixed(3), dy: +o.dy.toFixed(3) };
    return { patch, tip: `dx ${f3(patch.dx)} · dy ${f3(patch.dy)}` };
  }
  if (g.kind === "annSize"){
    const size = Grips.sizeFromDrag(py - sy(g.T.y));
    return { patch: { size }, tip: tx("grip.tip.annSize", { n: size }) };
  }
  if (g.kind === "annMove"){
    if (Display.isFloating(a)){ const at = Display.toStored(L, r.flip); return { patch: { at }, tip: `x ${f3(at.x)} · y ${f3(at.y)}` }; }
    const A = Display.pt(r, a.at.point);
    if (!A) return null;
    const o = Display.noteOffsetAt(A, r.flip, L), at = { ...a.at, dx: +o.dx.toFixed(3), dy: +o.dy.toFixed(3) };
    return { patch: { at }, tip: `dx ${f3(at.dx)} · dy ${f3(at.dy)}` };
  }
  if (g.kind === "annTip"){
    // a real point of the same item = attached (follows it), else a free tip that stays
    const h = annPickPoint(px, py);
    if (h && h.item === it.id) return { patch: { leader: h.id }, tip: tx("grip.tip.annTipPoint", { id: h.id }) };
    const tipAt = Display.toStored(L, r.flip);
    return { patch: { leader: tipAt }, tip: tx("grip.tip.annTipFree") };
  }
  return null;
}
// live preview of a grip drag (drawn by renderAnnots / renderProjAnnots through annLive)
function annGripPreview(g, patch){
  annDrag = patch ? (g.owner ? { item: g.owner, id: g.id, patch } : { proj: true, id: g.id, patch }) : null;
}
// the end of a grip drag on an annotation: one Undo step through updateAnnotation
function annGripCommit(g, patch){
  annDrag = null;
  if (!patch) return;
  const p = JSON.parse(JSON.stringify(patch));
  if (p.at && typeof p.at === "object") p.at = "point" in p.at ? { dx: p.at.dx, dy: p.at.dy } : { x: p.at.x, y: p.at.y };
  const label = tx("grip.undo.ann", { id: g.id });
  if (!g.owner) projEdit(doc => Logic.updateAnnotation(doc, g.id, p), label);
  else { const it = itemById(g.owner); if (it) specEdit(sp => Logic.updateAnnotation(sp, g.id, p), it, label); }
  renderProps(true);
}

// ---------------- round 18 M3: double-click a Text / Leader = edit its text in place ----------------
// the same box as when placing (Enter = OK, Shift+Enter = new line, Esc = cancel); a dimension / slope label opens Properties
//   (a dimension has no text override, design §2 answer 4)
function annEditText(it, id, px, py){
  const f = Display.find(it.spec, id);
  if (!f || f.kind !== "note" || annCantSave(it)) return false;
  const box = $("dyn");
  draw.typing = true;
  box.innerHTML = tx("annot.textBox", { v1: esc(`${f.ann.leader ? "Leader" : "Text"} ${id}`) });
  const inp = box.querySelector("textarea");
  inp.value = f.ann.text;
  inp.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey){
      e.preventDefault();
      const text = inp.value.replace(/\s+$/, "");
      if (!text.trim()) return;
      closeTyping();
      if (text !== f.ann.text) specEdit(sp => Logic.updateAnnotation(sp, id, { text }), it, tx("annot.textUndo", { id }));
      renderProps(true);
    } else if (e.key === "Escape"){ e.preventDefault(); closeTyping(); }
    e.stopPropagation();
  });
  const mr = main.getBoundingClientRect();
  box.style.left = Math.max(4, Math.min(mr.width - 330, px + 8)) + "px";
  box.style.top = Math.max(4, Math.min(mr.height - 130, py + 12)) + "px";
  box.hidden = false; tip.style.display = "none";
  inp.focus(); inp.select();
  return true;
}
// The first click selects the annotation and redraws it with grips, so the second click lands on a new element (often the
// move grip) and the browser's dblclick may not fire: two presses on the same Text / Leader within 450 ms also open the edit box
let annLastDown = null;
svg.addEventListener("pointerdown", e => {
  if (e.button !== 0 || ann.tool || draw.typing) return;
  const ds = e.target.dataset || {};
  let item = null, id = null;
  if (ds.kind === "dann"){ item = ds.id; id = ds.sid; }
  else if (ds.kind === "grip" && /^ann:[^:]+:[^:]+:move$/.test(ds.key || "")){ [, item, id] = ds.key.split(":"); }
  if (!item){ annLastDown = null; return; }
  const now = Date.now(), prev = annLastDown;
  annLastDown = { item, id, t: now };
  if (!prev || prev.item !== item || prev.id !== id || now - prev.t > 450) return;
  annLastDown = null;
  const it = itemById(item), f = it && it.spec && Display.find(it.spec, id);
  if (!f || f.kind !== "note" || (state.editing && it.id !== state.editing)) return;
  const R = svg.getBoundingClientRect(), px = e.clientX - R.left, py = e.clientY - R.top;
  setTimeout(() => { if (!draw.typing) annEditText(it, id, px, py); }, 0);
}, true);

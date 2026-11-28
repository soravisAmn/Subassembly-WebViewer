// Offset Edges (round 17): the drawing tool and the Edit Offset Set dialog. Spec changes go through the Logic API only
// (Logic.addOffsetSet / updateOffsetSet / detachOffsetSet / removeOffsetSet); the set record and its rebuild live in js/spec.js.
// docs/drawing-tools.md "Offset Edges", design: docs/prompts/prompt-17-design.md
"use strict";
// last used options of the tool (distance may be an expression / parameter name)
const oeOpt = () => (state.oedges ||= { d: "0.05", join: "miter", linkCode: "", pointCode: "" });
// stage: "select" (click edges) → "side" (click the side) · chains = oriented chains of the chosen links · prev = cached preview
const OE = { stage: "select", chains: null, prev: null, ghost: null };
const oeOpts = it => ({ codeParams: codeParamsOf(it), ctx: specCtx(it, itemOrigin(it)) });

// ---------------- the tool ----------------
// setTool("oedges"): links already selected become the chosen edges (select first, then press the button)
function oeStart(){
  const it = editItem();
  OE.stage = "select"; OE.chains = null; OE.prev = null;
  draw.chain = it ? pickedList().filter(o => o.item === it.id && o.type === "dlink").map(o => o.id) : [];
}
function oeBanner(){
  const o = oeOpt(), corners = o.join === "none" ? "None" : "Miter";
  if (OE.stage === "side"){
    const inside = OE.chains && OE.chains.every(c => c.inside);
    return tx("oe.p.side", { v1: inside ? tx("oe.insideOutside") : tx("oe.leftRight"), d: o.d, corners, codes: oeCodesText() });
  }
  return tx("oe.p.select", { n: draw.chain.length, d: o.d, corners });
}
const oeCodesText = () => { const o = oeOpt(); return o.linkCode || o.pointCode ? [o.linkCode && "link " + o.linkCode, o.pointCode && "point " + o.pointCode].filter(Boolean).join(", ") : tx("oe.noCodes"); };
// the shape whose filled outline holds the mouse (click inside a shape = all its edges)
function oeShapeAt(m){
  const it = editItem(), r = drawRes[it.id];
  for (const s of it.spec.shapes.slice().reverse()){
    const q = r.shapes[s.id], P = q && !q.err && q.poly;
    if (!P || P.length < 3) continue;
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if ((P[i].y > m.y) !== (P[j].y > m.y) && m.x < (P[j].x - P[i].x) * (m.y - P[i].y) / (P[j].y - P[i].y) + P[i].x) inside = !inside;
    if (inside) return s;
  }
  return null;
}
function oeMove(px, py){
  if (OE.stage === "side"){
    const g = oePreview();
    render();
    return showTip(px, py, g && !g.err ? tx("oe.tipSide", { v1: g.label, d: oeOpt().d }) : g ? g.err : tx("oe.tipMove"));
  }
  draw.hover = filletLinkAt(draw.mouse);
  const sh = draw.hover ? null : oeShapeAt(draw.mouse);
  render();
  showTip(px, py, draw.hover ? tx("oe.tipLink", { id: draw.hover, v2: draw.chain.includes(draw.hover) ? tx("oe.remove") : tx("oe.add") })
                  : sh ? tx("oe.tipShape", { id: sh.id }) : tx("oe.tipPick"));
}
function oeClick(){
  if (OE.stage === "side") return oeCreate();
  const it = editItem(), id = filletLinkAt(draw.mouse);
  if (id){
    draw.chain = draw.chain.includes(id) ? draw.chain.filter(x => x !== id) : draw.chain.concat(id);
  } else {
    const sh = oeShapeAt(draw.mouse);
    if (!sh) return flashBanner(tx("oe.clickEdge"));
    const add = sh.links.filter(l => !draw.chain.includes(l));
    draw.chain = add.length ? draw.chain.concat(add) : draw.chain.filter(l => !sh.links.includes(l));   // a second click on the shape drops its edges
  }
  OE.prev = null;
  showBanner(drawBanner()); render();
  return it;
}
// Enter: select → side · side → create (with the side under the mouse)
function oeEnter(){
  if (OE.stage === "side") return oeCreate();
  const it = editItem();
  if (!draw.chain.length) return flashBanner(tx("oe.noEdges"));
  const c = Spec.offsetChainsOriented(it.spec, draw.chain, oeOpts(it).ctx);
  if (c.error) return flashBanner(c.error);
  if (!c.chains.length) return flashBanner(tx("spec.oset.nothing", { v1: c.skipped.map(x => `${x.id} (${x.why})`).join(", ") }));
  if (c.skipped.length) flashBanner(c.skipped.map(x => tx("spec.oset.skipped", { link: x.id, why: x.why })).join(" · "));
  OE.chains = c.chains; OE.stage = "side"; OE.prev = null;
  showBanner(drawBanner()); render();
}
// Esc: side → back to select (the edges stay chosen) · select with edges → clear · else leave the tool
function oeEscape(){
  if (OE.stage === "side"){ OE.stage = "select"; OE.prev = null; showBanner(drawBanner()); render(); return true; }
  return false;
}
// side under the mouse: left / right of the nearest chosen edge's travel direction on screen, stored in the Side = Right frame (× F)
function oeSide(){
  const it = editItem(), r = drawRes[it.id], m = draw.mouse;
  if (!m || !OE.chains) return null;
  let best = null;
  for (const ch of OE.chains) for (const e of ch.edges){
    const q = r.links[e.link];
    if (!q || q.err) continue;
    const [A, B] = e.rev ? [q.path[1], q.path[0]] : [q.path[0], q.path[1]], p = Spec.projectSeg(A, B, m), d = Math.hypot(p.x - m.x, p.y - m.y);
    if (!best || d < best.d) best = { d, cross: (B.x - A.x) * (m.y - A.y) - (B.y - A.y) * (m.x - A.x), inside: ch.inside };
  }
  if (!best) return null;
  const side = (best.cross >= 0 ? 1 : -1) * r.flip;
  return { side, label: best.inside ? (side === 1 ? tx("oe.inside") : tx("oe.outside")) : side * r.flip === 1 ? tx("draw.left") : tx("draw.right") };
}
const oeArgs = side => { const o = oeOpt(); return { distance: o.d, side, join: o.join, linkCode: o.linkCode, pointCode: o.pointCode, aux: auxDrawing() }; };
// the set on a copy of the spec, evaluated like the drawing (ghost lines) — cached while side / options are the same
function oePreview(){
  const s = oeSide();
  if (!s) return null;
  const o = oeOpt(), key = [s.side, o.d, o.join, o.linkCode, o.pointCode, draw.aux, draw.chain.join(",")].join("|");
  if (OE.prev && OE.prev.key === key) return OE.prev;
  const it = editItem(), copy = JSON.parse(JSON.stringify(it.spec));
  const res = Logic.addOffsetSet(copy, draw.chain, oeArgs(s.side), oeOpts(it));
  if (!res.ok) return (OE.prev = { key, err: res.error });
  const ev = Spec.evaluate(copy, specCtx(it, itemOrigin(it)));
  return (OE.prev = { key, side: s.side, label: s.label, paths: res.links.map(id => ev.links[id]).filter(q => q && !q.err).map(q => q.path) });
}
function oeCreate(){
  const g = oePreview();
  if (!g || g.err) return flashBanner(g ? g.err : tx("oe.tipMove"));
  const it = editItem(), ids = draw.chain.slice(), args = oeArgs(g.side);
  let made = null;
  specEdit(spec => { const r = Logic.addOffsetSet(spec, ids, args, oeOpts(it)); if (r.ok){ made = r; state.sel = { type: "dlink", item: it.id, id: r.links[0] }; } return r; },
           null, tx("oe.undo", { v1: ids.join(", "), d: args.distance }));
  if (made){
    flashBanner(made.warnings.length ? made.warnings.join(" · ") : tx("oe.made", { id: made.result, n: made.links.length }));
    if (made.warnings.length && typeof logMsg === "function") for (const w of made.warnings) logMsg("w", w);
  }
  draw.chain = []; OE.stage = "select"; OE.chains = null; OE.prev = null;
  showBanner(drawBanner()); render();
}
// option keys while the tool runs: M = corners Miter / None · K = link / point codes
function oeKey(k){
  const o = oeOpt();
  if (k === "m"){ o.join = o.join === "none" ? "miter" : "none"; persist(); OE.prev = null; showBanner(drawBanner()); render(); return; }
  if (k === "k") oeCodesDialog();
}
function oeCodesDialog(){
  const o = oeOpt();
  openDialog(tx("oe.codesTitle"), b => {
    div("hint", tx("oe.codesHint"), b);
    const row = (label, v) => { const r = div("row", `<label>${esc(label)}</label>`, b), i = document.createElement("input"); i.type = "text"; i.value = v; r.appendChild(i); return i; };
    const lc = row(tx("oe.linkCode"), o.linkCode), pc = row(tx("oe.pointCode"), o.pointCode);
    div("btns", null, b).append(btn("OK", () => {
      o.linkCode = lc.value.trim(); o.pointCode = pc.value.trim(); persist(); OE.prev = null; closeDialog(); showBanner(drawBanner()); render();
    }), btn(tx("oe.cancel"), () => closeDialog()));
    lc.focus();
  });
}
// overlay while the tool runs: chosen edges, the hovered edge, the ghost of the lines
function oeOverlay(r, poly){
  for (const id of new Set([...draw.chain, OE.stage === "select" ? draw.hover : null].filter(Boolean))){
    const q = r.links[id];
    if (q && !q.err) el("path", { d: poly(q.path), class: "fillet-pick" + (draw.chain.includes(id) ? " on" : "") }, svg);
  }
  if (OE.stage === "side"){
    const g = oePreview();
    if (g && !g.err) for (const p of g.paths) el("path", { d: poly(p), class: "rubber" }, svg);
  }
}

// ---------------- the edit dialog ----------------
// set-wide fields + one row per edge (distance, start ±, end ±, length) · Apply = one undo step · Detach / Delete set · ghost while typing
function openOffsetSet(it, id){
  const g = (it.spec.offsetSets || []).find(x => x.id === id);
  if (!g) return flashBanner(tx("spec.oset.noSet", { id }));
  const on = canEdit(it), edges = g.chains.flatMap(c => c.edges);
  openDialog(tx("oe.dlg.title", { id }), b => {
    $("modal").firstElementChild.classList.add("wide");
    div("hint", tx("oe.dlg.hint"), b);
    const inp = (parent, v, ph, w) => { const i = document.createElement("input"); i.type = "text"; i.className = "expr"; i.value = v || ""; i.placeholder = ph || ""; i.disabled = !on; if (w) i.style.width = w; parent.appendChild(i); return i; };
    const row = label => div("row", `<label>${esc(label)}</label>`, b);
    const dist = inp(row(tx("oe.dlg.distance")), g.distance);
    const join = document.createElement("select"); join.disabled = !on;
    join.innerHTML = `<option value="miter">Miter</option><option value="none">None</option>`; join.value = g.join; row(tx("oe.dlg.corners")).appendChild(join);
    const side = document.createElement("select"); side.disabled = !on;
    side.innerHTML = `<option value="1">${esc(tx("oe.dlg.sideLeft"))}</option><option value="-1">${esc(tx("oe.dlg.sideRight"))}</option>`; side.value = String(g.side); row(tx("oe.dlg.side")).appendChild(side);
    const lc = inp(row(tx("oe.linkCode")), g.linkCode, tx("oe.none")), pc = inp(row(tx("oe.pointCode")), g.pointCode, tx("oe.none"));
    const ax = document.createElement("input"); ax.type = "checkbox"; ax.checked = !!g.aux; ax.disabled = !on; row("Auxiliary").appendChild(ax);
    div("hint", tx("oe.dlg.dashHint"), b);
    const tb = document.createElement("table"); tb.className = "oe-table"; b.appendChild(tb);
    tb.innerHTML = `<tr><th>${esc(tx("oe.dlg.edge"))}</th><th>${esc(tx("oe.dlg.distance"))}</th><th>${esc(tx("oe.dlg.start"))}</th><th>${esc(tx("oe.dlg.end"))}</th><th>${esc(tx("oe.dlg.length"))}</th></tr>`;
    // round 17b: corners joined / free per corner — the dialog keeps its own list until Apply (one undo step)
    const corners = Spec.osetCorners(g), free = new Set(g.free || []);
    const cornerAt = (link, end) => corners.find(k => end ? k.startsWith(link + ">") : k.endsWith(">" + link)) || null;
    // auto = a Miter corner that fell back to None (parallel / sharp): free, but not by the user
    const auto = k => k && !free.has(k) && !g.made[k] && g.join === "miter";
    const chips = [];
    const cell = (td, v, key) => {
      const i = inp(td, v, "0", "6em");
      if (!key) return i;
      const c = document.createElement("button"); c.type = "button"; c.className = "oe-chip"; c.disabled = !on;
      c.addEventListener("click", () => { if (free.has(key)) free.delete(key); else free.add(key); paint(); preview(); });
      td.insertBefore(c, i);
      chips.push({ key, c, i });
      return i;
    };
    // chip text / input state from the dialog's own Corners select and free list
    const paint = () => {
      const none = join.value === "none";
      for (const x of chips){
        const isFree = none || free.has(x.key) || auto(x.key);
        x.c.hidden = none;
        x.c.textContent = isFree ? tx(auto(x.key) && !none ? "oe.dlg.chipAuto" : "oe.dlg.chipFree") : tx("oe.dlg.chipJoined");
        x.c.title = tx(isFree ? "oe.dlg.chipFreeTip" : "oe.dlg.chipJoinedTip", { corner: x.key.replace(">", " / ") });
        x.c.classList.toggle("on", !isFree);
        x.i.disabled = !on || !isFree;
        x.i.placeholder = isFree ? "0" : tx("oe.dlg.joined");
      }
    };
    const rows = edges.map(e => {
      const tr = document.createElement("tr"); tb.appendChild(tr);
      const td = () => { const c = document.createElement("td"); tr.appendChild(c); return c; };
      td().textContent = e.link;
      const d = inp(td(), e.distance, tx("oe.dlg.useSet"), "7em"), s = cell(td(), e.extStart, cornerAt(e.link, false)), en = cell(td(), e.extEnd, cornerAt(e.link, true));
      const len = td(); len.className = "num";
      return { link: e.link, d, s, en, len };
    });
    if (corners.length) div("hint", tx("oe.dlg.cornerHint"), b);
    const err = div("expr-err", "", b);
    const patch = () => ({ distance: dist.value.trim(), join: join.value, side: +side.value, linkCode: lc.value.trim(), pointCode: pc.value.trim(), aux: ax.checked,
                           free: corners.filter(k => free.has(k)),
                           edges: rows.map(r => ({ link: r.link, distance: r.d.value.trim(), extStart: r.s.value.trim(), extEnd: r.en.value.trim() })) });
    // preview on a copy: lengths + ghost lines
    const preview = () => {
      const copy = JSON.parse(JSON.stringify(it.spec)), res = Logic.updateOffsetSet(copy, id, patch(), oeOpts(it));
      err.textContent = res.ok ? (res.warnings || []).join(" · ") : res.error;
      if (!res.ok){ OE.ghost = null; render(); return false; }
      const ev = Spec.evaluate(copy, specCtx(it, itemOrigin(it))), cg = copy.offsetSets.find(x => x.id === id);
      for (const r of rows){
        const q = ev.links[cg.made[r.link + ".l"]];
        r.len.textContent = q && !q.err ? f3(Math.hypot(q.path[1].x - q.path[0].x, q.path[1].y - q.path[0].y)) : "—";
      }
      OE.ghost = { item: it.id, paths: Object.keys(cg.made).filter(k => k.endsWith(".l")).map(k => ev.links[cg.made[k]]).filter(q => q && !q.err).map(q => q.path) };
      render();
      return true;
    };
    for (const i of b.querySelectorAll("input, select")) i.addEventListener(i.tagName === "SELECT" || i.type === "checkbox" ? "change" : "input", preview);
    join.addEventListener("change", paint);
    paint();
    const done = () => { OE.ghost = null; closeDialog(); render(); };
    const bs = div("btns", null, b);
    if (on){
      bs.append(
        btn(tx("oe.dlg.apply"), () => {
          if (!preview()) return;
          const r = specEdit(sp => Logic.updateOffsetSet(sp, id, patch(), oeOpts(it)), it, tx("oe.dlg.undoEdit", { id }));
          if (r && r.ok && r.warnings && r.warnings.length) flashBanner(r.warnings.join(" · "));
          done(); renderProps(true);
        }),
        btn("Detach", () => { specEdit(sp => Logic.detachOffsetSet(sp, id), it, tx("oe.dlg.undoDetach", { id })); done(); renderProps(true); }, false, tx("oe.dlg.detachTip")),
        btn(tx("oe.dlg.delete"), () => {
          if (!confirm(tx("oe.dlg.deleteAsk", { id }))) return;
          specEdit(sp => Logic.removeOffsetSet(sp, id), it, tx("oe.dlg.undoDelete", { id })); setSel({ type: "item", item: it.id }); done();
        }, false, tx("oe.dlg.deleteTip")));
    }
    bs.append(btn(on ? tx("oe.cancel") : "OK", done));
    dlg.onCancel = () => { OE.ghost = null; render(); };
    preview();
  });
}
// Properties of a derived point / link: "Part of Offset Set O1" + the button to the dialog (a point's fields are read-only)
function propsOffsetSet(box, it, s){
  const os = Spec.offsetSetOf(it.spec, s.id);
  if (!os) return false;
  const g = os.set, gr = group(box, tx("oe.props.title", { id: g.id }));
  const src = g.chains.map(c => c.edges.map(e => e.link).join("-") + (c.closed ? " ↺" : "")).join(" + ");
  kv(gr, [[tx("oe.props.sources"), src], [tx("oe.dlg.distance"), g.distance], [tx("oe.dlg.corners"), g.join === "none" ? "None" : "Miter"], [tx("oe.props.role"), oeRole(os.key)],
          ...oeEnds(g, os.key)]);
  div("btns", null, gr).append(btn(tx("oe.edit"), () => openOffsetSet(it, g.id), false, tx("oe.editTip")));
  if (s.type === "dpt") div("hint", tx("oe.props.readOnly"), gr);
  return true;
}
// round 17b: the ends of a set line (read-only): joined / free (user) / free (auto fallback) / free (None) / open (chain end)
function oeEnds(g, key){
  if (!key.endsWith(".l")) return [];
  const L = key.slice(0, -2), C = Spec.osetCorners(g);
  const st = k => {
    if (!k) return tx("oe.props.open");
    const s = Spec.offsetCornerState(g, k);
    return s === "joined" && !g.made[k] ? tx("oe.dlg.chipAuto") : tx(s === "joined" ? "oe.props.joined" : s === "free" ? "oe.dlg.chipFree" : "oe.props.none");
  };
  return [[tx("oe.dlg.start"), st(C.find(k => k.endsWith(">" + L)))], [tx("oe.dlg.end"), st(C.find(k => k.startsWith(L + ">")))]];
}
const oeRole = k => k.endsWith(".l") ? tx("oe.role.line", { v1: k.slice(0, -2) }) : k.includes(">") ? tx("oe.role.corner", { v1: k.replace(">", " / ") })
  : k.endsWith(".s") || k.endsWith(".e") ? tx("oe.role.ext", { v1: k.slice(0, -2) }) : tx("oe.role.end", { v1: k.slice(0, -2) });
// selection is a derived object: its set's source edges lightly highlighted · the dialog's ghost lines
function renderOffsetSetOverlay(){
  const it = editItem(); if (!it || !it.spec || !drawRes[it.id]) return;
  const r = drawRes[it.id], X = v => sx(r.ox + v.x), Y = v => sy(r.oy + v.y);
  const poly = P => P.map((p, j) => (j ? "L" : "M") + X(p) + " " + Y(p)).join(" ");
  if (OE.ghost && OE.ghost.item === it.id) for (const p of OE.ghost.paths) el("path", { d: poly(p), class: "rubber" }, svg);
  const s = state.sel;
  if (!s || s.item !== it.id || (s.type !== "dlink" && s.type !== "dpt")) return;
  const os = Spec.offsetSetOf(it.spec, s.id);
  if (!os) return;
  for (const e of os.set.chains.flatMap(c => c.edges)){
    const q = r.links[e.link];
    if (q && !q.err) el("path", { d: poly(q.path), class: "fillet-pick oe-src" }, svg);
  }
}

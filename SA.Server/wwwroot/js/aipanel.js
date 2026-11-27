// AI tab, drawing overlay and accept / reject for proposals (round 6). Web text is Thai.
"use strict";
const AI_COLOR = { added: "#2f9e44", changed: "#e8890c", removed: "#d6336c" };
let aiLastCall = null;

function aiFocus(){ if (Dock) Dock.show("ai"); }          // AI palette (js/dock.js)
function aiItemOf(p){ return p.item || itemById(p.itemId); }

// The user edited the subassembly, or it is gone: the proposal is cancelled (the AI must read again)
function aiCheckEdits(){
  for (const p of Proposals.pending()){
    if (p.item) continue;
    const it = itemById(p.itemId);
    if (!it){ Proposals.finish(p, "cancelled", "subassembly removed"); continue; }
    if (it.spec && JSON.stringify(it.spec) !== p.base){
      Proposals.finish(p, "cancelled", "user edited the subassembly");
      flashBanner(t("ai.cancelled", { id: p.id, v2: itemLabel(it) }));
    }
  }
}

function aiAccept(p){
  if (p.status !== "pending") return;
  let it;
  Proposals.finish(p, "accepted");
  if (p.item){
    it = addItem({ spec: p.spec, fileName: p.item.fileName }, asmById(p.asmId) || curAsm());
  } else {
    it = itemById(p.itemId);
    if (!it) return;
    if (it.spec) specEdit(s => {
      for (const k of Object.keys(s)) if (!(k in p.spec)) delete s[k];
      Object.assign(s, JSON.parse(JSON.stringify(p.spec)));
    }, it, t("ai.acceptUndo", { id: p.id }));
    else { it.spec = p.spec; persist(); }
  }
  aiAddScenarios(p, it);
  flashBanner(t("ai.accepted", { id: p.id }));
  renderAll();
}
// accepted AI scenarios -> scenarios of the project (round 8 format; ground given relative to the item origin)
function aiAddScenarios(p, it){
  if (!p.scenarios.length) return;
  const o = itemOrigin(it);
  for (const c of p.scenarios){
    const s = { name: Scen.freeName(projScenarios(), c.name) };
    if (c.ground) s.ground = c.ground.map(q => [q.x + o.x, q.y + o.y]);
    if (c.values && Object.keys(c.values).length) s.params = { [it.id]: { ...c.values } };
    s.mode = c.layout ? "layout" : c.ground ? "normal" : "notarget";
    projScenarios().push(s);
  }
  persist(); renderScenarios();
}
function aiReject(p){
  if (p.status !== "pending") return;
  Proposals.finish(p, "rejected");
  flashBanner(t("ai.rejected", { id: p.id }));
  renderAll();
}

// Draws a proposal in place of the real drawn part: changes in colour, removed objects dashed
function renderProposal(it, p, baseR, grp){
  let sp, r;
  const o = itemOrigin(it);
  try{ sp = Proposals.viewSpec(p); r = Spec.evaluate(sp, specCtx(it, o)); }catch{ return; }
  const base = JSON.parse(p.base), kind = Proposals.kinds(base, sp);
  const X = q => sx(o.x + q.x), Y = q => sy(o.y + q.y);
  const color = id => kind.added.has(id) ? AI_COLOR.added : kind.changed.has(id) ? AI_COLOR.changed : null;
  const label = (x, y, text, fill) => { const t = el("text", { x, y, class: "d-lbl" }, grp); t.textContent = text; if (fill) t.setAttribute("fill", fill); };
  for (const s of sp.shapes){
    const q = r.shapes[s.id], c = color(s.id);
    if (q && q.poly) el("polygon", { points: q.poly.map(a => X(a) + "," + Y(a)).join(" "), class: "shape", ...(c ? { style: `fill:${c};fill-opacity:.18` } : {}) }, grp);
  }
  const line = (path, stroke, dash, w) => el("path", { d: path.map((a, j) => (j ? "L" : "M") + X(a) + " " + Y(a)).join(" "), fill: "none", stroke, "stroke-width": w, ...(dash ? { "stroke-dasharray": dash } : {}) }, grp);
  for (const l of sp.links){
    const q = r.links[l.id]; if (!q || q.err || !q.path) continue;
    const c = color(l.id), aux = Spec.isAux(l);
    line(q.path, c || (aux ? "#8b9098" : resolveStyle("link", l.codes, ovrOf(sp, l.id)).color), aux ? "5 4" : "", c ? 3 : 2);
    if (c){ const m = q.path[q.path.length >> 1], n = q.path[(q.path.length >> 1) - 1] || m; label((X(m) + X(n)) / 2 + 4, (Y(m) + Y(n)) / 2 - 4, l.id, c); }
  }
  for (const pt of sp.points){
    const q = r.pts[pt.id]; if (!q || q.err) continue;
    const c = color(pt.id);
    el("rect", { x: X(q) - 4, y: Y(q) - 4, width: 8, height: 8, fill: c || "#9fb6e0", stroke: "#123" }, grp);
    if (c) label(X(q) + 7, Y(q) + 14, pt.id, c);
  }
  // Removed objects, at their current place in the real result
  if (baseR) for (const l of base.links){
    if (!kind.removed.has(l.id)) continue;
    const q = baseR.links[l.id];
    if (q && !q.err && q.path) line(q.path, AI_COLOR.removed, "6 4", 2);
  }
  if (baseR) for (const pt of base.points){
    if (!kind.removed.has(pt.id)) continue;
    const q = baseR.pts[pt.id];
    if (q && !q.err) el("rect", { x: X(q) - 4, y: Y(q) - 4, width: 8, height: 8, fill: "none", stroke: AI_COLOR.removed }, grp);
  }
}

// ---------- AI tab ----------
function renderAi(){
  if (typeof Chat !== "undefined" && Chat) Chat.chips();   // round 11: chip status in the Chat palette
  const pend = Proposals.pending();
  $("n-ai").textContent = pend.length ? String(pend.length) : "";
  const st = $("ai-status");
  st.textContent = aiLastCall ? t("ai.connected", { v1: pend.length ? t("ai.pending", { n: pend.length }) : "" }) : "";
  st.classList.toggle("wait", pend.length > 0);
  if (typeof updateRibbon === "function") updateRibbon();
  const box = $("ai-pane");
  if (!palShown("ai")) return;                // hidden palette: drawn when it is shown (js/dock.js)
  box.innerHTML = "";
  if (!pend.length){
    const done = Proposals.all().slice(-1)[0];
    div("empty", done ? t("ai.noneWaiting", { id: done.id, v2: ({ accepted: t("ai.st.accepted"), rejected: t("ai.st.rejected"), cancelled: t("ai.st.cancelled") })[done.status] || done.status }) : t("ai.none"), box);
    return;
  }
  for (const p of pend){
    const it = aiItemOf(p), card = div("ai-card", "", box);
    card.dataset.pid = p.id;                   // round 11: the chat's proposal chip scrolls to this card
    const head = div("ai-head", "", card);
    head.textContent = t("ai.head", { id: p.id, v2: itemLabel(it), v3: p.isNew ? t("ai.new") : "", v4: Proposals.opCount(p) });
    if (p.summary){ const s = div("ai-sum", "", card); s.textContent = p.summary; }
    const bar = div("btns", null, card);
    const yes = btn(t("ai.acceptAll"), () => aiAccept(p), false, t("ai.acceptAllTip")); yes.classList.add("primary");
    bar.append(yes, btn(t("ai.reject"), () => aiReject(p), false, t("ai.rejectTip")));
    const n = Proposals.opCount(p);
    if (n > 1){
      const row = div("ai-step", "", card), lab = document.createElement("span"), r = document.createElement("input");
      r.type = "range"; r.min = 0; r.max = n; r.value = p.step == null ? n : p.step;
      lab.textContent = t("ai.step", { value: r.value, n });
      r.oninput = () => { p.step = +r.value === n ? null : +r.value; lab.textContent = t("ai.step", { value: r.value, n }); render(); };
      row.append(lab, r);
    }
    const legend = div("ai-legend", t("ai.legend", { added: AI_COLOR.added, changed: AI_COLOR.changed, removed: AI_COLOR.removed }), card);
    legend.title = t("ai.colours");
    if (p.warnings.length){ const w = div("ai-warn", "", card); w.textContent = "⚠ " + [...new Set(p.warnings)].join("\n⚠ "); }
    if (p.scenarios.length){ const s = div("ai-sum", "", card); s.textContent = t("ai.scenarios", { v1: p.scenarios.map(c => c.name).join(", ") }); }
    const pre = document.createElement("pre"); pre.className = "lg-text"; pre.textContent = Logic.diffText(JSON.parse(p.base), p.spec); card.appendChild(pre);
  }
}

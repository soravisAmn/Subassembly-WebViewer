// แผงรอบ workspace: ต้นไม้ (ซ้าย), Properties (ขวา), แถบผลลัพธ์, แถบล่าง, เมนู/คลิกขวา, หน้าต่าง Import / Open project, Scenarios
"use strict";

// ---------------- การเลือก ----------------
// state.sel.type: ws | surface | spt (จุด surface, i) | asm (asm) | item (item) | pt / link / shape (item, i) | params (item)
//                 | dpt / dlink / dshape (item, id) | multi (ดู selList ใน core.js)
function setSel(sel){
  state.sel = sel;
  hoverPt = -1; treeScroll = true;
  // แถบแก้โค้ดตามไฟล์ของ subassembly ที่เลือก
  const it = selItem();
  if (it){
    // ตัวที่ยังไม่มีไฟล์แต่มีส่วนที่วาด: แถบโค้ดแสดงโค้ดที่สร้าง (อ่านอย่างเดียว)
    const f = it.file ? it.file : (opened && opened.name === it.sourceName ? OPENED : it.spec ? GENERATED + it.id : null);
    if (f !== state.file){ state.file = f; if (ed.open) loadDoc(); }
  }
  persist(); renderAll();
  syncCodeHighlight();       // แถบโค้ดเปิดอยู่: เน้นบรรทัดของ object ที่เลือก
}
function renderAll(){
  aiCheckEdits();
  mapSelected();
  render(); renderTree(); renderProps(); renderStylePal(); renderDock(); renderAi(); renderProblem(); applyMarkers(); renderEditBar(); renderDrawer(); renderProjName(); renderScenarios();
  refreshGenerated();
  if (typeof updateRibbon === "function") updateRibbon();   // ribbon.js (loads later)
}
const isSel = selHas;
// ตั้งชุดที่เลือก: 0 ชิ้น = ตัวที่แก้อยู่ / Workspace · 1 ชิ้น = เลือกแบบเดิม · หลายชิ้น = multi
function setSelList(list){
  if (!list.length) return setSel(state.editing ? { type:"item", item: state.editing } : { type:"ws" });
  if (list.length === 1) return setSel(list[0]);
  setSel({ type:"multi", ...(state.editing ? { item: state.editing } : {}), list });
}
// ชิ้นที่รวมกับการเลือกครั้งต่อไปได้ (Edit mode = ส่วนที่วาด, นอก Edit = subassembly) — ที่เลือกอยู่แบบอื่นถูกแทนที่
const pickable = s => state.editing ? /^d(pt|link|shape)$/.test(s.type) && s.item === state.editing : s.type === "item";
const pickedList = () => selList().filter(pickable);
// คลิก / คลุมเลือกบนรูป: เพิ่มเข้าชุด (แบบ AutoCAD) · Shift = เอาออก
function pickAdd(list, remove){ setSelList(Select.merge(pickedList(), list, remove)); }
function selectAll(){
  if (state.editing){
    const it = editItem(); if (!it || !it.spec) return;
    setSelList([...it.spec.points.map(p => ({ type:"dpt", item: it.id, id: p.id })), ...it.spec.links.map(l => ({ type:"dlink", item: it.id, id: l.id })),
                ...it.spec.shapes.map(s => ({ type:"dshape", item: it.id, id: s.id }))]);
  } else setSelList(allItems().map(it => ({ type:"item", item: it.id })));
}
// Delete: Edit mode = ส่วนที่วาดที่เลือก · นอก Edit = subassembly ที่เลือก · จุด surface ที่เลือก = ลบจุดนั้น
function deleteSelection(){
  if (gripDeleteUnderlay()) return;                          // round 17b: an image underlay picked on the canvas (js/gripsui.js)
  const s = state.sel;
  if (s.type === "spt") return deleteSurfacePoint(s.i);
  const an = selList().filter(o => o.type === "dann" || o.type === "pann");      // both kinds together = one Undo step (deleteAnnots)
  if (an.length) return deleteAnnots(an);                 // notes / dimensions / slope labels, also the project's (js/annot.js)
  if (state.editing){
    const it = editItem(), list = selList().filter(o => DRAWN_KIND[o.type]);
    if (it && list.length) deleteDrawnSet(it, list);
    return;
  }
  const ids = selList().filter(o => o.type === "item").map(o => o.item);
  if (ids.length) removeItems(ids);
}

// ---------------- 2 · ต้นไม้ ----------------
// โหนดกาง/หุบเก็บใน state.open[key] (ค่าเริ่มต้นดู isOpen)
const OPEN_DEFAULT = { ws: true };
const isOpen = key => key in state.open ? state.open[key] : (OPEN_DEFAULT[key] ?? /^a:/.test(key));

function renderTree(){
  const box = $("tree");
  const h = [];
  // ชื่อ / meta ยาวถูกตัด … (CSS) → tooltip ข้อความเต็ม (name / meta เป็น HTML ที่ escape แล้ว: ตัดแท็กออกก็ใช้ใน attribute ได้)
  const tip = html => String(html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/"/g, "&quot;").trim();
  const node = (o) => {
    const car = o.key ? `<span class="car" data-tog="${o.key}">${isOpen(o.key) ? "▾" : "▸"}</span>` : `<span class="car"></span>`;
    h.push(`<div class="tn${o.cls ? " " + o.cls : ""}${o.sel ? " sel" : ""}" style="padding-left:${6 + o.depth * 14}px" data-sel='${JSON.stringify(o.s)}'${o.ctx ? ` data-ctx='${JSON.stringify(o.ctx)}'` : ""}${o.title ? ` title="${esc(o.title)}"` : ""}${o.attrs || ""}>${car}${o.icon || ""}<span class="nm"${o.title ? "" : ` title="${tip(o.name)}"`}>${o.name}</span>${o.meta ? `<span class="meta${o.metaCls ? " " + o.metaCls : ""}" title="${tip(o.meta)}">${o.meta}</span>` : ""}${o.metaHtml ? `<span class="meta">${o.metaHtml}</span>` : ""}${o.btns || ""}</div>`);
    if (o.after) h.push(o.after);
  };
  const editing = state.editing;

  node({ key:"ws", depth:0, s:{type:"ws"}, sel: isSel("ws"), ctx:{kind:"ws"}, icon:'<span class="ic">◫</span>',
         name: esc(WS().name ? WS().name.replace(/\.assembly\.json$/i, "") : "Workspace"), meta: `${asms().length} assembly` });
  if (isOpen("ws")){
    node({ depth:1, s:{type:"surface"}, sel: isSel("surface") || state.sel.type === "spt", ctx:{kind:"surface"}, icon:'<span class="ic gnd">≈</span>',
           name:"Surface: EG", meta: state.surfaceOn ? tx("ui.points", { n: state.surface.length }) : tx("ui.notAssignedToA"), metaCls: state.surfaceOn ? "" : "warn" });
    for (const a of asms()){
      const ak = "a:" + a.id;
      node({ key: ak, depth:1, s:{type:"asm", asm:a.id}, sel: isSel("asm", a.id), ctx:{kind:"asm", id:a.id}, icon:'<span class="ic base">⊞</span>',
             name: esc(a.name), meta: tx("ui.elevation", { v1: f3(elevOf(a.baseline.y)) }) });
      if (!isOpen(ak)) continue;
      if (!a.items.length) h.push(tx("ui.emptyRightClickImport", { v1: 6 + 2 * 14 + 18 }));
      // ตัวแม่ก่อนตัวลูก (ลำดับเดียวกับที่ server รัน) ย่อหน้าตามความลึกของการเกาะ
      const kids = id => a.items.filter(it => it.attach.type === "point" && it.attach.parent === id);
      const known = new Set(a.items.map(i => i.id)), drawn = new Set(), order = [];
      const walk = (it, d) => { if (drawn.has(it.id)) return; drawn.add(it.id); order.push([it, d]); kids(it.id).forEach(k => walk(k, d + 1)); };
      a.items.filter(i => i.attach.type === "baseline").forEach(i => walk(i, 0));
      a.items.filter(i => i.attach.type !== "point" || !known.has(i.attach.parent)).forEach(i => walk(i, 0));
      a.items.forEach(i => walk(i, 0));
      for (const [it, d] of order) treeItem(node, h, a, it, 2 + Math.min(d, 3), editing);
    }
  }
  box.innerHTML = h.join("");
  const cur = box.querySelector(".tn.sel");
  if (cur && treeScroll){ cur.scrollIntoView({ block:"nearest" }); treeScroll = false; }
}
let treeScroll = false;

function treeItem(node, h, a, it, depth, editing){
  const ik = "i:" + it.id, rr = asmRes[it.id], res = rr && rr.result, st = itemStatus(it.id), at = it.attach;
  const side = sideOf(it);
  let att = "", attCls = "";
  if (rr && rr.attachState === "lost" && hasCode(it)){ att = "⚠ " + (rr.attachNote || tx("ui.attachPointNotFound")); attCls = "lost"; }
  else if (at.type === "baseline") att = tx("ui.attachedToBaseline", { name: a.name });
  else if (at.type === "point"){
    const p = itemById(at.parent);
    att = tx("ui.attachedToOf", { v1: at.code ? at.code : tx("ui.pointNoCode", { index: at.index }), v2: itemLabel(p) });
  } else { att = tx("ui.notAttachedDragIt"); attCls = "free"; }
  const name = `${esc(itemLabel(it))}${it.name && fileOf(it) !== it.name ? `<small>${esc(fileOf(it))}</small>` : ""}${state.editing === it.id ? tx("ui.editing") : ""}${drawingDirty(it) ? tx("ui.text") : ""}`;
  node({ key: ik, depth, cls: "sub" + (editing && editing !== it.id ? " locked" : ""), s:{type:"item", item:it.id}, sel: isSel("item", it.id),
         ctx:{kind:"item", id:it.id}, icon:`<span class="ic"><span class="sdot ${st === "ok" ? "" : st}" style="display:inline-block"></span></span>`,
         name, meta: side !== null ? (side ? "Left" : "Right") : "", title: att,
         after: `<div class="att ${attCls}" style="padding-left:${6 + depth * 14 + 36}px">${esc(att)}</div>` });
  const sp = it.spec, dr = drawRes[it.id];
  if (!isOpen(ik) || (!res && !sp)) return;
  const d2 = depth + 1;
  // ตัวที่แก้อยู่: ลาก object ได้ (ไปวางที่กิ่งในต้นไม้ Conditions) · หัว Points / Links / Shapes = วางแล้วเกิดเสมอ (รอบ 5)
  const mine = state.editing === it.id, dragA = mine ? ' draggable="true" data-drag="1"' : "", dropA = mine ? ` data-drop="" data-it="${esc(it.id)}"` : "";
  const grp = (key, label, n, kids) => {
    node({ key, depth: d2, s:{type:"item", item:it.id}, name: `${label} <small>(${n})</small>`, attrs: dropA, title: mine ? tx("ui.dropObjectsHereAlways") : undefined });
    if (isOpen(key)) kids();
  };
  // ส่วนที่วาด (P1, L1, S1 …) ก่อน ตามด้วยของที่โค้ดสร้าง (#0, L0 …)
  const errMeta = o => o && o.err && !o.off ? "⚠" : "";
  // ป้ายกิ่ง (สีเดียวกับในรูป) · จาง = ไม่เกิดตอนนี้
  const brTag = o => o.branch ? tx("ui.text2", { v1: dr && ((dr.pts[o.id] || dr.links[o.id] || dr.shapes[o.id]) || {}).off ? " off" : "", v2: branchColor(sp, o.branch), v3: esc(branchPath(sp, o.branch)), v4: esc(Spec.branchLabel(sp, o.branch)) }) : "";
  // code ซ้ำ (เช่น จาก Copy / Paste) — Civil 3D ยอมให้ซ้ำได้ แต่บอกไว้ในต้นไม้
  const dupOf = list => { const n = {}; for (const o of list) for (const c of new Set(o.codes)) n[c] = (n[c] || 0) + 1; return o => o.codes.some(c => n[c] > 1); };
  const dname = (o, dup) => esc(o.codes.length ? `${o.id} ${o.codes.join(", ")}` : o.id) + (dup && dup(o) ? tx("ui.duplicateCode") : "");
  const dp = sp ? sp.points : [], dl = sp ? sp.links : [], ds = sp ? sp.shapes : [];
  const code = res && !(rr && rr.generated) ? res : null;     // โค้ดที่สร้างจาก spec = ซ้ำกับที่วาด ไม่ต้องแสดง
  const cp = code ? code.points : [], cl = code ? code.links : [], cs = code ? code.shapes : [];
  const dupP = dupOf(dp), dupL = dupOf(dl), dupS = dupOf(ds);
  grp(ik + ":pts", "Points", dp.length + cp.length, () => {
    dp.forEach(p => node({ depth: d2 + 1, cls:"leaf drawn" + (Spec.isAux(p) ? " aux" : ""), s:{type:"dpt", item:it.id, id:p.id}, sel: isSel("dpt", it.id, p.id), attrs: dragA,
                           name: brTag(p) + dname(p, dupP), meta: errMeta(dr && dr.pts[p.id]) || (Spec.isAux(p) ? "aux · " : "") + osTag(sp, p.id) + (Spec.rotationOf(sp, p.id) ? tx("ui.rotated", { v1: Spec.rotationOf(sp, p.id).id }) : "") + Spec.POINT_TYPES[p.def.type], metaCls: dr && dr.pts[p.id] && dr.pts[p.id].err && !dr.pts[p.id].off ? "warn" : "" }));
    cp.forEach((p, i) => node({ depth: d2 + 1, cls:"leaf", s:{type:"pt", item:it.id, i}, sel: isSel("pt", it.id, i), name: `#${i} ${esc(p.codes.join(", ") || "—")}`, meta: tx("codelink.code") }));
  });
  grp(ik + ":links", "Links", dl.length + cl.length, () => {
    dl.forEach(l => node({ depth: d2 + 1, cls:"leaf drawn" + (Spec.isAux(l) ? " aux" : ""), s:{type:"dlink", item:it.id, id:l.id}, sel: isSel("dlink", it.id, l.id), attrs: dragA,
                           name: brTag(l) + dname(l, dupL), meta: errMeta(dr && dr.links[l.id]) || (Spec.isAux(l) ? "aux · " : "") + osTag(sp, l.id) + Spec.linkEnds(l).join("→") + (l.type === "followSurface" ? tx("ui.followsTheSurface") : l.type === "followClipped" ? tx("ui.followsTheSurfaceNot") : Spec.isArc(l) ? " " + Spec.LINK_TYPES[l.type] : "") }));
    cl.forEach((l, i) => node({ depth: d2 + 1, cls:"leaf", s:{type:"link", item:it.id, i}, sel: isSel("link", it.id, i), name: `L${i} ${esc(l.codes.join(", ") || "—")}`, meta: "#" + l.pts.join("→#") }));
  });
  grp(ik + ":shapes", "Shapes", ds.length + cs.length, () => {
    ds.forEach(s => node({ depth: d2 + 1, cls:"leaf drawn", s:{type:"dshape", item:it.id, id:s.id}, sel: isSel("dshape", it.id, s.id), attrs: dragA,
                           name: brTag(s) + dname(s, dupS), meta: errMeta(dr && dr.shapes[s.id]) || s.links.join(",") }));
    cs.forEach((s, i) => node({ depth: d2 + 1, cls:"leaf", s:{type:"shape", item:it.id, i}, sel: isSel("shape", it.id, i), name: `S${i} ${esc(s.codes.join(", ") || "—")}`, meta: tx("codelink.code") }));
  });
  // ต้นไม้ Conditions (รอบ 5 M2 — condtree.js): object ของกิ่งแสดงใต้กิ่งด้วย (แถวเดียวกับข้างบน คลิกที่ไหนก็เลือกตัวเดียวกัน)
  if (sp) treeConditions(node, h, it, ik, d2, (kind, o, dep) => {
    if (!o) return;
    const sel = isSel(kind, it.id, o.id), q = dr && (kind === "dpt" ? dr.pts : kind === "dlink" ? dr.links : dr.shapes)[o.id];
    const meta = errMeta(q) || (Spec.isAux(o) ? "aux · " : "") + (kind === "dpt" ? Spec.POINT_TYPES[o.def.type] : kind === "dlink" ? Spec.linkEnds(o).join("→") : o.links.join(","));
    node({ depth: dep, cls: "leaf drawn" + (kind !== "dshape" && Spec.isAux(o) ? " aux" : ""), s: { type: kind, item: it.id, id: o.id }, sel, attrs: dragA,
           name: dname(o, kind === "dpt" ? dupP : kind === "dlink" ? dupL : dupS), meta, metaCls: q && q.err && !q.off ? "warn" : "" });
  });
  if (sp) treeVariables(node, h, it, ik, d2);                       // Variables (รอบ 5 M3 — condtree.js)
  if (sp) treeArrays(node, h, it, ik, d2);                          // Arrays / Loop (รอบ 5b M3 — condtree.js)
  const np = (res ? res.params.length : 0) + (sp ? sp.params.length : 0);
  node({ depth: d2, s:{type:"params", item:it.id}, sel: isSel("params", it.id), name: `Parameters <small>(${np})</small>` });
}

$("tree").addEventListener("click", e => {
  const tog = e.target.closest("[data-tog]");
  if (tog){ const k = tog.dataset.tog; state.open[k] = !isOpen(k); persist(); renderTree(); return; }
  if (e.target.closest(".tn-edit")) return;                          // ช่องแก้นิพจน์ในบรรทัด
  if (condTreeClick(e)) return;                                      // ต้นไม้ Conditions + ปุ่มในแถว (condtree.js)
  const n = e.target.closest(".tn"); if (!n) return;
  const s = JSON.parse(n.dataset.sel);
  if (state.editing && s.item && s.item !== state.editing) return;     // Edit mode: ตัวอื่นแก้ไม่ได้
  // Ctrl+คลิก = เพิ่ม / เอาออกจากชุดที่เลือก (คลิกธรรมดาในต้นไม้ = เลือกชิ้นเดียว)
  if ((e.ctrlKey || e.metaKey) && pickable(s)) return pickAdd([s], selList().some(o => Select.key(o) === Select.key(s)));
  setSel(s);
});
$("tree").addEventListener("dblclick", e => {
  if (e.target.closest(".tn-edit") || condTreeDblClick(e)) return;  // ดับเบิลคลิก decision = แก้นิพจน์ในบรรทัด
  const n = e.target.closest(".tn"); if (!n) return;
  const t = n.querySelector("[data-tog]"); if (!t) return;
  const k = t.dataset.tog; state.open[k] = !isOpen(k); persist(); renderTree();
});
$("tree").addEventListener("contextmenu", e => {
  const n = e.target.closest(".tn"); if (!n || !n.dataset.ctx) return;
  e.preventDefault();
  const c = JSON.parse(n.dataset.ctx);
  if (state.editing && c.kind === "item" && c.id !== state.editing) return;
  if (c.kind !== "lg") setSel(JSON.parse(n.dataset.sel));
  openCtx(e, c.kind, c.id, c);
});

// ---------------- คลิกขวา ----------------
// entries that repeat a ribbon command take its label / shortcut from the registry (js/commands.js)
const CL = id => Commands.get(id).label, CK = id => Commands.get(id).shortcut || "";
// round 17: "O1 · " before the meta of a point / link made by an Offset Set
const osTag = (sp, id) => { const os = Spec.offsetSetOf(sp, id); return os ? os.set.id + " · " : ""; };
function ctxItems(kind, id, extra){
  if (kind === "lg") return condCtxItems(id, extra);                // ต้นไม้ Conditions (condtree.js)
  if (kind === "drawn"){
    const it = itemById(id), k = { dpt: "point", dlink: "link", dshape: "shape" }[extra.type];
    return [
      { h: `${itemLabel(it)} · ${extra.id}` },
      { label: CL("mod.move"), cmd: () => startCmd("move"), disabled: state.editing !== id, note: CK("mod.move") },
      { label: CL("mod.copy"), cmd: () => startCmd("copy"), disabled: state.editing !== id, note: CK("mod.copy") },
      { label: CL("mod.rotate"), cmd: () => startCmd("rotate"), disabled: state.editing !== id, note: CK("mod.rotate") },
      ...(k !== "shape" && Spec.offsetSetOf(it.spec || { points: [], links: [] }, extra.id) ? [{ label: tx("oe.edit"), cmd: () => openOffsetSet(it, Spec.offsetSetOf(it.spec, extra.id).set.id) }] : []),
      ...(k !== "shape" ? [auxMenuItem(it, extra, state.editing !== id)] : []),
      { label:tx("ui.delete", { id: extra.id }), cmd: () => deleteDrawn(it, k, extra.id), disabled: state.editing !== id, note: state.editing !== id ? tx("ui.enterEditFirst") : CK("sel.delete") }
    ];
  }
  if (kind === "item"){
    const it = itemById(id), editingThis = state.editing === id;
    return [
      { h: itemLabel(it) },
      editingThis ? { label:tx("cmd.finish.exit"), cmd: () => exitEdit() } : { label:tx("ui.editDrawInThis"), cmd: () => enterEdit(id), disabled: !!state.editing },
      { label: hasCode(it) ? tx("ui.editCode") : tx("ui.viewGeneratedCode"), cmd: () => { setSel({ type:"item", item:id }); if (!ed.open) openEditor(); },
        disabled: !hasCode(it) && !it.spec && !(opened && opened.name === it.sourceName) },
      { label:"Rename…", cmd: () => renameItem(id) },
      { label:tx("ui.saveAsCs"), cmd: () => saveDrawing(it), disabled: !canSaveDrawing(it),
        note: canSaveDrawing(it) ? (drawingDirty(it) ? tx("ui.notSavedYet") : "") : it.spec ? "Milestone 4" : tx("ui.nothingDrawn") },
      { label: CL("mod.move"), cmd: () => { if (!selHas("item", id)) setSel({ type:"item", item:id }); startCmd("move"); }, disabled: !!state.editing, note: CK("mod.move") },
      { label: CL("mod.copy"), cmd: () => { if (!selHas("item", id)) setSel({ type:"item", item:id }); startCmd("copy"); }, disabled: !!state.editing, note: CK("mod.copy") },
      { label: CL("item.mirror"), cmd: () => mirrorItem(id), disabled: !!state.editing },
      ...(typeof Browser !== "undefined" && Browser ? [{ sep: true }, ...Browser.itemMenu(it)] : []),   // round 15: Save to / Update from library
      { sep: true },
      { label:tx("ui.removeFromTheAssembly"), cmd: () => removeItem(id), disabled: !!state.editing && !editingThis }
    ];
  }
  if (kind === "asm"){
    const a = asmById(id);
    return [
      { h: a.name },
      { label:tx("ui.addNewSubassemblyThen"), cmd: () => addDrawn(a.id), disabled: !!state.editing },
      { label:tx("ui.importCsIntoThis"), cmd: () => openImport(a.id) },
      { label:"Rename…", cmd: () => { const n = prompt(tx("ui.assemblyName"), a.name); if (n){ a.name = n.trim() || a.name; persist(); renderAll(); } } },
      { sep: true },
      { label:tx("ui.deleteAssembly"), cmd: () => { if (!a.items.length || confirm(tx("ui.removeAndItsSubassemblies", { name: a.name, n: a.items.length }))) removeAsm(a.id); },
        disabled: !!state.editing }
    ];
  }
  if (kind === "surface") return [
    { h:"Surface: EG" },
    { label: addMode ? tx("ui.leaveAddPointMode") : CL("surf.add"), cmd: () => setAddMode(!addMode), note: CK("surf.add") },
    { label:tx("ui.resetTheSurfaceLine"), cmd: resetSurface }
  ];
  return [
    { h:"Workspace" },
    { label:tx("ui.newAssembly"), cmd: addAsm, disabled: !!state.editing },
    { label:"Import .cs…", cmd: () => openImport() },
    { label: CL("view.fit"), cmd: fit, note: CK("view.fit") }
  ];
}
function openCtx(e, kind, id, extra){ openCtxList(e, ctxItems(kind, id, extra)); }
// a right-click menu from a ready list ({ h } / { sep } / { label, note, cmd, disabled }); round 15: the Browser palette uses it too
function openCtxList(e, list){
  const box = $("ctx");
  box.innerHTML = "";
  for (const m of list){
    if (m.sep){ box.appendChild(document.createElement("hr")); continue; }
    if (m.h){ const d = document.createElement("div"); d.className = "ctx-h"; d.textContent = m.h; box.appendChild(d); continue; }
    const b = document.createElement("button");
    b.innerHTML = esc(m.label) + (m.note ? `<small>${esc(m.note)}</small>` : "");
    b.disabled = !!m.disabled;
    b.onclick = () => { closeMenus(); m.cmd && m.cmd(); };
    box.appendChild(b);
  }
  box.hidden = false;
  const r = box.getBoundingClientRect();
  box.style.left = Math.min(e.clientX, innerWidth - r.width - 6) + "px";
  box.style.top = Math.min(e.clientY, innerHeight - r.height - 6) + "px";
}
function closeMenus(){ $("ctx").hidden = true; $("dd-file").hidden = true; if (!$("osmenu").hidden) closeOsMenu(); }
// คลิกข้างนอกเมนู = ปิด (ปุ่ม OSNAP / ▾ จัดการเมนู OSNAP เอง)
document.addEventListener("pointerdown", e => { if (!e.target.closest(".ctx,.dropdown,#m-file,.osmenu,#b-osmenu,#b-osnap")) closeMenus(); });

function renameItem(id){
  const it = itemById(id);
  const n = prompt(tx("ui.nameShownInThe"), it.name || fileOf(it));
  if (n === null) return;
  it.name = n.trim() && n.trim() !== fileOf(it) ? n.trim() : undefined;
  persist(); renderAll();
}

// ---------------- Edit mode ----------------
// เข้า Edit = วาดเพิ่มใน subassembly นั้นได้ (แท็บ Draw / Modify / Logic ใช้ได้) ตัวอื่นจางและแก้ไม่ได้
// ไฟล์ที่เขียนเอง: ส่วนที่วาดเก็บแยกใน it.spec (Milestone 4 จะเขียนลงไฟล์ในช่วงที่มีป้ายกำกับ)
function enterEdit(id){
  const it = itemById(id); if (!it) return;
  // ไฟล์ที่สร้างจากเว็บ แต่ item ยังไม่มี spec (เช่น project ที่เก็บแค่ชื่อไฟล์): อ่าน sa-spec ในไฟล์ก่อน
  //   ไม่งั้นได้ spec ว่างแบบไฟล์ที่เขียนเอง แล้ว Save จะเขียนทับส่วนที่วาดในไฟล์ · ไฟล์ที่เขียนเอง (ไม่มี sa-spec) = แบบเดิม
  if (!it.spec && it.file) return loadSpecFromFile(it).catch(() => {}).then(() => { if (itemById(id)) enterEditNow(id); });
  enterEditNow(id);
}
function enterEditNow(id){
  const it = itemById(id); if (!it) return;
  if (cmd.name) endCmd();
  // spec ว่างที่สร้างตอนเข้า Edit ไม่นับเป็นการกระทำ
  if (!it.spec){ it.spec = Spec.specForImported((asmRes[id] && asmRes[id].className || "").split(".").pop() || "Imported", codeParamsOf(it)); History.rebase(); }
  state.editing = id; setAddMode(false);
  state.open["i:" + id] = true; state.open["i:" + id + ":pts"] = true;
  setSel({ type:"item", item:id });
}
function exitEdit(){
  if (cmd.name) endCmd();
  const id = state.editing; state.editing = null;
  setTool(null);
  // ไฟล์ import ที่เข้า Edit แล้วไม่ได้วาดอะไร: ไม่ต้องเก็บ spec ว่างไว้
  const it = itemById(id);
  if (it && it.spec && hasCode(it) && !it.spec.points.length && !it.spec.params.length){ delete it.spec; History.rebase(); }
  setSel(id ? { type:"item", item:id } : { type:"ws" });
}
function renderEditBar(){
  const it = itemById(state.editing);
  if (state.editing && !it) state.editing = null;
  $("edit-bar").hidden = !it;
  if (it) $("edit-name").textContent = itemLabel(it) + (hasCode(it) ? "" : tx("ui.noCsFileYet")) + (drawingDirty(it) ? " ●" : "")
                                       + (drawBranch() ? tx("ui.drawingIntoBranchB", { v1: branchPath(it.spec, draw.branch) }) : "");
}

// Save (.cs): ยังไม่มีไฟล์ = สร้างทั้งไฟล์; มีช่วง SA-DRAWING = แทนที่เฉพาะช่วงนั้น
//   ชื่อซ้ำกับไฟล์อื่น / ช่วงในไฟล์ถูกแก้ด้วยมือ -> ถามก่อนเสมอ
async function saveDrawing(it, opts = {}){
  if (!canSaveDrawing(it)) return;
  flushSave();                                   // แถบโค้ดมีส่วนที่ยังไม่บันทึกของไฟล์นี้ -> บันทึกก่อน
  let file = it.file || it.fileName;
  if (!file){
    file = prompt(tx("ui.csFileName"), toClassName(it.spec.className) + ".cs");
    if (!file) return;
  }
  if (!/\.cs$/i.test(file)) file += ".cs";
  const body = { spec: it.spec, file, overwrite: !!opts.overwrite, force: !!opts.force, rename: !!opts.rename };   // rename: Build dialog (round 7)
  const r = await fetch("/api/drawing/save", { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(body) })
    .then(r => r.json()).catch(() => ({ ok: false, message: NO_SERVER }));
  if (!r.ok){
    if (r.exists){
      if (confirm(tx("ui.theFileExistsAlready", { file })))
        return saveDrawing(it, { ...opts, overwrite: true });
      const n = prompt(tx("ui.newFileName"), file.replace(/\.cs$/i, "") + "-2.cs");
      if (n){ it.fileName = n; return saveDrawing(it, opts); }
      return;
    }
    if (r.edited){
      if (confirm(tx("ui.okOverwriteThatBlock", { message: r.message })))
        return saveDrawing(it, { ...opts, force: true });
      return;
    }
    alert(r.message || tx("proj.saveFailed"));
    return;
  }
  // บันทึกแล้ว: ตัวนี้กลายเป็นไฟล์ในโฟลเดอร์ (โค้ดในไฟล์ = ส่วนที่วาด) วาดต่อแล้ว Save ซ้ำได้
  if (!it.file){ it.file = r.file; delete it.fileName; state.file = it.file; }
  it.generatedFile = true; it.specEdited = false;
  it.savedSpec = JSON.stringify(it.spec);
  persist(); await poll();
  if (ed.open && ed.kind === "generated") loadDoc();
  else if (ed.open && ed.name === r.file){ ed.key = null; loadDoc(); }
  setStatus("ok", (r.created ? tx("ui.created", { file: r.file }) : tx("ui.saved", { file: r.file })));
  run();
}

// Import ไฟล์ที่เคยสร้าง/วาดจากเว็บ: อ่านส่วนที่วาดกลับจาก sa-spec ให้วาดต่อได้
async function loadSpecFromFile(it){
  if (!it || !it.file) return;
  const r = await fetch("/api/drawing/spec?file=" + encodeURIComponent(it.file)).then(r => r.json()).catch(() => null);
  if (!r || !r.ok || !r.spec) return;
  const dropped = [];
  it.spec = Spec.normalize(r.spec, dropped); it.generatedFile = true; it.specEdited = !!r.edited;
  limitDroppedNotice(it, dropped);
  it.savedSpec = JSON.stringify(r.spec);
  projCascade();             // cross-item dimensions bound to a point the file no longer has (own warning, js/annot.js)
  History.rebase();          // ส่วนของการ Import (ก้อน Undo "เพิ่ม …" เดียวกัน)
  persist(); run();
}

// ADD: subassembly ใหม่ (มีแต่ส่วนที่วาด ยังไม่มีไฟล์ .cs) แล้วเข้า Edit ทันที
function addDrawn(asmId){
  const name = prompt(tx("ui.nameOfTheNew"), "new-subassembly");
  if (!name) return;
  const cls = toClassName(name.replace(/\.cs$/i, ""));
  const it = addItem({ spec: Spec.newSpec(cls), fileName: name.replace(/\.cs$/i, "") + ".cs" }, asmById(asmId) || curAsm());
  enterEdit(it.id);
  setTool("link");
}
// ชื่อไฟล์ -> ชื่อ class (แบบเดียวกับ SubassemblyTemplate.ClassName เช่น "rock-pitching 2" -> "RockPitching2")
function toClassName(name){
  let out = "", up = true;
  for (const c of name){
    if (/[A-Za-z0-9]/.test(c)){ out += up ? c.toUpperCase() : c; up = false; }
    else up = true;
  }
  return !out || /^\d/.test(out) ? "Subassembly" + out : out;
}

// ---------------- 4 · Properties ----------------
let propsSig = "";
function renderProps(force){
  const box = $("props");
  // กำลังพิมพ์ใน Properties อยู่: ไม่สร้างใหม่ (ช่องจะหลุด focus) — วาดใหม่ตอนออกจากช่อง
  if (!force && box.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName) && propsSig === JSON.stringify(state.sel)) return;
  propsSig = JSON.stringify(state.sel);
  const s = state.sel;
  box.innerHTML = "";
  // ทางเข้าตาราง Parameter ที่หาง่าย (ตอนแก้ส่วนที่วาด)
  if (state.editing && s.type !== "params" && editItem() && editItem().spec)
    div("btns props-top", null, box).append(btn("Parameter", () => { const e = editItem(); state.open["i:" + e.id] = true; setSel({ type:"params", item: e.id }); }, false,
                                                  tx("ui.parameterTableOfThe")));
  const it = selItem(), rr = it ? asmRes[it.id] : null, res = rr && rr.result;
  let of = "";
  if (s.type === "ws"){ of = "Workspace"; propsWorkspace(box); }
  else if (s.type === "surface" || s.type === "spt"){ of = s.type === "spt" ? `Surface #${s.i}` : "Surface: EG"; propsSurface(box); }
  else if (s.type === "asm"){ const a = asmById(s.asm); if (a){ of = a.name; propsAsm(box, a); } }
  else if (s.type === "multi"){ of = `${s.list.length} objects`; propsMulti(box, s.list); }
  else if (s.type === "pann" && projAnnFind(s.id)){ of = "Project · " + s.id; propsProjAnnot(box, s); }   // cross-item dimension (js/annot.js)
  else if (it){
    of = itemLabel(it);
    if (s.type === "pt" && res && res.points[s.i]){ of += ` · #${s.i}`; propsPoint(box, it, rr, s.i); propsCode(box, it, s); }
    else if (s.type === "link" && res && res.links[s.i]){ of += ` · L${s.i}`; propsLink(box, it, rr, s.i); propsCode(box, it, s); }
    else if (s.type === "shape" && res && res.shapes[s.i]){ of += ` · S${s.i}`; propsShape(box, it, rr, s.i); propsCode(box, it, s); }
    else if (s.type === "dann" && it.spec && Display.find(it.spec, s.id)){ of += " · " + s.id; propsAnnot(box, it, s); }
    else if (/^d(pt|link|shape)$/.test(s.type) && specObj(it, s)){ of += " · " + s.id; propsDrawn(box, it, s); }
    else propsItem(box, it, rr, s.type === "params");
  } else { of = "Workspace"; state.sel = { type:"ws" }; propsWorkspace(box); }
  $("props-of").textContent = of;
}
// Undo: เข้าช่อง = ตั้งชื่อการกระทำจากชื่อช่อง · ออกจากช่อง = นับเป็น 1 ก้อน (ระหว่างพิมพ์ persist ไม่นับ)
$("props").addEventListener("focusin", e => {
  const lb = e.target.closest(".row") && e.target.closest(".row").querySelector("label");
  const field = lb && lb.firstChild ? lb.firstChild.textContent.trim() : "";
  History.act(tx("ui.edit", { v1: field || tx("ui.valuesInProperties"), v2: $("props-of").textContent }));
});
$("props").addEventListener("focusout", () => {
  History.track();
  setTimeout(() => { if (!$("props").contains(document.activeElement)) renderProps(true); }, 0);
});

const div = (cls, html, parent) => { const d = document.createElement("div"); if (cls) d.className = cls; if (html != null) d.innerHTML = html; if (parent) parent.appendChild(d); return d; };
function kv(parent, rows){
  const g = div("kv", null, parent);
  for (const [k, v, raw] of rows) g.insertAdjacentHTML("beforeend", `<span>${esc(k)}</span><span class="v">${raw ? v : esc(v)}</span>`);
  return g;
}
function group(parent, title, btn){
  const g = div("pg", null, parent);
  const h = div("pg-h", esc(title), g);
  if (btn){ const b = document.createElement("button"); b.textContent = btn.label; b.title = btn.title || ""; b.onclick = btn.cmd; h.appendChild(b); }
  return g;
}
function numRow(parent, label, small, value, step, onInput, onChange){
  const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, parent);
  const inp = document.createElement("input"); inp.type = "number"; inp.step = step; inp.value = value;
  if (onInput) inp.addEventListener("input", () => { const v = parseFloat(inp.value); if (!isNaN(v)) onInput(v); });
  if (onChange) inp.addEventListener("change", () => { const v = parseFloat(inp.value); if (!isNaN(v)) onChange(v); });
  row.appendChild(inp);
  return inp;
}
function checkRow(parent, label, checked, on){
  const l = document.createElement("label"); l.className = "check";
  l.innerHTML = `<input type="checkbox"${checked ? " checked" : ""}> ${esc(label)}`;
  l.querySelector("input").onchange = e => on(e.target.checked);
  parent.appendChild(l);
}

function propsWorkspace(box){
  const g = group(box, "Corridor");
  const row = div("row", `<label>Mode</label>`, g);
  const sel = document.createElement("select");
  sel.innerHTML = '<option value="corridor">Corridor</option><option value="layout">Layout</option>';
  sel.value = state.layout ? "layout" : "corridor";
  sel.onchange = () => { state.layout = sel.value === "layout"; changed(); };
  row.appendChild(sel);
  numRow(g, "Datum", tx("ui.realElevationAtY"), state.originElevation, 0.5, null,
         v => { state.originElevation = v; changed(); renderTree(); });
  div("hint", tx("ui.changingDatumChangesThe"), g);
  const g2 = group(box, "Workspace");
  kv(g2, [["Assembly", String(asms().length)], ["Subassembly", String(allItems().length)], ["Project", WS().name || tx("ui.notSavedYet2")]]);
  div("btns", null, g2).append(btn(tx("ui.newAssembly"), addAsm, !!state.editing), btn("Import .cs…", () => openImport()));
}
function btn(label, cmd, disabled, title){
  const b = document.createElement("button"); b.textContent = label; b.onclick = cmd; b.disabled = !!disabled; if (title) b.title = title; return b;
}
function resetSurface(){ state.surface = DEFAULT_SURFACE.map(p => ({...p})); state.sel = { type:"surface" }; changed(); renderTree(); }
function propsSurface(box){
  const g = group(box, tx("ui.surfaceLine"));
  const b = div("btns", null, g);
  const add = btn(addMode ? "✓ Add point" : "+ Add point", () => setAddMode(!addMode), false, "A");
  if (addMode) add.classList.add("on");
  b.append(add, btn(tx("ui.deletePoint"), () => deleteSurfacePoint(state.sel.i), state.sel.type !== "spt", "Delete"), btn(tx("ui.reset"), resetSurface));
  checkRow(g, tx("ui.assignTheWebSurface"), state.surfaceOn, v => { state.surfaceOn = v; changed(); renderTree(); });
  checkRow(g, tx("ui.extendTheLineEnds"), state.extendEnds, v => { state.extendEnds = v; changed(); });
  div("hint", tx("ui.dragAPointUp"), g);
  if (state.sel.type === "spt" && state.surface[state.sel.i]){
    const i = state.sel.i, p = state.surface[i], s = state.surface;
    const g2 = group(box, tx("ui.point", { i }));
    numRow(g2, "Offset", tx("ui.fromBaseline", { v1: curAsm().name }), f3(offOf(p.x)), 0.05, null, v => {
      const x = v + curAsm().baseline.x;
      const lo = i > 0 ? s[i-1].x + 0.01 : -Infinity, hi = i < s.length - 1 ? s[i+1].x - 0.01 : Infinity;
      p.x = Math.min(hi, Math.max(lo, x)); changed();
    });
    numRow(g2, "Elevation", tx("ui.realElevation"), f3(elevOf(p.y)), 0.05, v => { p.y = v - state.originElevation; changed(); });
  }
}
function propsAsm(box, a){
  const g = group(box, "Assembly");
  const row = div("row", tx("ui.name"), g);
  const n = document.createElement("input"); n.type = "text"; n.value = a.name;
  n.onchange = () => { a.name = n.value.trim() || a.name; persist(); renderAll(); };
  row.appendChild(n);
  numRow(g, tx("ui.baselineElevation"), tx("ui.realElevationProfile"), f3(elevOf(a.baseline.y)), 0.5, null, v => { a.baseline.y = v - state.originElevation; changed(); renderTree(); });
  div("hint", tx("ui.changingTheBaselineElevation"), g);
  kv(g, [["Subassembly", String(a.items.length)]]);
  div("btns", null, g).append(btn(tx("ui.importCsIntoThis"), () => openImport(a.id)),
                              btn("ADD", () => addDrawn(a.id), !!state.editing, tx("ui.createANewEmpty")));
}
function propsItem(box, it, rr, paramsOnly){
  const res = rr && rr.result, sp = it.spec, code = hasCode(it);
  if (!code) rr = null;
  if (!paramsOnly){
    const g = group(box, "Subassembly");
    const gen = !!(asmRes[it.id] && asmRes[it.id].generated);
    const rows = [[tx("ui.file"), code ? fileOf(it) + (it.file ? "" : tx("ui.openedFromThisPc")) : tx("ui.notSaved", { v1: it.fileName || "-" })]];
    if (rr && rr.className) rows.push(["Class", rr.className]);
    if (res && !gen){ rows.push(["Points / Links", tx("ui.fromTheCode", { n: res.points.length, v2: res.links.length })]); rows.push(["Shapes", String(res.shapes.length)]); }
    if (gen) rows.push([tx("codelink.code"), (drawingDirty(it) ? tx("ui.drawingNotSaved") : "") + (csharpMismatch(it) ? tx("ui.theCResultDoes") : tx("ui.theCResultMatches"))]);
    if (sp) rows.push([tx("ui.drawMore"), tx("ui.pointsLinksShapes", { n: sp.points.length, v2: sp.links.length, v3: sp.shapes.length })]);
    if (rr) rows.push([tx("ui.compileRun"), `${(rr.compileMs || 0).toFixed(0)} + ${(res ? res.runMs : 0).toFixed(0)} ms`]);
    kv(g, rows);
    if (sp && !code){
      const row = div("row", tx("ui.classNameUsedWhen"), g);
      const inp = document.createElement("input"); inp.type = "text"; inp.value = sp.className;
      inp.onchange = () => { const v = inp.value.trim(); if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) specEdit(s => { s.className = v; }, it); else { alert(tx("ui.theClassNameMust")); inp.value = sp.className; } };
      row.appendChild(inp);
    }
    if (rr && rr.classes && rr.classes.length > 1){
      const row = div("row", tx("ui.classInTheFile"), g);
      const sel = document.createElement("select");
      sel.innerHTML = rr.classes.map(c => `<option>${esc(c)}</option>`).join("");
      sel.value = rr.className; sel.onchange = () => { it.className = sel.value; persist(); run(); };
      row.appendChild(sel);
    }
    const at = it.attach, a = asmOfItem(it.id);
    let att = at.type === "baseline" ? tx("ws.baseline", { name: a.name }) : at.type === "point" ? tx("ui.of", { v1: at.code || tx("ui.point2", { index: at.index }), v2: itemLabel(itemById(at.parent)) }) : tx("ui.floatingNotAttached");
    if (rr && rr.attachState === "lost") att = "⚠ " + rr.attachNote;
    const org = itemOrigin(it);
    kv(g, [[tx("ui.attachPoint"), att], ["Origin", `offset ${f3(offOf(org.x, a))} · elev ${f3(elevOf(org.y))}`]]);
    const b = div("btns", null, g);
    b.append(state.editing === it.id ? btn(tx("cmd.finish.exit"), exitEdit) : btn("Edit", () => enterEdit(it.id), !!state.editing),
             btn(hasCode(it) ? tx("ui.editCode") : tx("ui.viewGeneratedCode"), () => { if (!ed.open) openEditor(); }, !hasCode(it) && !it.spec && !(opened && opened.name === it.sourceName)),
             btn("⇋ Mirror", () => mirrorItem(it.id), !!state.editing), btn(tx("ui.remove"), () => removeItem(it.id), !!state.editing && state.editing !== it.id));
    if (it.spec){
      const sv = btn(drawingDirty(it) ? "Save (.cs) ●" : "Save (.cs)", () => saveDrawing(it), !canSaveDrawing(it));
      sv.title = canSaveDrawing(it) ? tx("ui.writeTheDrawingInto") : tx("ui.thisHandWrittenFile");
      if (drawingDirty(it) && canSaveDrawing(it)) sv.classList.add("primary");
      b.append(sv);
    }
    if (res && res.targets.length){
      const gt = group(box, "Targets");
      for (const t of res.targets){
        const tag = !t.supported ? tx("ui.notSupportedYet")
          : t.assigned ? tx("ui.assigned") : tx("ui.notAssigned");
        div("tgt", `<span><b>${esc(t.displayName || t.name)}</b> <span class="mono" style="color:var(--muted);font-size:11px">${esc(t.type)}</span></span>${tag}`, gt);
      }
    }
  }
  const gp = group(box, tx("ui.parameterValues"), { label:tx("ui.defaultValues"), title:tx("ui.backToAllDefault"), cmd: () => { it.params = {}; persist(); renderProps(true); run(); } });
  renderParams(gp, it, rr);
  if (sp) propsParamTable(box, it);
}
function renderParams(box, it, rr){
  // parameter จากโค้ด (GetInputParameters) + parameter ของส่วนที่วาด (ไม่ซ้ำชื่อ)
  let defs = rr && rr.result ? rr.result.params.slice() : (hasCode(it) ? null : []);
  if (!defs){ div("empty", rr && !rr.ok ? tx("ui.compileLoadFailedSee") : tx("codelink.compiling"), box); return; }
  if (it.spec) for (const p of it.spec.params) if (!defs.some(d => d.name === p.name)) defs.push({ name: p.name, kind: p.kind, default: +p.default || 0, displayName: p.displayName, drawn: true });
  if (!defs.length){ div("empty", tx("ui.noInputParameters"), box); return; }
  const v = it.params ||= {};
  for (const d of defs){
    const row = div("row", null, box);
    const id = "prm-" + d.name;
    const label = d.displayName && d.displayName !== d.name ? `${esc(d.displayName)}<small>${esc(d.name)} · ${d.kind}</small>` : `${esc(d.name)}<small>${d.kind}</small>`;
    row.innerHTML = `<label for="${esc(id)}" title="${esc(d.description || "")}">${label}</label>`;
    let input;
    const cur = d.name in v ? v[d.name] : d.default;
    const set = val => { v[d.name] = val; input.classList.toggle("changed", val !== d.default); persist(); if (hasCode(it)) run(); else renderAll(); };
    if (d.kind === "long" && /^side$/i.test(d.name)){
      input = document.createElement("select");
      input.innerHTML = '<option value="0">0 · Right</option><option value="1">1 · Left</option>';
      input.value = String(cur);
      input.onchange = () => set(+input.value);
    } else if (d.kind === "bool"){
      input = document.createElement("input"); input.type = "checkbox"; input.checked = !!cur;
      input.style.justifySelf = "start";
      input.onchange = () => set(input.checked);
    } else if (d.kind === "string"){
      input = document.createElement("input"); input.type = "text"; input.value = cur ?? "";
      input.oninput = () => set(input.value);
    } else {
      input = document.createElement("input"); input.type = "number";
      input.step = d.kind === "long" ? "1" : "0.1"; input.value = cur;
      input.oninput = () => { const n = parseFloat(input.value); if (!isNaN(n)) set(n); };
    }
    input.id = id;
    if (d.name in v && v[d.name] !== d.default) input.classList.add("changed");
    row.appendChild(input);
  }
}
function propsPoint(box, it, rr, i){
  const p = rr.result.points[i], a = asmOfItem(it.id);
  const g = group(box, `Point #${i}`);
  kv(g, [["Codes", p.codes.join(", ") || "—"],
         ["Offset", tx("ui.fromOrigin", { v1: f3(p.x - rr.originX) })], ["Elevation", tx("ui.fromOrigin", { v1: f3(p.y - rr.originY) })],
         [tx("ui.baselineOffset"), f3(offOf(p.x, a))], [tx("ui.realElevation"), f3(elevOf(p.y))]]);
  div("hint", tx("ui.valuesFromOriginThe"), g);
}
function propsLink(box, it, rr, i){
  const res = rr.result, l = res.links[i], P = res.points;
  const g = group(box, `Link L${i}`);
  const rows = [["Codes", l.codes.join(", ") || "—"], [tx("ui.points2"), l.pts.map(k => "#" + k).join(" → ")]];
  let len = 0;
  for (let k = 0; k < l.pts.length - 1; k++){ const a = P[l.pts[k]], b = P[l.pts[k + 1]]; len += Math.hypot(b.x - a.x, b.y - a.y); }
  rows.push([tx("ui.length"), f3(len) + " m"]);
  if (l.pts.length === 2){
    const a = P[l.pts[0]], b = P[l.pts[1]];
    rows.push(["dx / dy", `${f3(b.x - a.x)} / ${f3(b.y - a.y)}`], ["Slope", slopeText(b.x - a.x, b.y - a.y)]);
  }
  kv(g, rows);
}
function propsShape(box, it, rr, i){
  const res = rr.result, s = res.shapes[i], P = res.points;
  const g = group(box, `Shape S${i}`);
  let area = null;
  if (s.polygon){ area = 0; s.polygon.forEach((k, j) => { const a = P[k], b = P[s.polygon[(j + 1) % s.polygon.length]]; area += a.x * b.y - b.x * a.y; }); area = Math.abs(area) / 2; }
  kv(g, [["Codes", s.codes.join(", ") || "—"], ["Links", s.links.map(k => "L" + k).join(", ")], [tx("ui.area"), area == null ? tx("ui.theLinksDoNot") : f3(area) + " m²"]]);
}

// ---------------- Properties ของสิ่งที่วาด ----------------
// ช่องพิมพ์: แก้แล้วรูปเปลี่ยนทันที (ถ้านิพจน์ถูก) · Undo 1 ครั้ง = ย้อนการแก้ 1 ช่อง (นับตอนออกจากช่อง ดู persist)
function liveEdit(it, fn){ fn(it.spec); persist(); renderAll(); }
const canEdit = it => state.editing === it.id;
function exprRow(parent, it, label, small, value, onValid, opts = {}){
  const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, parent);
  const inp = document.createElement("input"); inp.type = "text"; inp.value = value ?? ""; inp.disabled = !canEdit(it);
  inp.className = "expr";
  const err = div("expr-err", "", parent);
  const names = specNames(it), xo = { ...(it.spec ? Spec.exprOpts(it.spec) : {}), ...(opts.want ? { want: opts.want } : {}), ...(opts.allowI ? { allowI: true } : {}) };   // อ้างจุดได้ (P3.y, ground(P3), ...) · want: "bool" = ช่องเงื่อนไข
  const check = () => {
    const v = inp.value.trim();
    const r = opts.optional && !v ? { ok: true } : Expr.check(opts.slope ? v.replace(/^(-?)1:/, "$11/") : v, names, xo);
    inp.classList.toggle("bad", !r.ok); err.textContent = r.ok ? "" : r.error;
    return r.ok;
  };
  inp.addEventListener("input", () => { if (check()) liveEdit(it, () => onValid(opts.slope ? inp.value.trim().replace(/^(-?)1:/, "$11/") : inp.value.trim())); });
  row.appendChild(inp); check();
  return inp;
}
// ช่อง slope (ลาด + ความยาว / ลาดจนชนดิน — รอบ 4e): ทิศ ↗ ขึ้น / ↘ ลง แยกจากค่า · ค่า = 1:1.5 · ชื่อ parameter ชนิด Slope · 2% · ชื่อ parameter ชนิด Percent
//   หรือนิพจน์ดิ่งต่อราบแบบเดิม (เครื่องหมายอยู่ในนิพจน์ → ปุ่มทิศปิด) · เก็บเป็นนิพจน์เดิมเสมอ (Spec.slopeWrite) — ไม่แก้ช่อง = ค่าเดิมไม่ถูกเขียนทับ
function slopeRow(parent, it, d, key){
  const sp = it.spec, rd = Spec.slopeRead(sp, d[key]), on = canEdit(it);
  let up = rd.up == null ? !(String(d[key]).trim().startsWith("-")) : rd.up;
  const row = div("row", tx("ui.slopeUpDown1"), parent);
  row.classList.add("slope-row");
  const wrap = document.createElement("span"); wrap.className = "slope-in";
  const bu = btn("↗", () => setDir(true), !on, tx("ui.up")), bd = btn("↘", () => setDir(false), !on, tx("ui.down"));
  bu.classList.add("slope-dir"); bd.classList.add("slope-dir");
  const inp = document.createElement("input"); inp.type = "text"; inp.className = "expr"; inp.value = rd.text; inp.disabled = !on;
  const opts = sp.params.filter(p => ["slope", "percent"].includes(Spec.unitOf(p))).map(p => p.name);
  if (opts.length){ const dl = document.createElement("datalist"); dl.id = "slope-pars-" + key; dl.innerHTML = opts.map(n => `<option value="${esc(n)}">`).join(""); wrap.appendChild(dl); inp.setAttribute("list", dl.id); }
  const err = div("expr-err", "", parent);
  const names = specNames(it), xo = Spec.exprOpts(sp);
  const write = () => Spec.slopeWrite(sp, up, inp.value);
  const paint = mode => {
    const ex = mode === "expr";
    bu.classList.toggle("on", !ex && up); bd.classList.toggle("on", !ex && !up);
    bu.disabled = bd.disabled = !on || ex;
    bu.title = ex ? tx("ui.expressionTheSignIs") : tx("ui.up"); bd.title = ex ? bu.title : tx("ui.down");
  };
  const check = () => {
    const w = write(), r = Expr.check(w.expr, names, xo);
    inp.classList.toggle("bad", !r.ok); err.textContent = r.ok ? "" : r.error;
    paint(w.mode);
    return r.ok ? w : null;
  };
  function setDir(v){ up = v; const w = check(); if (w){ specEdit(() => { d[key] = w.expr; }, it, `${up ? tx("ui.up") : tx("ui.down")} ${inp.value.trim()}`); renderProps(true); } }
  inp.addEventListener("input", () => { const w = check(); if (w) liveEdit(it, () => { d[key] = w.expr; }); });
  wrap.append(bu, bd, inp); row.appendChild(wrap);
  inp.classList.toggle("bad", false); paint(rd.mode);
  const r0 = Expr.check(String(d[key] ?? ""), names, xo); if (!r0.ok){ inp.classList.add("bad"); err.textContent = r0.error; }
  return inp;
}
function selectRow(parent, it, label, options, value, onChange, small){
  const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, parent);
  const sel = document.createElement("select"); sel.disabled = !canEdit(it);
  sel.innerHTML = options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
  sel.value = value ?? "";
  sel.onchange = () => { specEdit(() => onChange(sel.value), it); renderProps(true); };
  row.appendChild(sel);
  return sel;
}
// auxiliary: code ไม่ถูกส่งออก (Civil 3D ไม่เห็นอยู่แล้ว) — ช่องปิดไว้แต่ไม่ลบ code เดิม (สลับกลับเป็นของจริงแล้ว code กลับมา)
function codesRow(parent, it, obj){
  const aux = Spec.isAux(obj);
  const row = div("row", `<label>Codes<small>${aux ? tx("ui.auxiliaryNotExportedKept") : tx("ui.separatedBy")}</small></label>`, parent);
  const inp = document.createElement("input"); inp.type = "text"; inp.value = obj.codes.join(", "); inp.disabled = !canEdit(it) || aux;
  inp.onchange = () => specEdit(() => { obj.codes = inp.value.split(",").map(c => c.trim()).filter(Boolean); }, it);
  row.appendChild(inp);
}

// เลือกหลายชิ้น: จำนวนแยกชนิด, ปุ่มคำสั่ง, codes ร่วม (Edit mode), รายการ (คลิก = เลือกเฉพาะชิ้นนั้น · × = เอาออก)
const PICK_NAMES = { dpt: "point", dlink: "link", dshape: "shape", item: "subassembly" };
function propsMulti(box, list){
  const count = {};
  for (const o of list) count[o.type] = (count[o.type] || 0) + 1;
  const g = group(box, tx("ui.objectsSelected", { n: list.length }));
  kv(g, Object.entries(count).map(([t, n]) => [PICK_NAMES[t] || t, String(n)]));
  div("btns", null, g).append(btn("Move (M)", () => startCmd("move"), false, tx("ui.clickTheBasePoint")),
                              btn("Copy (C)", () => startCmd("copy"), false, tx("ui.clickTheBasePoint2")),
                              ...(state.editing ? [btn("Rotate (R)", () => startCmd("rotate"), false, tx("ui.clickThePivotThen")),
                                                   btn("Auxiliary (X)", toggleAuxSel, false, tx("ui.switchAuxiliaryOfThe"))] : []),
                              btn("Delete", deleteSelection, false, tx("ui.deleteEverythingSelectedDelete")));
  const it = state.editing ? editItem() : null;
  if (it && it.spec){
    const objs = list.map(o => specObj(it, o)).filter(Boolean), txt = objs.map(o => o.codes.join(", "));
    const same = txt.every(c => c === txt[0]);
    const row = div("row", tx("ui.codesEverySelectedObject"), g);
    const inp = document.createElement("input"); inp.type = "text";
    inp.value = same ? txt[0] : ""; inp.placeholder = same ? "" : tx("ui.differentTypeToReplace");
    inp.onchange = () => specEdit(() => { const c = inp.value.split(",").map(x => x.trim()).filter(Boolean); for (const o of objs) o.codes = c.slice(); }, it);
    row.appendChild(inp);
    branchRow(g, it, objs, drawRes[it.id]);
  }
  div("hint", tx("ui.clickWindowMoreAdd"), g);
  const g2 = group(box, tx("ui.items"));
  const pl = div("pick-list", null, g2);
  for (const o of list){
    const r = div("pk", null, pl);
    const name = o.type === "item" ? itemLabel(itemById(o.item)) : o.id;
    r.innerHTML = `<span>${esc(name)}</span><small>${PICK_NAMES[o.type] || ""}</small>`;
    r.onclick = () => setSel(o);
    const x = btn("×", ev => { ev.stopPropagation(); pickAdd([o], true); }, false, tx("ui.removeFromTheSelection"));
    r.appendChild(x);
  }
}

function propsDrawn(box, it, s){
  const sp = it.spec, r = drawRes[it.id];
  if (!canEdit(it)) div("hint", tx("ui.enterEditRightClick"), box);
  if (s.type === "dpt" && Spec.offsetSetOf(sp, s.id)) propsDerivedPoint(box, it, Spec.byId(sp.points, s.id), r);   // round 17: read-only
  else if (s.type === "dpt") propsDrawnPoint(box, it, Spec.byId(sp.points, s.id), r);
  else if (s.type === "dlink") propsDrawnLink(box, it, Spec.byId(sp.links, s.id), r);
  else propsDrawnShape(box, it, Spec.byId(sp.shapes, s.id), r);
  const pg = Spec.polygonOf(sp, DRAWN_KIND[s.type], s.id, true);
  if (pg) propsPolygon(box, it, pg);
  const ag = Spec.arrayOf(sp, DRAWN_KIND[s.type], s.id);
  if (ag) propsArray(box, it, ag, s);
  propsOffsetSet(box, it, s);              // round 17: "Part of Offset Set O1" + Edit Offset Set…
  for (const rg of rotationsFor(sp, s)) propsRotation(box, it, rg);
  propsDisplay(box, it, s);                // round 10: ByCode / per-object override (js/stylepal.js)
  propsCode(box, it, s);
}
// กลุ่มหมุนที่เกี่ยวกับ object ที่เลือก: จุด = กลุ่มของมันเอง / กลุ่มที่ใช้มันเป็นจุดหมุน · link / shape = กลุ่มของจุดปลาย
function rotationsFor(sp, s){
  const ids = s.type === "dpt" ? [s.id] : s.type === "dlink" ? Spec.linkRefs(Spec.byId(sp.links, s.id))
    : Spec.byId(sp.shapes, s.id).links.flatMap(l => { const o = Spec.byId(sp.links, l); return o ? Spec.linkRefs(o) : []; });
  return (sp.rotations || []).filter(g => ids.some(id => g.points.includes(id)) || (s.type === "dpt" && g.pivot === s.id));
}
// กลุ่มหมุน: แก้มุม (นิพจน์ / parameter) / จุดหมุน ทีหลังได้ · เลิกหมุน = สมาชิกกลับตำแหน่งก่อนหมุน
function propsRotation(box, it, g){
  const sp = it.spec;
  const gr = group(box, tx("ui.rotationGroup", { id: g.id }), canEdit(it) ? { label:tx("ui.unrotate"), title:tx("ui.deleteTheRotationGroup"),
    cmd: () => { specEdit(s => { s.rotations = s.rotations.filter(x => x.id !== g.id); }, it, tx("ui.unrotate2", { id: g.id })); renderProps(true); } } : null);
  kv(gr, [[tx("ui.members"), g.points.join(", ")]]);
  const opts = sp.points.filter(p => !g.points.includes(p.id)).map(p => [p.id, p.id + (Spec.isAux(p) ? " (aux)" : "")]);
  selectRow(gr, it, tx("ui.pivot"), opts, g.pivot, v => { g.pivot = v; });
  const inp = exprRow(gr, it, tx("ui.angleDegrees"), tx("ui.counterClockwiseInThe"), g.angle, v => { g.angle = v; });
  if (canEdit(it)){
    const b = btn("+", () => {
      const name = newParamFromValue(it, inp.value.trim() || g.angle, "Ang");
      if (name){ specEdit(() => { g.angle = name; }, it, tx("ui.usesParameter", { id: g.id, name })); renderProps(true); }
    }, false, tx("ui.makeANewParameter"));
    b.classList.add("par-btn"); inp.parentElement.appendChild(b);
    div("btns", null, gr).append(btn(tx("ui.selectTheWholeGroup"), () => setSelList(g.points.map(id => ({ type:"dpt", item: it.id, id }))), false, tx("ui.selectEveryPointOf")));
  }
  div("hint", tx("ui.pointsInTheGroup"), gr);
}
// Polygon ด้านเท่า: แก้ N / R / θ / โหมด ทีหลังได้ (จุดยอดเป็น polar จากจุดศูนย์กลาง — id เดิม ของที่อ้างจุดยอดไม่หลุด)
function propsPolygon(box, it, g){
  const sp = it.spec;
  const gr = group(box, `Regular Polygon ${g.id}`);
  kv(gr, [[tx("ui.centre"), g.center], [tx("ui.vertex"), g.points.join(", ")], ["Shape", g.shape || "—"]]);
  const row = div("row", tx("ui.nNumberOfSides"), gr);
  const n = document.createElement("input"); n.type = "number"; n.min = 3; n.max = 24; n.step = 1; n.value = g.n; n.disabled = !canEdit(it);
  n.onchange = () => {
    const v = Math.round(+n.value);
    if (!(v >= 3 && v <= 24)){ n.value = g.n; return flashBanner(tx("draw.dyn.nRange")); }
    if (v === g.n) return;
    // ลองกับสำเนาก่อน: มีของอื่นอ้างจุดยอด / link เดิม = ไม่ทำ (ไม่เกิดรายการ Undo เปล่า)
    const test = JSON.parse(JSON.stringify(sp)), block = Spec.rebuildPolygon(test, test.polygons.find(x => x.id === g.id), v);
    if (block.length){ n.value = g.n; return alert(tx("ui.theNumberOfSides", { v1: block.join(", "), id: g.id })); }
    specEdit(s => { Spec.rebuildPolygon(s, g, v); state.sel = { type:"dshape", item: it.id, id: g.shape }; }, it, tx("ui.changeToSides", { id: g.id, v }));
    renderProps(true);
  };
  row.appendChild(n);
  const ex = (key, label, small, pname) => {
    const inp = exprRow(gr, it, label, small, g[key], v => { g[key] = v; Spec.updatePolygon(sp, g); });
    if (canEdit(it)){
      const b = btn("+", () => {
        const name = newParamFromValue(it, inp.value.trim() || g[key], pname);
        if (name){ specEdit(() => { g[key] = name; Spec.updatePolygon(sp, g); }, it, tx("ui.usesParameter", { id: g.id, name })); renderProps(true); }
      }, false, tx("ui.makeANewParameter"));
      b.classList.add("par-btn"); inp.parentElement.appendChild(b);
    }
  };
  ex("radius", "R", g.mode === "circumscribed" ? tx("ui.centreMiddleOfA") : tx("ui.centreCorner"), "R");
  ex("angle", tx("ui.degrees"), tx("ui.0TheFirstPoint"), "Theta");
  selectRow(gr, it, tx("ui.mode"), [["inscribed", tx("ui.toACornerInscribed")], ["circumscribed", tx("ui.toTheMiddleOf")]], g.mode, v => { g.mode = v; Spec.updatePolygon(sp, g); });
  div("hint", tx("ui.moveCopyTheWhole"), gr);
}
// a point made by an Offset Set (round 17): codes stay editable, the definition is the set's (read-only)
function propsDerivedPoint(box, it, p, r){
  const q = r && r.pts[p.id], g = group(box, `Point ${p.id}`);
  codesRow(g, it, p);
  kv(g, [[tx("annot.kind"), Spec.POINT_TYPES[p.def.type]], ...(q && !q.err ? [["x / y", `${f3(q.x)} / ${f3(q.y)}`]] : [])]);
}
function propsDrawnPoint(box, it, p, r){
  const sp = it.spec, d = p.def, q = r && r.pts[p.id], a = asmOfItem(it.id);
  const g = group(box, `Point ${p.id}`, canEdit(it) ? { label:tx("sc.delete"), title:tx("ui.deleteThisPointAnd"), cmd: () => deleteDrawn(it, "point", p.id) } : null);
  codesRow(g, it, p);
  const others = sp.points.filter(o => o.id !== p.id && !Spec.dependsOn(sp, o.id, p.id));
  const ptOpts = others.map(o => [o.id, `${o.id}${o.codes.length ? " " + o.codes.join(",") : ""}`]);
  // จุดสัมผัสเกิดจาก Fillet เท่านั้น (เปลี่ยนเป็นชนิดอื่นได้ แต่เปลี่ยนกลับไม่ได้)
  selectRow(g, it, tx("annot.kind"), Object.entries(Spec.POINT_TYPES).filter(([k]) => !["tangent", "lastOf"].includes(k) || d.type === k), d.type, t => convertPoint(it, p, t, r));
  const refRow = (key, label, small, allowOrigin) =>
    selectRow(g, it, label, (allowOrigin ? [["", "(origin)"]] : []).concat(ptOpts), d[key] || "", v => { if (v) d[key] = v; else delete d[key]; }, small);
  const ex = (key, label, small, opts) => exprRow(g, it, label, small, d[key], v => { d[key] = v; }, opts);
  const dirRow = () => selectRow(g, it, tx("ui.direction"), [["1", tx("ui.outward")], ["-1", tx("ui.inward")]], String(d.dir === -1 ? -1 : 1), v => { d.dir = +v; }, tx("ui.rightSideToThe"));
  switch (d.type){
    case "delta": refRow("from", tx("ui.from"), "", true); ex("dx", "dx", tx("ui.outward2")); ex("dy", "dy", tx("ui.up2")); break;
    case "polar": refRow("from", tx("ui.from"), "", true); ex("length", tx("ui.distance"), ""); ex("angle", tx("ui.angleDegrees"), tx("ui.counterClockwiseFromX")); break;
    case "slopeLength": refRow("from", tx("ui.from"), "", true); slopeRow(g, it, d, "slope"); dirRow();
      ex("length", tx("ui.length2"), ""); selectRow(g, it, tx("ui.measureLength"), Object.entries(Spec.MEASURES), d.measure || "along", v => { d.measure = v; }); break;
    case "slopeToSurface": refRow("from", tx("ui.from"), "", true); slopeRow(g, it, d, "slope"); dirRow();
      ex("maxDistance", tx("ui.noSurfaceWithin"), tx("ui.largestHorizontalDistanceM")); ex("layoutLength", tx("ui.layoutNoSurface"), tx("ui.horizontalDistanceDrawnInstead")); break;
    case "onSurface": refRow("from", tx("ui.from"), "", true); ex("dx", "dx", tx("ui.outward2")); break;
    case "between": {
      refRow("a", tx("ui.pointA")); refRow("b", tx("ui.pointB"));
      // round 17b: Mode ratio t / distance dl — the switch goes through the Logic API (converts plain numbers)
      const dl = d.mode === "dl";
      const ms = selectRow(g, it, tx("ui.btw.mode"), [["t", tx("ui.btw.ratio")], ["dl", tx("ui.btw.dist")]], dl ? "dl" : "t", () => {});
      ms.onchange = () => {
        const r = specEdit(sp => Logic.editPoint(sp, p.id, { mode: ms.value }), it, tx("ui.btw.undo", { id: p.id }));
        if (r && r.ok && r.warnings && r.warnings.length) flashBanner(r.warnings.join(" · "));
        renderProps(true);
      };
      if (!dl){ ex("t", "t", tx("ui.0A1B")); break; }
      const inp = ex("dl", "dl", tx("ui.btw.dlHint"));
      if (canEdit(it)){
        const b = btn("+", () => {
          const name = newParamFromValue(it, inp.value.trim() || d.dl, "Dl");
          if (name){ specEdit(() => { d.dl = name; }, it, tx("ui.usesParameter", { id: p.id, name })); renderProps(true); }
        }, false, tx("ui.makeANewParameter"));
        b.classList.add("par-btn"); inp.parentElement.appendChild(b);
      }
      break;
    }
    case "firstOf": firstOfRow(g, it, p, others); break;
    case "lastOf": div("hint", tx("ui.pointOfTheLast", { v1: esc(d.point), v2: esc(d.array), v3: esc((d.points || []).join(" → ")) }), g); break;
    case "intersect": refRow("a1", tx("ui.lineAFrom")); refRow("a2", tx("ui.lineATo")); refRow("b1", tx("ui.lineBFrom")); refRow("b2", tx("ui.lineBTo")); break;
    case "alongLine":                      // round 17: + = beyond "from", away from "toward"
      refRow("from", tx("oe.along.from")); refRow("toward", tx("oe.along.toward"));
      ex("dist", tx("ui.distance"), tx("oe.along.sign"));
      break;
    case "offset": {
      // คู่ที่สร้างพร้อมกัน (ปลายอีกข้างของเส้นขนาน): แก้ระยะ / ด้านที่ไหนก็แก้ทั้งคู่ ให้ยังขนานกัน
      const mate = sp.points.find(o => o !== p && o.def.type === "offset" && o.def.a === d.a && o.def.b === d.b && o.def.end !== d.end && o.def.dist === d.dist && o.def.side === d.side);
      const both = fn => { fn(d); if (mate) fn(mate.def); };
      refRow("a", tx("ui.lineFrom")); refRow("b", tx("ui.lineTo"));
      selectRow(g, it, tx("ui.end"), [["a", tx("ui.end2", { v1: d.a || "a" })], ["b", tx("ui.end2", { v1: d.b || "b" })]], d.end === "b" ? "b" : "a", v => { d.end = v; });
      const inp = exprRow(g, it, tx("ui.distance"), mate ? tx("ui.sharedWith", { id: mate.id }) : tx("ui.perpendicularToTheLine"), d.dist, v => both(o => { o.dist = v; }));
      if (canEdit(it)){
        const b = btn("+", () => {
          const name = newParamFromValue(it, inp.value.trim() || d.dist, "OffsetDist");
          if (name){ specEdit(() => both(o => { o.dist = name; }), it, tx("ui.usesParameter", { id: p.id, name })); renderProps(true); }
        }, false, tx("ui.makeANewParameter"));
        b.classList.add("par-btn"); inp.parentElement.appendChild(b);
      }
      selectRow(g, it, tx("ui.side"), [["1", tx("ui.leftOf", { a: d.a, b: d.b })], ["-1", tx("ui.rightOf", { a: d.a, b: d.b })]], String(d.side === -1 ? -1 : 1), v => both(o => { o.side = +v; }), tx("ui.inTheSideRight"));
      break;
    }
    case "extendToGround":
      refRow("from", tx("ui.endToExtend"), tx("ui.aboveTheSurfaceExtended"));
      refRow("along", tx("ui.directionFrom"), tx("ui.extendsTheLineBeyond", { along: d.along, from: d.from }));
      ex("maxDistance", tx("ui.noSurfaceWithin"), tx("ui.largestHorizontalDistanceM2"));
      if (sp.targets.length > 1) selectRow(g, it, "Target", sp.targets.map(t => [t.name, t.displayName || t.name]), d.target, v => { d.target = v; });
      break;
    case "tangent": {
      refRow("corner", tx("ui.corner")); refRow("toward", tx("ui.alongTheLineToward")); refRow("other", tx("ui.otherLineToward"));
      // รัศมีของจุดสัมผัสคู่นี้กับ link Fillet ต้องเท่ากัน -> แก้ที่ไหนก็แก้ทั้งสาม
      const fl = sp.links.find(l => l.type === "fillet" && l.corner === d.corner && (l.from === p.id || l.to === p.id));
      exprRow(g, it, tx("ui.radius"), fl ? tx("ui.sharedWith", { id: fl.id }) : "", d.radius, v => fl ? setFilletRadius(sp, fl, v) : (d.radius = v));
      break;
    }
    case "external": {
      const rr = asmRes[it.id], codes = rr && rr.result ? [...new Set(rr.result.points.flatMap(x => x.codes))] : [];
      if (d.code && !codes.includes(d.code)) codes.unshift(d.code);
      selectRow(g, it, "Point code", codes.map(c => [c, c]), d.code, v => { d.code = v; }, tx("ui.pointOfTheOriginal"));
      break;
    }
  }
  // Auxiliary: คำนวณใน C# แต่ไม่ Points.Add · เป็นปลาย link จริงไม่ได้ (setAux ถามก่อน)
  auxCheck(g, it, { type:"dpt", id: p.id }, p, tx("ui.notAddedToCivil"));
  branchRow(g, it, [p], r);
  const gq = q && q.off ? ghostOf(it, r, "pts", p.id) : null;
  if (q && q.off) div("hint", esc(offText(sp, q.off)) + (gq ? tx("ui.theValuesBelowThe") : ""), g);
  else if (q && q.err) div("expr-err", "⚠ " + esc(q.err), g);
  const qq = q && !q.err ? q : gq;
  if (qq){
    const rows = [["Offset", tx("ui.fromOrigin", { v1: f3(qq.x) })], ["Elevation", tx("ui.fromOrigin", { v1: f3(qq.y) })],
                  [tx("ui.baselineOffset"), f3(offOf(r.ox + qq.x, a))], [tx("ui.realElevation"), f3(elevOf(r.oy + qq.y))]];
    const f = d.from && ptOf(it, r, d.from);
    if (f) rows.push([tx("ui.from2", { from: d.from }), slopeText(qq.x - f.x, qq.y - f.y)]);
    kv(g, rows);
  }
}
// เปลี่ยนชนิดจุด: คงตำแหน่งเดิมไว้ (แปลงเป็นตัวเลข) แล้วให้ผู้ใช้แก้ต่อ
function convertPoint(it, p, type, r){
  const sp = it.spec, d = p.def, q = r && r.pts[p.id] && !r.pts[p.id].err ? r.pts[p.id] : { x: 0, y: 0 }, F = r ? r.flip : 1;
  const from = refsFrom(sp, p), f = from && r.pts[from] && !r.pts[from].err ? r.pts[from] : { x: 0, y: 0 };
  const dx = q.x - f.x, dy = q.y - f.y, run = Math.abs(dx), s = run < 1e-9 ? 0 : dy / run, dir = (Math.sign(dx) || 1) * F;
  const others = sp.points.filter(o => o.id !== p.id && !Spec.dependsOn(sp, o.id, p.id)).map(o => o.id);
  const fr = from ? { from } : {};
  p.def = {
    origin: () => ({ type }),
    delta: () => ({ type, ...fr, dx: Expr.num(dx * F), dy: Expr.num(dy) }),
    // มุมในกรอบ Side = Right (ฝั่ง Left ภาพกระจก: dx บนจอ × F)
    polar: () => ({ type, ...fr, length: Expr.num(Math.hypot(dx, dy)), angle: Expr.num(Math.atan2(dy, dx * F) * 180 / Math.PI) }),
    slopeLength: () => ({ type, ...fr, slope: Expr.num(s), length: Expr.num(Math.hypot(dx, dy)), dir, measure: "along" }),
    slopeToSurface: () => ({ type, ...fr, slope: Expr.num(s || -0.5), dir, target: "TargetSurface", maxDistance: "50", layoutLength: Expr.num(run || 3) }),
    onSurface: () => ({ type, ...fr, dx: Expr.num(dx * F), target: "TargetSurface" }),
    between: () => ({ type, a: others[0] || "", b: others[1] || others[0] || "", t: "0.5" }),
    intersect: () => ({ type, a1: others[0] || "", a2: others[1] || "", b1: others[2] || "", b2: others[3] || "" }),
    offset: () => ({ type, a: others[0] || "", b: others[1] || others[0] || "", end: "a", dist: "1", side: 1 }),
    extendToGround: () => ({ type, from: from || others[0] || "", along: others.find(x => x !== from) || "", target: "TargetSurface", maxDistance: "50" }),
    external: () => { const rr = asmRes[it.id], c = rr && rr.result ? rr.result.points.find(x => x.codes.length) : null; return { type, code: c ? c.codes[0] : "" }; },
    firstOf: () => ({ type, points: others.slice(0, 2) }),
    tangent: () => d
  }[type]();
  if (d.type === type) p.def = d;
}
const refsFrom = (sp, p) => p.def.from || null;

function propsDrawnLink(box, it, l, r){
  const sp = it.spec, q = r && r.links[l.id];
  const g = group(box, `Link ${l.id}`, canEdit(it) ? { label:tx("sc.delete"), title:tx("ui.deleteThisLinkAnd"), cmd: () => deleteDrawn(it, "link", l.id) } : null);
  codesRow(g, it, l);
  const [a, b] = Spec.linkEnds(l), cur = l.type || "straight";
  // เปลี่ยนชนิด: เส้นตรง / ตามดิน / โค้งรัศมี สลับกันได้ · โค้ง 3 จุด / Fillet เปลี่ยนเป็นชนิดอื่นได้แต่สร้างจากตรงนี้ไม่ได้ (ใช้เครื่องมือ Arc / Fillet)
  const types = Object.entries(Spec.LINK_TYPES).filter(([k]) => !["arc3", "fillet", "followClipped"].includes(k) || k === cur);
  selectRow(g, it, tx("annot.kind"), types, cur, v => {
    const keep = { id: l.id, codes: l.codes, ...(l.seg && Spec.ARC_TYPES.includes(v) ? { seg: l.seg } : {}) };
    for (const k of Object.keys(l)) delete l[k];
    if (v === "straight") Object.assign(l, keep, { points: [a, b] });
    else if (v === "followSurface") Object.assign(l, keep, { type: v, from: a, to: b, target: "TargetSurface" });
    else if (v === "arcR"){
      const A = r && r.pts[a], B = r && r.pts[b], c = A && B && !A.err && !B.err ? Math.hypot(B.x - A.x, B.y - A.y) : 1;
      Object.assign(l, keep, { type: v, from: a, to: b, radius: Expr.num(c), sweep: "ccw", large: false });   // เริ่มที่รัศมี = ระยะเริ่ม-ปลาย
    }
  });
  // link จริง: จุด auxiliary เป็นปลายไม่ได้ (ไม่อยู่ใน Civil 3D) · link auxiliary ต่อได้ทุกจุด
  const laux = Spec.isAux(l);
  // ปลายจริง (firstOf aux) เป็นปลาย link จริงได้ (Spec.auxEnd)
  const opts = sp.points.filter(o => laux || !Spec.auxEnd(sp, o.id) || o.id === a || o.id === b)
    .map(o => [o.id, o.id + (o.codes.length ? " " + o.codes.join(",") : "") + (Spec.isAlias(sp, o.id) ? tx("ui.realEnd") : Spec.isAux(o) ? " (aux)" : "")]);
  const setEnd = (i, v) => { if (l.points) l.points[i] = v; else l[i ? "to" : "from"] = v; };
  if (l.type !== "fillet"){
    selectRow(g, it, tx("ui.from"), opts, a, v => setEnd(0, v));
    selectRow(g, it, tx("ui.to"), opts, b, v => setEnd(1, v));
  } else kv(g, [[tx("ui.tangentPoint"), `${a} → ${b}`], [tx("ui.corner"), l.corner]]);
  if (l.type === "arc3"){
    const vopts = sp.points.filter(o => o.id !== a && o.id !== b).map(o => [o.id, o.id + (Spec.isAux(o) ? " (aux)" : "")]);
    selectRow(g, it, tx("ui.throughPoint"), vopts, l.via, v => { l.via = v; }, tx("ui.anAuxiliaryPointIs"));
  }
  if (l.type === "arcR"){
    exprRow(g, it, tx("ui.radius"), tx("ui.lessThanHalfThe"), l.radius, v => { l.radius = v; });
    selectRow(g, it, tx("ui.direction"), [["ccw", tx("ui.counterClockwise")], ["cw", tx("ui.clockwise")]], l.sweep === "cw" ? "cw" : "ccw", v => { l.sweep = v; }, tx("ui.sideRightFrame"));
    selectRow(g, it, tx("ui.way"), [["", tx("ui.shortWay180")], ["1", tx("ui.longWay180")]], l.large ? "1" : "", v => { l.large = !!v; });
  }
  if (l.type === "fillet") exprRow(g, it, tx("ui.radius"), tx("ui.tooBigForThe"), l.radius, v => setFilletRadius(sp, l, v));
  if (l.type === "followClipped") propsClipped(g, it, l, q);
  if (Spec.isArc(l)){
    // ความละเอียด: ท่อนยาวไม่เกิน (m) หรือจำนวนท่อน · จำกัด 2–180 ท่อน
    const sg = l.seg || Spec.SEG_DEFAULT;
    selectRow(g, it, tx("ui.splitTheArc"), [["chord", tx("ui.segmentLengthAtMost")], ["count", tx("ui.numberOfSegments")]], sg.by, v => { l.seg = { by: v, value: v === "count" ? "16" : Spec.SEG_DEFAULT.value }; },
              tx("ui.segments", { SEG_MIN: Spec.SEG_MIN, SEG_MAX: Spec.SEG_MAX }));
    exprRow(g, it, sg.by === "count" ? tx("ui.numberOfSegments") : tx("ui.segmentLengthAtMost2"), "", sg.value, v => { l.seg = { by: sg.by, value: v }; });
  }
  auxCheck(g, it, { type:"dlink", id: l.id }, l, tx("ui.noLinksAddTo"));
  // optional ใน shape (เส้นต่อของ Extend to Surface): ไม่เกิด / วาดไม่ได้ = shape ข้ามเส้นนี้ไป
  if (l.optional || sp.shapes.some(s => s.links.includes(l.id))){
    const oc = document.createElement("label"); oc.className = "check";
    oc.innerHTML = tx("ui.mayBeSkippedIn", { v1: l.optional ? " checked" : "" });
    const cb = oc.querySelector("input"); cb.disabled = !canEdit(it);
    cb.onchange = () => specEdit(() => { if (cb.checked) l.optional = true; else delete l.optional; }, it, tx("ui.mayBeSkippedIn2", { id: l.id, v2: cb.checked ? "" : tx("ui.noLonger") }));
    g.appendChild(oc);
  }
  branchRow(g, it, [l], r);
  if (q && q.off) div("hint", esc(offText(sp, q.off)), g);
  else if (q && q.err){
    div("expr-err", "⚠ " + esc(q.err), g);
    // quick fix: link จริงที่ปลายเป็นจุด auxiliary (ไม่เปลี่ยนให้เองเงียบๆ)
    if (q.auxEnd && canEdit(it)) div("btns", null, g).append(
      btn(tx("ui.makePointReal", { auxEnd: q.auxEnd }), () => setAux(it, [{ type:"dpt", id: q.auxEnd }], false)),
      btn(tx("ui.makeThisLinkAuxiliary"), () => setAux(it, [{ type:"dlink", id: l.id }], true)));
  }
  else if (q){
    let len = 0; for (let k = 0; k < q.path.length - 1; k++) len += Math.hypot(q.path[k + 1].x - q.path[k].x, q.path[k + 1].y - q.path[k].y);
    const A = q.path[0], B = q.path[q.path.length - 1];
    const rows = [[tx("ui.length"), f3(len) + " m"], ["dx / dy", `${f3(B.x - A.x)} / ${f3(B.y - A.y)}`], ["Slope", slopeText(B.x - A.x, B.y - A.y)], [tx("ui.numberOfPoints"), String(q.path.length)]];
    if (q.arc) rows.push([tx("ui.inCivil3d"), tx("ui.straightLinksPointsIn", { v1: q.path.length - 1, v2: q.path.length - 2 })], [tx("ui.realRadius"), f3(q.arc.r) + " m"],
                         [tx("ui.sweepAngle"), tx("ui.onScreen", { v1: f3(Math.abs(q.arc.sw) * 180 / Math.PI), v2: q.arc.sw > 0 ? tx("ui.counterClockwise") : tx("ui.clockwise") })]);
    kv(g, rows);
  }
}
// Clipped Surface Link (รอบ 4c): เส้นอ้างอิง (link เส้นตรง / ระดับ), ด้าน, code แยกช่วง
function propsClipped(g, it, l, q){
  const sp = it.spec;
  const refs = sp.links.filter(o => o !== l && o.points && !o.type).map(o => [o.id, o.id + (Spec.isAux(o) ? " (aux)" : "") + ` (${o.points.join("–")})`]);
  selectRow(g, it, tx("ui.notPast"), [["", tx("ui.fixedElevation")], ...refs], l.refLink || "", v => { if (v){ l.refLink = v; delete l.refLevel; } else { delete l.refLink; l.refLevel = l.refLevel || "0"; } },
            tx("ui.referenceLineExtendsBoth"));
  if (!l.refLink) exprRow(g, it, tx("ui.elevation2"), tx("ui.fromOriginEG"), l.refLevel, v => { l.refLevel = v; });
  selectRow(g, it, tx("ui.side"), [["below", tx("ui.notAboveTheLine")], ["above", tx("ui.notBelowTheLine")]], l.side === "above" ? "above" : "below", v => { l.side = v; });
  const codeRow = (label, small, key) => {
    const row = div("row", `<label>${esc(label)}<small>${esc(small)}</small></label>`, g);
    const inp = document.createElement("input"); inp.type = "text"; inp.value = (l[key] || []).join(", "); inp.disabled = !canEdit(it) || Spec.isAux(l);
    inp.onchange = () => specEdit(() => { l[key] = inp.value.split(",").map(c => c.trim()).filter(Boolean); }, it);
    row.appendChild(inp);
  };
  codeRow(tx("ui.codesOfTheSurface"), tx("ui.addedToCodesAll"), "codesGround");
  codeRow(tx("ui.codesOfTheParts"), tx("ui.addedToCodesAll"), "codesLine");
  if (q && q.segOn){
    const nLine = q.segOn.filter(Boolean).length;
    kv(g, [[tx("ui.inCivil3d"), tx("ui.linksPointsInBetween", { v1: q.path.length - 1, v2: q.path.length - 2, v3: q.segOn.length - nLine, nLine })]]);
  }
}
// รัศมีของ Fillet ใช้ 3 ที่ (link + จุดสัมผัส 2 จุด) ให้เท่ากันเสมอ
function setFilletRadius(sp, fl, v){
  fl.radius = v;
  for (const id of [fl.from, fl.to]){ const p = Spec.byId(sp.points, id); if (p && p.def.type === "tangent" && p.def.corner === fl.corner) p.def.radius = v; }
}
function propsDrawnShape(box, it, s, r){
  const q = r && r.shapes[s.id];
  const g = group(box, `Shape ${s.id}`, canEdit(it) ? { label:tx("sc.delete"), title:tx("ui.deleteThisShape"), cmd: () => deleteDrawn(it, "shape", s.id) } : null);
  codesRow(g, it, s);
  let area = null;
  if (q && q.poly){ area = 0; q.poly.forEach((a, j) => { const b = q.poly[(j + 1) % q.poly.length]; area += a.x * b.y - b.x * a.y; }); area = Math.abs(area) / 2; }
  kv(g, [["Links", s.links.join(", ")], [tx("ui.area"), q && q.off ? offText(it.spec, q.off) : q && q.err ? "⚠ " + q.err : area == null ? tx("ui.theLinksDoNot") : f3(area) + " m²"]]);
  branchRow(g, it, [s], r);
  // quick fix: shape ที่มี link auxiliary
  if (q && q.auxLink && canEdit(it)) div("btns", null, g).append(
    btn(tx("ui.makeReal", { auxLink: q.auxLink }), () => setAux(it, [{ type:"dlink", id: q.auxLink }], false)),
    btn(tx("ui.removeFromTheShape", { auxLink: q.auxLink }), () => { specEdit(() => { s.links = s.links.filter(x => x !== q.auxLink); }, it, tx("ui.removeFrom", { auxLink: q.auxLink, id: s.id })); renderProps(true); }));
}

// ---------------- กิ่ง (รอบ 4) ----------------
// object เกิดเสมอ หรือเกิดเฉพาะกิ่งหนึ่ง · "+ เงื่อนไขใหม่" = สร้างเงื่อนไข + decision (ใต้กิ่งเดิมของ object ถ้ามี) + กิ่ง ใช่ / ไม่ใช่
// objs = ชิ้นที่เลือก (หลายชิ้น = ตั้งพร้อมกัน Undo ก้อนเดียว · รายละเอียดเงื่อนไขแสดงเมื่อเลือกชิ้นเดียว)
function branchRow(g, it, objs, r){
  const sp = it.spec, lg = sp.logic || {}, brs = lg.branches || [];
  if (!objs.length) return;
  const cur = objs[0].branch || "", same = objs.every(o => (o.branch || "") === cur);
  const opts = [["", tx("ui.alwaysMade")]].concat(same ? [] : [["~", tx("ui.different")]], brs.map(b => [b.id, `${b.id}: ${branchPath(sp, b.id)}`]), [["+", tx("ui.newCondition")]]);
  selectRow(g, it, tx("ui.madeWhen"), opts, same ? cur : "~", v => {
    if (v === "~") return;
    // Logic API (รอบ 5): สร้างเงื่อนไข / ย้ายเข้ากิ่ง — ใช้ id (object ใน spec ถูกแทนตัวใหม่หลังแก้)
    const ids = objs.map(o => o.id);
    if (v === "+"){ const b = newCondition(sp, same ? cur || null : null, it); if (b) return Logic.setBranch(sp, ids, b); }
    else return Logic.setBranch(sp, ids, v || null);
  }, objs.length > 1 ? tx("ui.everySelectedObject", { n: objs.length }) : tx("ui.branchOfACondition"));
  if (objs.length > 1) return;
  const obj = objs[0];
  // อ้างจุดที่อาจไม่เกิด: กิ่ง หรือชุดที่ 2.. ของ Loop (รอบ 5b — branch = "A1#k")
  const risk = Spec.branchRisks(sp).find(x => x.id === obj.id);
  const riskNote = () => { if (risk) div("expr-err", /#/.test(risk.branch)
    ? tx("ui.refersToOfAfter", { v1: esc(risk.ref), v2: esc(Spec.branchLabel(sp, risk.branch)) })
    : tx("ui.refersToWhichIs", { v1: esc(risk.ref), v2: esc(Spec.branchLabel(sp, risk.branch)) }), g); };
  if (!obj.branch){ riskNote(); return; }
  const b = Spec.byId(brs, obj.branch), d = b && Spec.byId(lg.decisions || [], b.decision);
  if (!d){ div("expr-err", tx("ui.branchNoLongerExists", { v1: esc(obj.branch) }), g); return; }
  const c = d.kind !== "switch" && (lg.conditions || []).find(x => x.name === d.test);
  const on = r && r.logic ? r.logic.branches[b.id] : undefined, v = r && r.logic ? r.logic.decisions[d.id] : undefined;
  if (c){ const cn = c.name; exprRow(g, it, tx("ui.condition", { cn }), tx("ui.trueFalseEG"), c.expr, x => condExprEdit(it, cn, x), { want: "bool" }); }
  kv(g, [[tx("ui.branch"), `<i class="brdot" style="background:${branchColor(sp, b.id)}"></i>${esc(branchPath(sp, b.id))} (case ${esc(String(b.case))})`, true],
         [tx("ui.now"), v == null ? tx("ui.unknownNoBranch") : `${d.test} = ${v} → ${on ? tx("ui.made") : tx("ui.notMade")}`]]);
  riskNote();
}
// สร้างเงื่อนไข + decision + กิ่ง ใช่ / ไม่ใช่ — คืน id ของกิ่ง "ใช่" (ยกเลิก = null)
//   ผ่าน Logic API (รอบ 5) — ชื่อเริ่มต้น Cond1, Cond2 … · it = item (ใช้ parameter ของโค้ดเดิมตรวจชื่อ / นิพจน์)
function newCondition(sp, parent, it){
  const opts = { codeParams: it ? codeParamsOf(it) : [] };
  const name = (prompt(tx("ui.conditionNameUsedAs"), Logic.freeCondName(sp, opts)) || "").trim();
  if (!name) return null;
  const bad = condNameError(sp, name, opts);
  if (bad){ alert(bad); return null; }
  const p0 = sp.points.find(p => p.def.type !== "origin");
  const ex = (prompt(tx("ui.expressionTrueFalseE"), p0 ? `ground(${p0.id}) > ${p0.id}.y` : "true") || "").trim();
  if (!ex) return null;
  const r = Logic.addCondition(sp, { name, expr: ex, parentBranch: parent || null }, opts);
  if (!r.ok){ alert(r.error); return null; }
  return r.yes;
}
// ชื่อเงื่อนไขใช้ได้ไหม (null = ได้) — กติกาเดียวกับ Logic API
const condNameError = (sp, name, opts) => Logic.nameError(sp, name, opts);
// แก้นิพจน์เงื่อนไขแบบสด (ช่องพิมพ์ใน Properties / แท็บ Logic) — ผ่าน Logic API · ผิด (เช่น วนกัน) = บอกใน banner ค่าเดิมคงอยู่
function condExprEdit(it, name, expr){
  const r = Logic.editCondition(it.spec, name, { expr }, { codeParams: codeParamsOf(it) });
  if (!r.ok) flashBanner(r.error);
  return r;
}

// ---------------- ปุ่มสำเร็จรูป "ถ้าตัด / ถม" (รอบ 4 M3) ----------------
// จุดบานพับ (จุดที่วาดแล้ว ไม่ใช่ auxiliary) -> หน้าต่างตั้งค่า -> Spec.addCutFill (undo ก้อนเดียว)
function openCutFill(it, hinge){
  const sp = it.spec, h = Spec.byId(sp.points, hinge);
  if (!h) return;
  if (Spec.isAux(h)) return flashBanner(tx("ui.isAnAuxiliaryPoint", { hinge }));
  const sl = state.bar.slopes || [];
  const o = { cut: sl[0] || "1:1.5", fill: sl[1] || "1:2", params: true, dir: "1", cutCode: "Daylight_Cut", fillCode: "Daylight_Fill",
              target: (sp.targets[0] || {}).name || "TargetSurface" };
  openDialog(tx("ui.daylightCutFillAt", { hinge }), b => {
    // อธิบายสั้นๆ + ภาพ 2 ช่อง (ช่วงเนิน / ช่วงที่ลุ่ม)
    div("cf-explain", tx("ui.surfaceHigherThanThe"), b);
    const field = (label, small, key, type) => {
      const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, b);
      const inp = document.createElement("input"); inp.type = type || "text"; inp.value = o[key]; inp.dataset.k = key;
      inp.oninput = () => { o[key] = inp.value.trim(); };
      row.appendChild(inp); return inp;
    };
    const select = (label, small, key, opts) => {
      const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, b);
      const s = document.createElement("select"); s.dataset.k = key;
      s.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(""); s.value = o[key];
      s.onchange = () => { o[key] = s.value; };
      row.appendChild(s); return s;
    };
    kv(b, [[tx("ui.hingePoint"), hinge + (h.codes.length ? " " + h.codes.join(",") : "") + (h.branch ? tx("ui.inBranchTheNew", { v1: Spec.branchLabel(sp, h.branch) }) : "")]]);
    if (sp.targets.length > 1) select("Target surface", "", "target", sp.targets.map(t => [t.name, t.displayName || t.name]));
    // ช่องลาดรับ 1:x หรือชื่อ parameter ชนิด Slope ที่มีอยู่ (รายการให้เลือก — ใช้ตัวนั้นเลย ไม่สร้างใหม่)
    // ช่องลาด = แบบเดียวกับช่อง slope ใน Properties (Spec.slopeMagnitude): 1:1.5 · parameter Slope · 2% · parameter Percent · ดิ่งต่อราบ 0.667
    //   ทิศล็อก: ตัด = ↗ ขึ้นไปหาผิวดิน · ถม = ↘ ลงไปหาผิวดิน (ลูกศรบอกเฉยๆ กดไม่ได้) · ใต้ช่อง = ค่าเป็น 1:x หรือข้อความผิด
    const slp = sp.params.filter(p => ["slope", "percent"].includes(Spec.unitOf(p))).map(p => p.name);
    const dl = document.createElement("datalist"); dl.id = "cf-slopes"; dl.innerHTML = slp.map(n => `<option value="${esc(n)}">`).join(""); b.appendChild(dl);
    const slopeField = (label, key, arrow, dirText) => {
      const inp = field(label, tx("ui.115Parameter", { dirText }), key);
      inp.setAttribute("list", "cf-slopes");
      const row = inp.parentElement; row.classList.add("slope-row");
      const wrap = document.createElement("span"); wrap.className = "slope-in";
      const a = document.createElement("button"); a.type = "button"; a.className = "slope-dir on"; a.textContent = arrow; a.disabled = true; a.title = dirText + tx("ui.lockedByCutFill");
      wrap.append(a, inp); row.appendChild(wrap);
      const e = div("expr-err", "", b); row.after(e);
      const chk = () => {
        try{
          const s = Spec.slopeMagnitude(sp, inp.value, label), t = inp.value.trim();
          // ชื่อ parameter ชนิด Number = ใช้เป็นดิ่งต่อราบ (ไม่ใช่ 1:x) — เตือนกันเข้าใจผิด (spec เก่าที่ CutSlope ยังไม่มีชนิดค่า)
          e.textContent = s.x != null ? `= 1:${Expr.num(s.x)}` : /^[A-Za-z_][A-Za-z0-9_]*$/.test(t) && !s.param
            ? tx("ui.isOfTypeNumber", { t }) : "";
          e.classList.add("ok"); inp.classList.remove("bad");
        }
        catch(x){ e.textContent = x.message; e.classList.remove("ok"); inp.classList.add("bad"); }
      };
      inp.addEventListener("input", chk); chk();
      return inp;
    };
    slopeField(tx("ui.cutSlope"), "cut", "↗", tx("ui.upToTheSurface"));
    slopeField(tx("ui.fillSlope"), "fill", "↘", tx("ui.downToTheSurface"));
    const pc = document.createElement("label"); pc.className = "check";
    pc.innerHTML = tx("ui.createParametersCutslopeFillslope");
    pc.querySelector("input").onchange = e => { o.params = e.target.checked; };
    b.appendChild(pc);
    select(tx("ui.direction"), tx("ui.rightSideToThe"), "dir", [["1", tx("ui.outward")], ["-1", tx("ui.inward")]]);
    field(tx("ui.cutSlopeCode"), tx("ui.pointLink"), "cutCode");
    field(tx("ui.fillSlopeCode"), tx("ui.pointLink"), "fillCode");
    const err = div("expr-err", "", b);
    div("hint", tx("ui.cutSurfaceHigherThan", { hinge, v2: hinge })
              + tx("ui.makesConditionIscutBranches"), b);
    div("btns", null, b).append(
      btn(tx("fd.create"), () => {
        // ลองบนสำเนาก่อน (Logic API) — ผิด = บอกในหน้าต่าง ไม่ปิด
        const opts = { hinge, target: o.target, cut: o.cut, fill: o.fill, params: o.params, dir: +o.dir, cutCode: o.cutCode, fillCode: o.fillCode };
        const test = Logic.addCutFill(JSON.parse(JSON.stringify(sp)), opts);
        if (!test.ok){ err.textContent = test.error; return; }
        closeDialog();
        cutFillCommit(it, opts);
      }),
      btn(tx("common.cancel"), cancelDialog));
  });
}
function cutFillCommit(it, opts){
  const r = specEdit(sp => Logic.addCutFill(sp, opts), it, tx("ui.daylightCutFillAt", { hinge: opts.hinge }));   // Logic API
  if (!r || !r.ok) return;
  if (draw.tool === "cutfill") setTool(null);
  state.sel = { type:"dpt", item: it.id, id: r.cut.point }; renderAll();
  const cn = Spec.byId(it.spec.logic.conditions, r.cond).name;
  flashBanner(tx("ui.daylightCutFillCut", { cn, point: r.cut.point, v3: r.fill.point, daylight: r.daylight }));
}
// Array (รอบ 4c): ชุดที่เลือก → ทำซ้ำ N ชุด ห่างชุดละ dx, dy · ต่อชุดด้วยจุดร่วม / link
//   ค่าเริ่มต้น: ชุดที่เป็นเส้นเปิด (ไม่มี shape) = ระยะจากจุดแรกถึงจุดสุดท้ายของชุด + จุดร่วม (ขั้นบันได) · มี shape = กว้างเท่ากรอบของชุด ไม่ต่อ
// เลือก object ทุกชิ้นของ Array (ต้นฉบับ + ทุกชุด)
function selectArray(it, g){
  const all = [g.source, ...g.members];
  setSelList(all.flatMap(m => m.points.map(id => ({ type: "dpt", item: it.id, id })).concat(m.links.map(id => ({ type: "dlink", item: it.id, id })), m.shapes.map(id => ({ type: "dshape", item: it.id, id })))));
}
// ---------------- Array แบบ Loop (รอบ 5b) ----------------
const ROUND_LABEL = { floor: tx("ui.roundDown"), ceil: tx("ui.roundUp"), round: tx("ui.roundToNearest") };
// ตัวอย่างสดใต้ช่อง N: "7 / 3 = 2.33 → 2 ชุด (ปัดลง)" + ⚠ (เกินสูงสุด / น้อยกว่า 1 / หาค่าไม่ได้) + ℹ (ปัดลงเป็นค่าเริ่ม) — ตรงกับ loopN ใน spec.js
function loopPreview(it, L){
  const r = drawRes[it.id], env = r && r.env ? r.env : {}, nMax = Math.round(+L.nMax) || Spec.LOOP_DEFAULT, mode = ROUND_LABEL[L.nRound] ? L.nRound : "floor";
  const src = String(L.n || "").trim();
  if (!src) return { html: tx("ui.enterNExpressionParameter"), n: null };
  let raw;
  try{ raw = Expr.value(src, env); }catch{ return { html: tx("ui.nIsComputedAt", { v1: esc(src) }), n: null }; }
  if (!isFinite(raw)) return { html: tx("ui.theNumberOfSets"), n: 1 };
  const shown = src.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, n => { try{ const v = env[n]; return typeof v === "number" ? Expr.num(v) : n; }catch{ return n; } });
  const rd = mode === "ceil" ? Math.ceil(raw) : mode === "round" ? Expr.roundAway(raw) : Math.floor(raw);
  const n = Math.max(1, Math.min(nMax, rd));
  let h = tx("ui.sets", { v1: esc(shown), v2: Expr.num(raw), v3: rd !== raw ? ` → ${rd}` : "", v4: rd !== raw ? ` (${ROUND_LABEL[mode]})` : "" });
  if (rd !== raw && !L.nRound) h += tx("ui.roundsDownByDefault");
  if (rd > nMax) h += tx("ui.setsWantedMoreThan", { rd, nMax, v3: nMax });
  else if (rd < 1) h += tx("ui.setsLessThan1", { rd });
  return { html: h, n };
}
// ช่อง Loop (หน้าต่าง Array / Properties): N · สูงสุด · ปัดเศษ N + ตัวอย่างสด — on(L) เมื่อค่าเปลี่ยน
function loopFields(parent, it, L, on){
  const names = specNames(it), xo = Spec.exprOpts(it.spec);
  const row = (label, small) => div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, parent);
  const n = document.createElement("input"); n.className = "expr"; n.value = L.n || ""; n.placeholder = tx("ui.eGFloorHeight");
  row("N", tx("ui.numberOfSetsIncluding")).appendChild(n);
  const pv = div("lp-prev", "", parent);
  const mx = document.createElement("input"); mx.type = "number"; mx.min = 2; mx.max = Spec.LOOP_MAX; mx.step = 1; mx.value = L.nMax || Spec.LOOP_DEFAULT;
  row(tx("ui.maximum"), tx("ui.madeInAdvance2", { LOOP_MAX: Spec.LOOP_MAX })).appendChild(mx);
  const rs = document.createElement("select");
  // "" = ผู้ใช้ยังไม่เลือก → ปัดลง + ℹ (ค่าเริ่มต้น) · เลือก "ลง (floor)" เอง = ไม่มี ℹ
  rs.innerHTML = tx("ui.notChosenRoundDown");
  rs.value = L.nRound || "";
  row(tx("ui.roundN"), tx("ui.whenNIsNot")).appendChild(rs);
  const sync = () => {
    const c = Expr.check(n.value.trim() || "", names, { ...xo, want: "num" });
    n.classList.toggle("bad", !!n.value.trim() && !c.ok); n.title = c.ok ? "" : c.error;
    const cur = { n: n.value.trim(), nMax: +mx.value, ...(rs.value ? { nRound: rs.value } : {}) };
    pv.innerHTML = c.ok || !n.value.trim() ? loopPreview(it, cur).html : `<span class="lp-w">⚠ ${esc(c.error)}</span>`;
    return cur;
  };
  n.addEventListener("input", () => on(sync(), "n"));
  mx.addEventListener("change", () => on(sync(), "nMax"));
  rs.addEventListener("change", () => on(sync(), "nRound"));
  sync();
  return { sync };
}
function openArray(it){
  if (!it || !it.spec) return;
  const sp = it.spec, r = drawRes[it.id], F = r ? r.flip : 1;
  const picked = pickedList().filter(o => o.item === it.id && DRAWN_KIND[o.type]);
  const sel = Ops.expand(sp, { points: picked.filter(o => o.type === "dpt").map(o => o.id), links: picked.filter(o => o.type === "dlink").map(o => o.id),
                               shapes: picked.filter(o => o.type === "dshape").map(o => o.id) });
  if (!sel.points.length) return flashBanner(tx("ui.arraySelectDrawnObjects"));
  const pos = id => r && r.pts[id] && !r.pts[id].err ? r.pts[id] : null;
  const ps = sel.points.map(pos).filter(Boolean);
  const first = sel.points[0], last = sel.points[sel.points.length - 1];
  const o = { n: "5", dx: "1", dy: "0", mode: "", from: last, to: first };
  if (ps.length){
    const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
    if (!sel.shapes.length && pos(first) && pos(last) && first !== last){
      o.dx = Expr.num((pos(last).x - pos(first).x) * F); o.dy = Expr.num(pos(last).y - pos(first).y); o.mode = "share";
    } else { o.dx = Expr.num((Math.max(...xs) - Math.min(...xs)) || 1); o.dy = "0"; }
  }
  const ptOpts = sel.points.map(id => { const p = Spec.byId(sp.points, id); return [id, id + (p.codes.length ? " " + p.codes.join(",") : "")]; });
  openDialog(tx("ui.arrayPointsLinksShapes", { n: sel.points.length, v2: sel.links.length, v3: sel.shapes.length }), b => {
    div("cf-explain", tx("ui.repeatTheSelectionSet"), b);
    const row = (label, small) => div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, b);
    const names = specNames(it), xo = { ...Spec.exprOpts(sp), allowI: true };   // i = ลำดับชุด (dx / dy เท่านั้น)
    const field = (label, small, key, expr) => {
      const rr = row(label, small), inp = document.createElement("input"); inp.value = o[key];
      inp.oninput = () => { o[key] = inp.value.trim(); if (expr){ const c = Expr.check(o[key] || "0", names, xo); inp.classList.toggle("bad", !c.ok); inp.title = c.ok ? "" : c.error; } };
      rr.appendChild(inp); return inp;
    };
    const nIn = field(tx("ui.numberOfSets"), tx("ui.inTotalIncludingThe"), "n");
    // Loop (รอบ 5b): ติ๊ก = จำนวนชุดคำนวณตอนรัน (N นิพจน์ + สูงสุด + ปัดเศษ) — สร้างเผื่อไว้ถึงสูงสุด ชุดที่ k เกิดเมื่อ k < N
    const lc = document.createElement("label"); lc.className = "check";
    lc.innerHTML = tx("ui.loopTheNumberOf");
    b.appendChild(lc);
    const lbox = div("lp-box", "", b);
    o.loop = null;
    let lf = null;
    lc.querySelector("input").onchange = e => {
      nIn.parentElement.hidden = e.target.checked; lbox.hidden = !e.target.checked;
      if (e.target.checked){ if (!o.loop) o.loop = { n: o.n, nMax: Spec.LOOP_DEFAULT }; if (!lf) lf = loopFields(lbox, it, o.loop, cur => { o.loop = cur; }); }
      else o.loop = null;
    };
    lbox.hidden = true;
    field("dx", tx("ui.outwardRightSideRight"), "dx", true);
    field("dy", tx("ui.upExpressionParameterAllowed"), "dy", true);
    const sel_ = (label, small, key, opts) => {
      const s = document.createElement("select"); s.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(""); s.value = o[key];
      s.onchange = () => { o[key] = s.value; sync(); }; row(label, small).appendChild(s); return s;
    };
    sel_(tx("ui.joinSets"), "", "mode", [["", tx("ui.notJoined")], ["share", tx("ui.shareAPointSteps")], ["link", tx("ui.joinWithALink")]]);
    const fromS = sel_(tx("ui.pointOfThePrevious"), "", "from", ptOpts), toS = sel_(tx("ui.pointOfTheNext"), "", "to", ptOpts);
    const note = div("hint", "", b);
    function sync(){
      fromS.parentElement.hidden = toS.parentElement.hidden = !o.mode;
      note.innerHTML = o.mode === "share" ? tx("ui.pointOfTheNext2", { v1: esc(o.to), v2: esc(o.from) })
                     : o.mode === "link" ? tx("ui.linkFromOfThe", { v1: esc(o.from), v2: esc(o.to) }) : tx("ui.eachSetOnIts");
    }
    sync();
    const err = div("expr-err", "", b);
    div("btns", null, b).append(
      btn(tx("fd.create"), () => {
        for (const k of ["dx", "dy"]){ const c = Expr.check(o[k] || "0", names, xo); if (!c.ok){ err.textContent = `${k}: ${c.error}`; return; } }
        const opt = { n: +o.n, dx: o.dx || "0", dy: o.dy || "0", join: o.mode ? { mode: o.mode, from: o.from, to: o.to } : null, ...(o.loop ? { loop: o.loop } : {}) };
        const test = Logic.addArray(JSON.parse(JSON.stringify(sp)), sel, opt);   // ลองบนสำเนา (Logic API)
        if (!test.ok){ err.textContent = test.error; return; }
        closeDialog();
        let g = null;
        specEdit(s => (g = Logic.addArray(s, sel, opt)), it, tx("ui.arraySets", { n: opt.n }));
        if (g && g.ok && g.id){
          setSelList(g.members.flatMap(m => m.points.map(id => ({ type: "dpt", item: it.id, id }))).concat(g.members.flatMap(m => m.links.map(id => ({ type: "dlink", item: it.id, id })))));
          flashBanner(tx("ui.arrayAddedSetsEdit", { id: g.id, v2: g.n - 1 }));
        }
      }),
      btn(tx("common.cancel"), cancelDialog));
  });
}
// Properties: กลุ่ม Array ของ object ที่เลือก — แก้ dx / dy (ขยับทั้งแถว) / N / วิธีต่อชุด (สร้างใหม่) / เลิกเป็น array
function propsArray(box, it, g, s){
  const sp = it.spec;
  const gr = group(box, `Array ${g.id}`, canEdit(it) ? { label: tx("ui.ungroupArray"), title: tx("ui.ungroupEveryObjectStays"),
    cmd: () => { const r = specEdit(s => Logic.removeArray(s, g.id), it, tx("ui.ungroupArray2", { id: g.id })); if (r && r.ok && r.warnings.length) flashBanner(r.warnings[0]); renderProps(true); } } : null);
  const src = g.source;
  const dr = drawRes[it.id], nNow = dr && dr.logic && dr.logic.loops ? dr.logic.loops[g.id] : undefined;
  kv(gr, [[tx("ui.original"), [src.points.join(", "), src.links.join(", "), src.shapes.join(", ")].filter(Boolean).join(" · ")],
          [tx("ui.joinSets"), !g.join ? tx("ui.notJoined") : g.join.mode === "share" ? tx("ui.sharedPointOfThe", { to: g.join.to, from: g.join.from }) : `link ${g.join.from} → ${g.join.to}`],
          ...(g.loop ? [[tx("ui.now"), nNow == null ? "—" : tx("ui.ofSetsMade", { nNow, nMax: g.loop.nMax })]] : [])]);
  // Loop (รอบ 5b): เปิด / ปิด · N / สูงสุด / ปัดเศษ — ผ่าน Logic API (แก้ N = สด · สูงสุด = สร้างสมาชิกใหม่)
  const lc = document.createElement("label"); lc.className = "check";
  lc.innerHTML = tx("ui.loopTheNumberOf2", { v1: g.loop ? " checked" : "", v2: canEdit(it) ? "" : " disabled" });
  gr.appendChild(lc);
  lc.querySelector("input").onchange = e => {
    const r = e.target.checked
      ? specEdit(s => Logic.setArrayLoop(s, g.id, { n: String(g.n), nMax: Math.max(g.n, Spec.LOOP_DEFAULT) }, { codeParams: codeParamsOf(it) }), it, tx("ui.becomesALoop", { id: g.id }))
      : specEdit(s => Logic.setArrayLoop(s, g.id, null), it, tx("ui.isNoLongerA", { id: g.id, n: g.n }));
    if (!r || !r.ok) e.target.checked = !e.target.checked;
    renderProps(true);
  };
  if (g.loop){
    const lb = div("lp-box", "", gr);
    loopFields(lb, it, g.loop, (cur, what) => {
      if (what === "n"){ const c = Expr.check(cur.n || "", specNames(it), { ...Spec.exprOpts(sp), want: "num" }); if (c.ok) liveEdit(it, () => Logic.updateArray(it.spec, g.id, { n: cur.n })); }
      else { const r = specEdit(s => Logic.updateArray(s, g.id, what === "nMax" ? { nMax: cur.nMax } : { nRound: cur.nRound || "" }), it, `${g.id} ${what === "nMax" ? tx("ui.max", { nMax: cur.nMax }) : tx("ui.roundN")}`); if (what === "nMax") renderProps(true); }
    });
  }
  const row = div("row", tx("ui.numberOfSetsIncluding2"), gr);
  if (g.loop) row.hidden = true;
  const n = document.createElement("input"); n.type = "number"; n.min = 2; n.max = 200; n.step = 1; n.value = g.n; n.disabled = !canEdit(it);
  n.onchange = () => {
    const v = Math.round(+n.value);
    if (!(v >= 2 && v <= 200)){ n.value = g.n; return flashBanner(tx("ui.theNumberOfSets2")); }
    const test = Spec.rebuildArray(JSON.parse(JSON.stringify(sp)), JSON.parse(JSON.stringify(g)), { n: v });
    if (test.block.length){ n.value = g.n; return alert(tx("ui.theNumberOfSets3", { id: g.id, v2: test.block.join(", ") })); }
    specEdit(s => Logic.rebuildArray(s, g.id, { n: v }), it, tx("ui.numberOfSets2", { id: g.id, v }));
    renderProps(true);
  };
  row.appendChild(n);
  for (const k of ["dx", "dy"]){
    const inp = exprRow(gr, it, k, k === "dx" ? tx("ui.outwardEverySetI") : tx("ui.upEverySetI"), g[k], v => Logic.updateArray(it.spec, g.id, { [k]: v }), { allowI: true });
    if (canEdit(it)){
      const b = btn("+", () => {
        const name = newParamFromValue(it, inp.value.trim() || g[k], k === "dx" ? "StepX" : "StepY");
        if (name){ specEdit(s => Logic.updateArray(s, g.id, { [k]: name }), it, tx("ui.usesParameter", { id: g.id, name })); renderProps(true); }
      }, false, tx("ui.makeANewParameter"));
      b.classList.add("par-btn"); inp.parentElement.appendChild(b);
    }
  }
  // จุดของชุดต้นฉบับ: สร้างจุด "ชุดสุดท้าย" (lastOf) — ต่อของหลัง Array ที่นี่ (ชุดกลางอาจไม่เกิดถ้า N น้อย)
  if (canEdit(it) && s && s.type === "dpt" && src.points.includes(s.id)){
    const have = sp.points.filter(p => p.def.type === "lastOf" && p.def.array === g.id && p.def.point === s.id).map(p => p.id);
    div("btns", null, gr).append(btn(tx("ui.makeTheLastSet", { id: s.id }), () => {
      const r = specEdit(x => Logic.addLastOf(x, g.id, s.id), it, tx("ui.makeTheLastSet2", { id: s.id, v2: g.id }));
      if (r && r.ok){ setSelList([{ type: "dpt", item: it.id, id: r.result }]); flashBanner(tx("ui.ofTheLastSet", { result: r.result, id: s.id, v3: g.id })); }
    }, false, tx("ui.auxiliaryPointThatFollows")));
    if (have.length) div("hint", tx("ui.existsAlready", { v1: have.join(", ") }), gr);
  }
  if (canEdit(it)) div("btns", null, gr).append(btn(tx("ui.selectTheWholeArray"), () => {
    const all = [src, ...g.members];
    setSelList(all.flatMap(m => m.points.map(id => ({ type: "dpt", item: it.id, id })).concat(m.links.map(id => ({ type: "dlink", item: it.id, id })), m.shapes.map(id => ({ type: "dshape", item: it.id, id })))));
  }));
  div("hint", tx("ui.aPointOfSet"), gr);
}
// Clipped Surface Link (รอบ 4c): หน้าต่างหลังคลิกจุดเริ่ม / จุดปลาย / เส้นอ้างอิง (refLink = null = ใช้ระดับคงที่)
function openClip(it, from, to, refLink){
  const sp = it.spec;
  const refs = sp.links.filter(o => o.points && !o.type).map(o => [o.id, tx("ui.line", { id: o.id, v2: o.points.join("–"), v3: Spec.isAux(o) ? " aux" : "" })]);
  const o = { ref: refLink || "", level: "0", side: "below", codes: "", codesGround: "", codesLine: "", target: (sp.targets[0] || {}).name || "TargetSurface" };
  openDialog(`Clipped Surface Link: ${from} → ${to}`, b => {
    div("cf-explain", tx("ui.fromToAlongThe", { v1: esc(from), v2: esc(to) }), b);
    const row = (label, small) => div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, b);
    const sel = (label, small, key, opts, after) => {
      const s = document.createElement("select"); s.innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(""); s.value = o[key];
      s.onchange = () => { o[key] = s.value; if (after) after(); }; row(label, small).appendChild(s); return s;
    };
    const field = (label, small, key, ph) => {
      const r = row(label, small), inp = document.createElement("input"); inp.value = o[key]; if (ph) inp.placeholder = ph;
      inp.oninput = () => { o[key] = inp.value.trim(); }; r.appendChild(inp); return inp;
    };
    sel(tx("ui.but"), "", "side", [["below", tx("ui.notAbove")], ["above", tx("ui.notBelow")]]);
    let lvRow;
    sel(tx("ui.referenceLine"), tx("ui.extendsBothWays"), "ref", [["", tx("ui.fixedElevation2")], ...refs], () => { lvRow.hidden = !!o.ref; });
    const lv = field(tx("ui.elevation2"), tx("ui.fromOriginEG"), "level"); lvRow = lv.parentElement; lvRow.hidden = !!o.ref;
    if (sp.targets.length > 1) sel("Target surface", "", "target", sp.targets.map(t => [t.name, t.displayName || t.name]));
    field(tx("ui.codeOfEveryPart"), tx("ui.separatedBy"), "codes", tx("ui.eGDatum"));
    field(tx("ui.codeOfTheSurface"), tx("ui.separatedBy"), "codesGround", tx("ui.eGTraponsurface"));
    field(tx("ui.codeOfTheParts"), tx("ui.separatedBy"), "codesLine", tx("ui.eGTrapbase"));
    const err = div("expr-err", "", b);
    div("hint", tx("ui.inCivil3dSeveral"), b);
    div("btns", null, b).append(
      btn(tx("fd.create"), () => {
        if (!o.ref){ const c = Expr.check(o.level || "", specNames(it), Spec.exprOpts(sp)); if (!o.level || !c.ok){ err.textContent = tx("ui.elevation3", { v1: c.error || tx("ui.enterTheElevation") }); return; } }
        closeDialog();
        const list = s => s.split(",").map(x => x.trim()).filter(Boolean);
        const opt = { ...(o.ref ? { refLink: o.ref } : { refLevel: o.level }), side: o.side, codes: list(o.codes), codesGround: list(o.codesGround), codesLine: list(o.codesLine), target: o.target };
        let res = null;
        specEdit(s => { res = Logic.addFollowClipped(s, from, to, opt); if (res.ok && res.link) state.sel = { type:"dlink", item: it.id, id: res.link }; }, it, `Clipped Surface Link ${from} → ${to}`);
        if (res && res.error) return flashBanner(res.error);
        if (res) flashBanner(tx("ui.clippedSurfaceLinkDrag", { link: res.link }));
      }),
      btn(tx("common.cancel"), cancelDialog));
  });
}
// Extend to Surface (รอบ 4c): หน้าต่างเล็กหลังคลิก link ใกล้ปลายที่จะต่อ
function openExtend(it, id, end){
  const sp = it.spec, l = Spec.byId(sp.links, id);
  if (!l || !l.points) return;
  const along = l.points.find(p => p !== end);
  const others = sp.links.filter(o => o !== l && Spec.linkEnds(o).includes(end) && !Spec.isArc(o) && (!Spec.isAux(l) || Spec.isAux(o))).map(o => o.id);
  const o = { codes: l.codes.join(", "), pointCodes: "", maxDistance: "50", rewire: true, target: (sp.targets[0] || {}).name || "TargetSurface" };
  openDialog(tx("ui.extendToSurfaceEnd", { end, id }), b => {
    div("cf-explain", tx("ui.ifEndFloatsAbove", { v1: esc(end), v2: esc(along), v3: esc(end) }), b);
    const field = (label, small, key) => {
      const row = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, b);
      const inp = document.createElement("input"); inp.value = o[key]; inp.dataset.k = key;
      inp.oninput = () => { o[key] = inp.value.trim(); };
      row.appendChild(inp); return inp;
    };
    if (sp.targets.length > 1){
      const row = div("row", `<label>Target surface</label>`, b), s = document.createElement("select");
      s.innerHTML = sp.targets.map(t => `<option value="${esc(t.name)}">${esc(t.displayName || t.name)}</option>`).join(""); s.value = o.target;
      s.onchange = () => { o.target = s.value; }; row.appendChild(s);
    }
    field(tx("ui.codeOfTheExtension"), tx("ui.separatedByNormallyThe"), "codes");
    field(tx("ui.codeOfTheSurface2"), tx("ui.separatedBy"), "pointCodes");
    field(tx("ui.noSurfaceWithin"), tx("ui.horizontalDistanceMBeyond"), "maxDistance");
    if (others.length){
      const pc = document.createElement("label"); pc.className = "check";
      pc.innerHTML = tx("ui.otherLinesJoinedAt", { v1: esc(end), v2: esc(others.join(", ")), v3: esc(end) });
      pc.querySelector("input").onchange = e => { o.rewire = e.target.checked; };
      b.appendChild(pc);
    }
    const err = div("expr-err", "", b);
    div("hint", tx("ui.makesAPointDown", { v1: esc(end) })
              + tx("ui.shapesThatUseGet", { v1: esc(id) }), b);
    div("btns", null, b).append(
      btn(tx("fd.create"), () => {
        const chk = Expr.check(o.maxDistance || "50", specNames(it), Spec.exprOpts(sp));
        if (!chk.ok){ err.textContent = tx("ui.noSurfaceWithin2", { error: chk.error }); return; }
        closeDialog();
        const list = s => s.split(",").map(x => x.trim()).filter(Boolean);
        const opt = { codes: list(o.codes), pointCodes: list(o.pointCodes), maxDistance: o.maxDistance || "50", rewire: o.rewire, target: o.target };
        let res = null;
        specEdit(s => { res = Logic.addExtendToGround(s, id, end, opt); if (res.ok && res.point) state.sel = { type:"dpt", item: it.id, id: res.point }; }, it, tx("ui.extendToSurfaceAt", { id, end }));
        if (res && res.error) return flashBanner(res.error);
        if (res) flashBanner(tx("ui.extendToSurfaceExtension", { point: res.point, link: res.link, tip: res.tip }) + (res.rewired.length ? tx("ui.nowJoinedAtThe", { v1: res.rewired.join(", ") }) : "") + tx("ui.dragTheSurfaceUp"));
      }),
      btn(tx("common.cancel"), cancelDialog));
  });
}
// firstOf: จุดแรกในรายการที่เกิด (ต่อเรขาคณิตหลังกิ่ง เช่น ปลายลาดตัด / ปลายลาดถม)
function firstOfRow(g, it, p, others){
  const row = div("row", tx("ui.pointsInOrderSeparated"), g);
  const inp = document.createElement("input"); inp.type = "text"; inp.value = (p.def.points || []).join(", "); inp.disabled = !canEdit(it);
  const err = div("expr-err", "", g), ok = new Set(others.map(o => o.id));
  inp.onchange = () => {
    const ids = inp.value.split(",").map(x => x.trim()).filter(Boolean), bad = ids.filter(x => !ok.has(x));
    err.textContent = bad.length ? tx("ui.missingPointCircularReference", { v1: bad.join(", ") }) : !ids.length ? tx("ui.enterAtLeast1") : "";
    if (!bad.length && ids.length){ specEdit(() => { p.def.points = ids; }, it, tx("ui.editTheListOf", { id: p.id })); renderProps(true); }
  };
  row.appendChild(inp);
}

// ---------------- Auxiliary (ช่วยสร้าง) ----------------
// point / link ที่สั่ง: คลิกขวาบนชิ้นที่อยู่ในชุดที่เลือก = ทั้งชุด · ไม่งั้น = ชิ้นนั้น (shape ไม่นับ)
function auxTargets(it, extra){
  const sel = pickedList().filter(o => o.item === it.id && (o.type === "dpt" || o.type === "dlink"));
  return extra && !sel.some(o => o.type === extra.type && o.id === extra.id) ? [{ type: extra.type, item: it.id, id: extra.id }] : sel;
}
function auxMenuItem(it, extra, disabled){
  const objs = auxTargets(it, extra), on = !objs.every(o => Spec.isAux(specObj(it, o)));
  return { label: (on ? tx("ui.makeAuxiliary") : tx("ui.makeReal2")) + (objs.length > 1 ? tx("ui.objects", { n: objs.length }) : ""),
           cmd: () => setAux(it, objs, on), disabled: disabled || !objs.length, note: "X" };
}
// X นอกคำสั่ง: สลับ Auxiliary ของชุดที่เลือก (มีของจริงปน = ทำเป็น aux ทั้งหมด · aux ทั้งหมด = ทำเป็นของจริง)
function toggleAuxSel(){
  const it = editItem(); if (!it || !it.spec) return;
  const objs = auxTargets(it, null);
  if (!objs.length) return flashBanner(pickedList().length ? tx("ui.auxiliaryWorksOnPoints") : tx("ui.selectPointsLinksFirst"));
  const on = !objs.every(o => Spec.isAux(specObj(it, o)));
  if (setAux(it, objs, on)) flashBanner(tx("ui.ctrlZUndoesIt", { v1: on ? tx("ui.makeAuxiliary") : tx("ui.makeReal2"), v2: objs.map(o => o.id).join(", ") }));
}
function auxCheck(g, it, ref, obj, note){
  const cl = document.createElement("label"); cl.className = "check";
  cl.innerHTML = tx("ui.auxiliaryConstruction", { v1: Spec.isAux(obj) ? " checked" : "", v2: esc(note) });
  const cb = cl.querySelector("input");
  cb.disabled = !canEdit(it);
  cb.onchange = () => { if (!setAux(it, [ref], cb.checked)) cb.checked = !cb.checked; };
  g.appendChild(cl);
}
// สลับ Auxiliary ของ point / link หลายชิ้นพร้อมกัน (Undo ก้อนเดียว) — คืน false ถ้าผู้ใช้ยกเลิก
//   ทำจุดเป็น aux แต่มี link จริงใช้อยู่ = ถาม "ทำ link พวกนี้เป็น Auxiliary ด้วย" / ยกเลิก
//   ทำ link เป็น aux แต่อยู่ใน shape = ถาม "เอา link ออกจาก shape" (shape อาจไม่ปิด = เตือน) / ยกเลิก
//   ทำเป็นของจริง = ทำได้เลย (link จริงที่ปลายเป็นจุด aux จะขึ้นเตือน + quick fix)
function setAux(it, objs, on){
  const sp = it.spec;
  // ทำ link เป็นของจริงแต่ปลายยังเป็นจุด aux = ถามว่าจะทำจุดปลายเป็นจุดจริงด้วยไหม (Cancel = เฉพาะ link → ขึ้นเตือน + quick fix)
  if (!on){
    const P = new Set(objs.filter(o => o.type === "dpt").map(o => o.id));
    const ends = [...new Set(objs.filter(o => o.type === "dlink").flatMap(o => Spec.linkEnds(Spec.byId(sp.links, o.id))))]
      .filter(id => !P.has(id) && Spec.auxEnd(sp, id));          // ปลายจริง (firstOf aux) ที่จุดในรายการเป็นจุดจริง = ต่อได้อยู่แล้ว
    if (ends.length && confirm(tx("ui.theEndsOfThe", { v1: ends.join(", ") })))
      objs = objs.concat(ends.map(id => ({ type: "dpt", item: it.id, id })));
  }
  const pl = Spec.auxPlan(sp, objs, on);
  if (pl.hitLinks.length){
    const hit = pl.hitLinks.map(id => Spec.byId(sp.links, id)), pts = pl.points.filter(id => hit.some(l => Spec.linkEnds(l).includes(id)));
    if (!confirm(tx("ui.isAnEndOf", { v1: pts.join(", "), v2: pl.hitLinks.join(", ") }))) return false;
  }
  if (pl.shapes.length){
    const ls = pl.links.filter(id => sp.shapes.some(s => pl.shapes.includes(s.id) && s.links.includes(id)));
    if (!confirm(tx("ui.isInShapeA", { v1: ls.join(", "), v2: pl.shapes.join(", ") }))) return false;
  }
  const n = pl.points.length + pl.links.length, what = n === 1 ? pl.points.concat(pl.links)[0] : `${n} objects`;
  specEdit(s => Spec.applyAux(s, pl, on), it, on ? tx("ui.makeAuxiliary2", { what }) : tx("ui.makeReal3", { what }));
  renderProps(true);
  return true;
}

// ---------------- ตาราง Parameter แบบ SAC ----------------
// ชื่อ, ชนิด, default, display name, ต้องมากกว่า 0 / ขั้นต่ำ / ขั้นสูง (≤ 0 = error + default · นอกขอบเขต = ใช้ค่าขอบแทน + เตือน)
function propsParamTable(box, it){
  const sp = it.spec, ed_ = canEdit(it);
  const g = group(box, tx("ui.parametersOfTheDrawing"), ed_ ? { label:"+ parameter", cmd: () => addSpecParam(it) } : null);
  if (sp.imported) div("hint", tx("ui.parametersOfTheOriginal"), g);
  if (!sp.params.length){ div("empty", tx("ui.noneYet"), g); return; }
  // การ์ดละ 1 parameter: [ชื่อ][ชนิด][×] / default · min · max / display name
  for (const p of sp.params){
    const card = div("pcard", null, g), isSide = !!(sp.side && sp.side.param === p.name);
    const r1 = div("pc1", null, card), r2 = div("pc3", null, card), r3 = div("pc1", null, card);
    const txt = (parent, label, v, on, cls) => {
      const l = document.createElement("label"); l.textContent = label;
      const i = document.createElement("input"); i.type = "text"; i.value = v ?? ""; i.disabled = !ed_; if (cls) i.className = cls;
      i.onchange = () => on(i.value.trim(), i);
      l.appendChild(i); parent.appendChild(l); return i;
    };
    txt(r1, tx("host.name"), p.name, (v, i) => renameSpecParam(it, p, v) || (i.value = p.name), "mono");
    const kl = document.createElement("label"); kl.textContent = tx("annot.kind");
    const k = document.createElement("select"); k.disabled = !ed_ || isSide;
    k.innerHTML = '<option value="double">double</option><option value="long">long</option>'; k.value = p.kind;
    k.onchange = () => specEdit(() => { p.kind = k.value; if (k.value === "long") p.default = Math.round(+p.default || 0); else delete p.options; }, it);
    kl.appendChild(k); r1.appendChild(kl);
    const x = document.createElement("button"); x.textContent = "×"; x.title = isSide ? tx("ui.theSideParameterFlips") : tx("ui.deleteParameter"); x.disabled = !ed_ || isSide;
    x.onclick = () => {
      const used = usesParam(sp, p.name);
      if (used.length && !confirm(tx("ui.isUsedInDeleting", { name: p.name, v2: used.join(", ") }))) return;
      specEdit(() => { sp.params = sp.params.filter(o => o !== p); }, it);
    };
    r1.appendChild(x);
    // ชนิดค่า (รอบ 4e): Number / Slope (1:x) / Length (m) / Percent (%) — ค่าที่เก็บเป็นตัวเลขเดิม แค่แสดง / เตือนต่างกัน
    const ul = document.createElement("label"); ul.textContent = tx("ui.valueType");
    const us = document.createElement("select"); us.disabled = !ed_ || isSide;
    us.innerHTML = Object.entries(Spec.UNITS).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""); us.value = Spec.unitOf(p);
    us.onchange = () => specEdit(s => Logic.setParamUnit(s, p.name, us.value), it, tx("ui.valueType2", { name: p.name, v2: Spec.UNITS[us.value] }));
    ul.appendChild(us);
    const r0 = div("pc1", null, card); r0.appendChild(ul);
    card.insertBefore(r0, r2);
    const unit = Spec.unitOf(p), show = v => v == null ? "" : Spec.fmtUnit(unit, v);
    const num = (label, v, on) => txt(r2, label, show(v), (s, i) => {
      const n = Spec.parseUnitValue(unit, s);
      if (n === null) return on(null);
      if (isNaN(n)){ alert(unit === "slope" ? tx("ui.enterItAs1") : tx("ui.enterANumber")); i.value = show(v); return; }
      on(n);
    }, "mono");
    num("default", p.default, n => specEdit(() => { p.default = n ?? 0; }, it));
    const bound = (k, label) => num(label, p[k], n => { const r = specEdit(s => Logic.setParamBounds(s, p.name, { [k]: n }), it); if (r && !r.ok) renderProps(true); });
    bound("min", tx("ui.min")).placeholder = tx("ui.noLimit");
    bound("max", tx("ui.max2")).placeholder = tx("ui.noLimit");
    if (unit === "slope") card.insertBefore(div("hint",tx("ui.1X1Vertical"), card), r3);
    txt(r3, "display name", p.displayName, v => specEdit(() => { p.displayName = v || p.name; }, it));
    // Round 7: description + options for the .atc (Civil 3D Subassembly Properties) — Logic API setParamInfo
    const r5 = div("pc1", null, card);
    const di = txt(r5, tx("ui.description"), p.description, v => {
      const r = specEdit(s => Logic.setParamInfo(s, p.name, { description: v }), it, tx("ui.description2", { name: p.name }));
      if (r && !r.ok) renderProps(true);          // specEdit shows the error
    });
    di.placeholder = tx("ui.shownInCivil3d");
    if (p.kind === "long"){
      const r6 = div("pc1", null, card), def = Spec.paramOptions(sp, p);
      const oi = txt(r6, tx("ui.options"), p.options && p.options.length ? Spec.optionsText(p.options) : "", v => {
        const o = Spec.parseOptions(v);
        if (!o.ok){ alert(o.error); oi.value = p.options ? Spec.optionsText(p.options) : ""; return; }
        const r = specEdit(s => Logic.setParamInfo(s, p.name, { options: o.options }), it, tx("ui.options2", { name: p.name }));
        if (r && !r.ok) renderProps(true);
        else if (r && r.warnings) flashBanner(r.warnings.join(" · "));
      }, "mono");
      oi.placeholder = def && !(p.options && p.options.length) ? Spec.optionsText(def) + tx("ui.default") : tx("ui.eG0Right");
    }
    // ต้องมากกว่า 0: ≤ 0 = error + ใช้ default (แบบ base / body_rock-pitching.cs) — Side ใช้ 0 = Right จึงตั้งไม่ได้
    const r4 = div("pc1", null, card), cl = document.createElement("label"); cl.className = "check";
    cl.innerHTML = tx("ui.mustBeMoreThan", { v1: p.positive ? " checked" : "" });
    const cb = cl.querySelector("input"); cb.disabled = !ed_ || isSide;
    cb.onchange = () => specEdit(s => Logic.setParamBounds(s, p.name, { positive: cb.checked }), it);
    r4.appendChild(cl);
    const bad = Spec.paramBoundsIssue(p);
    if (bad) div("expr-err", "⚠ " + esc(bad), card);
  }
  if (sp.side) div("hint", tx("ui.1LeftFlipsEverything", { param: sp.side.param }), g);
}
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
// ชื่อที่โค้ดที่สร้างใช้เอง (ตรงกับ CodeGenerator.Reserved ฝั่ง server)
const RESERVED = Logic.RESERVED;   // รายการเดียวกับ Logic API (logicops.js — ตรงกับ CodeGenerator.Reserved)
function addSpecParam(it){
  const names = specNames(it);
  let i = 1; while (names.includes("Param" + i)) i++;
  specEdit(s => { s.params.push({ name: "Param" + i, kind: "double", default: 1, displayName: "Param" + i, min: null, max: null }); }, it);
}
// สร้าง parameter ใหม่จากค่าในช่องพิมพ์ (แบบ SAC): default = ค่าของช่องนั้นตอนนี้ · คืนชื่อ (ให้ช่องใช้ชื่อแทน) · ค่าผิด = null
function newParamFromValue(it, value, base){
  const r = drawRes[it.id], env = r && r.env ? r.env : {};
  let v;
  try{ v = Expr.value(String(value).trim() || "0", env); }catch(e){ flashBanner(tx("ui.theParameterCannotBe", { message: e.message })); return null; }
  const names = specNames(it);
  let name = base, i = 2; while (names.includes(name) || RESERVED.has(name)) name = base + i++;
  specEdit(s => { s.params.push({ name, kind: "double", default: +Expr.num(v), displayName: name, min: null, max: null }); }, it, tx("ui.addParameter", { name }));
  return name;
}
// object ที่ใช้ parameter นี้ในนิพจน์
function usesParam(sp, name){
  const out = [];
  for (const s of Spec.exprSlots(sp)){
    const r = Expr.check(String(s.obj[s.key]).replace(/^(-?)1:/, "$11/"), []);
    if (r.ast && Expr.vars(r.ast).has(name) && !out.includes(s.id)) out.push(s.id);
  }
  return out;
}
function renameSpecParam(it, p, v){
  if (v === p.name) return true;
  if (!IDENT.test(v)){ alert(tx("ui.aParameterNameMust")); return false; }
  if (RESERVED.has(v) || /^([PpLlSsBbDd]\d+|surface\d+)$/.test(v)){ alert(tx("ui.cannotBeUsedAs", { v })); return false; }
  if (Expr.KEYWORDS.has(v.toLowerCase())){ alert(tx("ui.cannotBeUsedAs2", { v })); return false; }
  if (specNames(it).includes(v) || Expr.FUNCS[v.toLowerCase()]){ alert(tx("ui.theNameExistsAlready", { v })); return false; }
  const old = p.name;
  // Logic API (round 10 M3 review): expressions, Side, display name, dimension labels and {…} in notes follow the rename.
  // The item's own parameter values (workspace data, not the spec) follow in the same Undo step.
  const r = specEdit(sp => {
    const x = Logic.editParam(sp, old, { name: v }, { codeParams: codeParamsOf(it) });
    if (x.ok && it.params && old in it.params){ it.params[v] = it.params[old]; delete it.params[old]; }
    return x;
  }, it, tx("ui.rename", { old, v }));
  return !!(r && r.ok);
}

// ---------------- แถบผลลัพธ์ (Messages / Log / Points) ----------------
function renderDock(){
  const it = selItem(), rr = it ? asmRes[it.id] : null;
  // each result palette (Messages / Log / Points / Logic / AI) says which subassembly it shows
  for (const e of document.querySelectorAll(".dock-of")) e.textContent = it ? itemLabel(it) : tx("ui.selectASubassemblyTo");

  const iss = $("issues"), tb = $("pt-table"), log = $("log");
  iss.innerHTML = ""; tb.innerHTML = "";
  let ne = 0, nw = 0, ni = 0;
  if (!it){ iss.innerHTML = tx("ui.selectASubassemblyIn"); log.innerHTML = ""; }
  else {
    // ข้อความเดียวกันขึ้นบรรทัดเดียว (ซ้ำ = ×n) · ℹ (รอบ 5b) = แจ้งให้ทราบ (ใช้ค่าเริ่มต้น — เว็บเท่านั้น) · ข้อความของ Array (Loop) คลิก = เลือก Array นั้น
    const seen = new Map();
    const add = (cls, text) => {
      const key = cls + "|" + text, prev = seen.get(key);
      if (prev){ prev.n++; prev.el.querySelector(".x").textContent = ` ×${prev.n}`; return; }
      const d = div(cls, null, iss); d.textContent = (cls === "i" ? "ℹ " : "") + text;
      const x = document.createElement("span"); x.className = "x"; d.appendChild(x);
      seen.set(key, { n: 1, el: d });
      const m = /Array (A\d+):/.exec(text), g = m && it.spec && (it.spec.arrays || []).find(a => a.id === m[1]);
      if (g){ d.classList.add("link"); d.title = tx("ui.clickSelectTheWhole", { id: g.id }); d.onclick = () => selectArray(it, g); }
      cls === "e" ? ne++ : cls === "i" ? ni++ : nw++;
    };
    if (rr && rr.attachState === "lost") add("w", tx("ui.attachPoint2", { attachNote: rr.attachNote }));
    if (result){
      for (const i of result.issues) add(i.level === "Severe" ? "e" : "w", `${i.level} · ${i.error} — ${i.message ?? ""}`);
      if (result.exception) add("e", `${result.exception.type} — ${result.exception.message}`);
    }
    // ส่วนที่วาด: มีผลรันโค้ดที่สร้างแล้ว ข้อความเตือนมาจากโค้ด C# (result.issues) ไม่ต้องซ้ำจาก JS
    if (drawRes[it.id] && !(rr && rr.generated && rr.result)) for (const i of drawRes[it.id].issues) if (i.level !== "i") add(i.level === "e" ? "e" : "w", tx("ui.drawing", { msg: i.msg }));
    // ℹ มีแต่ในเว็บ (โค้ด C# ไม่ส่งไป Civil 3D) → แสดงเสมอ
    if (drawRes[it.id]) for (const i of drawRes[it.id].issues) if (i.level === "i") add("i", i.msg);
    const mis = it.spec ? csharpMismatch(it) : null;
    if (mis) add("e", tx("ui.theDrawingJsDoes") + mis);
    if (it.specEdited) add("w", tx("ui.theSaDrawingBlock"));
    if (resp && !resp.ok) add("e", resp.stage === "compile" ? tx("ui.compileFailedErrorsSee", { v1: resp.diagnostics.filter(d => d.severity === "Error").length }) : (resp.message || tx("ui.error")));
    for (const w of (resp && resp.ok ? resp.warnings : []) || []) add("w", tx("ui.compilerLine", { id: w.id, line: w.line, message: w.message }));
    if (!iss.children.length) iss.innerHTML = tx("ui.noErrorsWarnings");
    log.textContent = result && result.log.length ? result.log.join("\n") : "";
    if (!log.textContent) log.innerHTML = tx("ui.noOutputFromConsole");
    if (result && !(rr && rr.generated)) result.points.forEach((p, i) => {
      const row = document.createElement("tr");
      if (i === hoverPt || isSel("pt", it.id, i)) row.className = "hl";
      row.innerHTML = `<td>${i}</td><td>${esc(p.codes.join(", ")) || "—"}</td><td class="n">${f3(p.x)}</td><td class="n">${f3(p.y)}</td>`;
      row.onmouseenter = () => { hoverPt = i; render(); };
      row.onmouseleave = () => { hoverPt = -1; render(); };
      row.onclick = () => setSel({ type:"pt", item: it.id, i });
      tb.appendChild(row);
    });
    const dr = drawRes[it.id];
    if (dr) for (const p of it.spec.points){
      const q = dr.pts[p.id], row = document.createElement("tr");
      if (isSel("dpt", it.id, p.id)) row.className = "hl";
      row.innerHTML = `<td>${p.id}</td><td>${esc(p.codes.join(", ")) || "—"}</td>` + (q && !q.err ? `<td class="n">${f3(q.x)}</td><td class="n">${f3(q.y)}</td>` : tx("ui.notFound"));
      row.onclick = () => setSel({ type:"dpt", item: it.id, id: p.id });
      tb.appendChild(row);
    }
  }
  // project-level messages (cross-item annotations removed with an item / point, js/annot.js): shown whatever is selected; click = dismiss
  for (const m of [...projMsgs].reverse()){
    const d = document.createElement("div"); d.className = "w link"; d.textContent = "project · " + m; d.title = tx("ui.clickCloseThisMessage");
    d.onclick = () => { projMsgs.splice(projMsgs.indexOf(m), 1); renderDock(); };
    const e = iss.querySelector(".empty"); if (e) e.remove();
    iss.insertBefore(d, iss.firstChild); nw++;
  }
  const nm = $("n-msg");
  nm.textContent = ne + nw ? String(ne + nw) : ""; nm.className = "badge" + (ne ? " e" : nw ? " w" : "");
  const nf = $("n-info"); if (nf){ nf.textContent = ni ? "ℹ" + ni : ""; nf.title = ni ? tx("ui.notesForYourInformation", { ni }) : ""; }
  $("n-log").textContent = result && result.log.length ? String(result.log.length) : "";
  const npt = (result && !(rr && rr.generated) ? result.points.length : 0) + (it && it.spec ? it.spec.points.length : 0);
  $("n-pts").textContent = npt ? String(npt) : "";
  renderLogic();
}
// ---------------- แผง Logic (แท็บในแถบผลลัพธ์ — รอบ 4 M4) ----------------
// เงื่อนไข (ค่าตอนนี้อัปเดตสดตอนลากผิวดิน / แก้ parameter), ต้นไม้ decision → กิ่ง (จำนวน object, คลิก = เลือก), scenario ที่ทดสอบแต่ละกิ่ง
const logicItem = () => { const it = editItem() || selItem(); return it && it.spec ? it : null; };
function lgChip(e, v, kind){
  if (kind === "br"){ e.textContent = v ? tx("ui.made") : tx("ui.notMade"); e.className = "lg-val " + (v ? "t" : "f"); return; }
  const t = v === null || v === undefined ? tx("ui.unknown") : typeof v === "boolean" ? (v ? tx("ui.true") : tx("ui.false")) : Expr.num(v);
  e.textContent = t; e.className = "lg-val " + (v === null || v === undefined ? "u" : v === false ? "f" : "t");
}
// ค่าในแผง Logic ตามผลคำนวณล่าสุด (เรียกจาก render ทุกครั้ง — ไม่สร้าง DOM ใหม่ ช่องที่พิมพ์อยู่ไม่หลุด)
function updateLogicLive(){
  if (!palShown("logic")) return;
  const box = $("logic-pane"), it = logicItem(), r = it && drawRes[it.id];
  if (!box || !r || !r.logic) return;
  const pre = box.querySelector("#lg-text"); if (pre) pre.textContent = Logic.toText(it.spec, r);   // มุมมองข้อความ: ค่าตอนนี้สด
  for (const e of box.querySelectorAll("[data-cond]")) lgChip(e, r.logic.conds[e.dataset.cond]);
  for (const e of box.querySelectorAll("[data-dec]")) lgChip(e, r.logic.decisions[e.dataset.dec]);
  for (const e of box.querySelectorAll("[data-br]")){ const on = !!r.logic.branches[e.dataset.br]; lgChip(e, on, "br"); const row = e.closest(".lg-br"); if (row) row.classList.toggle("off", !on); }
}
// branches in scenario s (the current spec of it with the scenario's ground / values / mode); round 8 format
function scenarioEval(s, it){
  if (!it || !it.spec) return null;
  const o = itemOrigin(it), c = specCtx(it, o);
  Object.assign(c, scenarioCtxOf(s, it, o));
  try{ return Spec.evaluate(it.spec, c); }
  catch{ return null; }
}
function scenarioBranches(s, it){
  const r = scenarioEval(s, it);
  return r ? new Set(Object.keys(r.logic.branches).filter(k => r.logic.branches[k])) : null;
}
// Loop (รอบ 5b): N ของแต่ละ Loop ใน scenario นี้ { A1: 3 } (null = ไม่มี Loop / หาไม่ได้)
function scenarioLoops(s, it){
  if (!(it.spec.arrays || []).some(g => g.loop)) return null;
  const r = scenarioEval(s, it); return r && r.logic.loops ? r.logic.loops : null;
}
function logicCoverage(it){
  const brs = ((it.spec.logic || {}).branches || []), by = {}, loops = {};
  for (const b of brs) by[b.id] = [];
  for (const g of it.spec.arrays || []) if (g.loop) loops[g.id] = { nMax: g.loop.nMax, ns: [] };
  const anyLoop = Object.keys(loops).length;
  for (const s of projScenarios()){
    const r = brs.length || anyLoop ? scenarioEval(s, it) : null; if (!r) continue;
    for (const id of Object.keys(r.logic.branches)) if (r.logic.branches[id] && by[id]) by[id].push(s.name);
    for (const id in loops) if (r.logic.loops && r.logic.loops[id] != null) loops[id].ns.push({ name: s.name, n: r.logic.loops[id] });
  }
  // ขอบของ Loop ที่ควรทดสอบ: N = 1 และ N = สูงสุด
  for (const id in loops){ const L = loops[id]; L.one = L.ns.some(x => x.n === 1); L.max = L.ns.some(x => x.n === L.nMax); }
  return { by, untested: brs.filter(b => !by[b.id].length).map(b => b.id), loops,
           loopMiss: Object.keys(loops).filter(id => !loops[id].one || !loops[id].max) };
}
// ข้อความ "ยังไม่มี scenario ที่ A1 N = 1 / N = สูงสุด (5)"
const loopMissText = (cov, id) => { const L = cov.loops[id]; return [!L.one ? "N = 1" : "", !L.max ? tx("ui.nMaximum", { nMax: L.nMax }) : ""].filter(Boolean).join(" / "); };
function renderLogic(){
  const box = $("logic-pane"), it = logicItem();
  const lg = it ? it.spec.logic || {} : {}, nC = (lg.conditions || []).length;
  $("n-logic").textContent = nC ? String(nC) : "";
  if (!palShown("logic")) return;
  // กำลังพิมพ์ในแผงอยู่: อัปเดตแค่ค่า (สร้างใหม่ตอนออกจากช่อง)
  if (box.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return updateLogicLive();
  box.innerHTML = "";
  if (!it){ box.innerHTML = tx("ui.selectASubassemblyThat"); return; }
  const sp = it.spec, ed_ = canEdit(it), r = drawRes[it.id];
  const conds = lg.conditions || [], decs = lg.decisions || [], brs = lg.branches || [];
  const cov = logicCoverage(it);

  // ---- ตาราง / ข้อความ (รอบ 5 M4) — ข้อความ = Logic.toText (ค่าตอนนี้อัปเดตสด) + คัดลอก ----
  const view = state.logicView === "text" ? "text" : "table";
  const bar = div("lg-bar", "", box);
  const tg = (v, label, title) => { const b = btn(label, () => { state.logicView = v; persist(); renderLogic(); }, false, title); b.classList.add("tg"); if (view === v) b.classList.add("on"); bar.appendChild(b); };
  tg("table", tx("ui.table"), tx("ui.editConditionsSeeBranches"));
  tg("text", tx("ui.text3"), tx("ui.theIfElifSwitch"));
  if (view === "text"){
    bar.appendChild(btn(tx("ui.copy"), () => {
      const t = Logic.toText(sp, drawRes[it.id]);
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => flashBanner(tx("ui.textViewCopied")), () => { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); flashBanner(tx("ui.textViewCopied")); });
    }, false, tx("ui.copyAllTheText")));
    const pre = document.createElement("pre"); pre.className = "lg-text"; pre.id = "lg-text"; pre.textContent = Logic.toText(sp, r);
    box.appendChild(pre);
    return;
  }

  // ---- เงื่อนไข ----
  const s1 = div("lg-sec", tx("ui.conditionsTheCurrentValues"), box);
  if (ed_) s1.querySelector("h4").appendChild(btn(tx("ui.newCondition2"), () => specEdit(s => newCondition(s, null, it), it, tx("ui.addCondition")), false, tx("ui.conditionBranchesYesNo")));
  if (!conds.length) div("empty", tx("ui.noConditionsYetDraw"), s1);
  const names = specNames(it), xo = { ...Spec.exprOpts(sp), want: "bool" };
  for (const c of conds){
    const row = div("lg-row", `<span class="nm">${esc(c.name)}</span>`, s1);
    const inp = document.createElement("input"); inp.type = "text"; inp.className = "expr"; inp.value = c.expr || ""; inp.disabled = !ed_;
    inp.title = c.note || "";
    const err = div("expr-err", "", null);
    const check = () => { const x = Expr.check(inp.value.trim(), names, xo); inp.classList.toggle("bad", !x.ok); err.textContent = x.ok ? "" : x.error; return x.ok; };
    const cn = c.name;
    inp.addEventListener("input", () => { if (check()) liveEdit(it, () => condExprEdit(it, cn, inp.value.trim())); });   // Logic API
    inp.addEventListener("change", () => renderLogic());
    const chip = document.createElement("span"); chip.dataset.cond = c.name; lgChip(chip, r && r.logic ? r.logic.conds[c.name] : undefined);
    row.append(inp, chip);
    const cb = logicCodeBtn(it, c.name); if (cb) row.append(cb);
    if (ed_) row.append(btn(tx("host.name"), () => renameCondition(it, c), false, tx("ui.renameExpressionsThatUse")),
                        btn("×", () => deleteCondition(it, c), false, tx("ui.deleteTheConditionAnd")));
    s1.appendChild(err); check();
  }

  // ---- ต้นไม้ decision → กิ่ง ----
  const s2 = div("lg-sec", tx("ui.branchesClickSelectThe"), box);
  if (!decs.length) div("empty", tx("ui.noBranchesYet"), s2);
  if (cov.untested.length && projScenarios().length)
    div("lg-row lg-miss", tx("ui.noScenarioEntersBranch", { v1: cov.untested.map(id => esc(branchPath(sp, id))).join(", ") }), s2);
  if (projScenarios().length) for (const id of cov.loopMiss) div("lg-row lg-miss", tx("ui.noScenarioWithLoop", { v1: esc(id), v2: loopMissText(cov, id) }), s2);
  if (!(cov.untested.length && projScenarios().length) && decs.length && !projScenarios().length) div("hint", tx("ui.noScenariosYetSet"), s2);
  const walk = (parent, depth) => {
    for (const d of decs.filter(x => (x.parent || null) === parent)){
      const dr = div("lg-row", `<span style="padding-left:${depth * 16}px">◇ <b>${esc(d.label || d.id)}</b> <small>${esc(d.kind === "switch" ? "switch " : "")}${esc(d.test || "")}</small></span>`, s2);
      const ch = document.createElement("span"); ch.dataset.dec = d.id; lgChip(ch, r && r.logic ? r.logic.decisions[d.id] : undefined); dr.appendChild(ch);
      const dcb = logicCodeBtn(it, d.id); if (dcb) dr.appendChild(dcb);
      if (ed_) dr.appendChild(btn("×", () => deleteDecision(it, d), false, tx("ui.deleteThisDecisionAnd")));
      for (const b of brs.filter(x => x.decision === d.id)){
        const objs = Spec.branchObjects(sp, b.id), on = r && r.logic ? !!r.logic.branches[b.id] : false;
        const tested = cov.by[b.id] || [];
        const br = div("lg-row lg-br" + (on ? "" : " off"), `<span style="padding-left:${depth * 16 + 14}px"></span><i class="brdot" style="background:${branchColor(sp, b.id)}"></i>`
          + `<span class="lbl">${esc(b.label || b.id)} <small>${esc(b.id)} · case ${esc(String(b.case))} · ${objs.length} object</small></span>`, s2);
        const bc = document.createElement("span"); bc.dataset.br = b.id; lgChip(bc, on, "br"); br.appendChild(bc);
        const t = document.createElement("small");
        t.textContent = projScenarios().length ? (tested.length ? tx("ui.testedBy", { v1: tested.join(", ") }) : tx("ui.noScenarioYet")) : "";
        if (projScenarios().length && !tested.length) t.className = "lg-miss";
        br.appendChild(t);
        const bcb = logicCodeBtn(it, b.id); if (bcb) br.appendChild(bcb);
        if (ed_) br.appendChild(btn(tx("host.name"), ev => { ev.stopPropagation(); renameBranch(it, b); }, false, tx("ui.renameTheBranchLabel")));
        br.title = objs.length ? tx("ui.clickSelect", { v1: objs.map(o => o.id).join(", ") }) : tx("ui.noObjectsInThis");
        br.onclick = () => { if (objs.length) setSelList(objs.map(o => ({ type: o.kind, item: it.id, id: o.id }))); };
        walk(b.id, depth + 1);
      }
    }
  };
  walk(null, 0);
  if (!ed_ && (conds.length || decs.length)) div("hint", tx("ui.enterEditToChange"), box);
}
function renameCondition(it, c){
  const v = (prompt(tx("ui.newNameOfCondition", { name: c.name }), c.name) || "").trim();
  if (!v || v === c.name) return;
  const bad = condNameError(it.spec, v, { codeParams: codeParamsOf(it) });
  if (bad) return alert(bad);
  const old = c.name;
  specEdit(sp => Logic.renameCondition(sp, old, v, { codeParams: codeParamsOf(it) }), it, tx("ui.renameConditionTo", { old, v }));
}
function renameBranch(it, b){
  const v = (prompt(tx("ui.branchName", { id: b.id }), b.label || "") || "").trim();
  if (!v || v === b.label) return;
  specEdit(sp => Logic.renameBranch(sp, b.id, v), it, tx("ui.renameBranch", { id: b.id }));
}
// ลบเงื่อนไข: ใช้ในนิพจน์อื่นอยู่ = ห้าม · decision ที่ใช้มัน = ลบด้วย (ถามว่าจะเอา object ในกิ่งไปไว้ไหน)
function deleteCondition(it, c){
  const sp = it.spec, uses = Spec.condUses(sp, c.name);
  if (uses.length) return alert(tx("ui.isUsedInChange", { name: c.name, v2: uses.join(", ") }));
  const decs = ((sp.logic || {}).decisions || []).filter(d => d.test === c.name);
  if (!decs.length){ const r = specEdit(s => Logic.removeCondition(s, c.name), it, tx("ui.deleteCondition", { name: c.name })); if (r && r.ok && r.warnings) flashBanner(r.warnings.join(" · ")); return r; }
  removeDecisionsDialog(it, decs, tx("ui.deleteCondition", { name: c.name }));
}
function deleteDecision(it, d){ removeDecisionsDialog(it, [d], tx("ui.deleteDecision", { v1: d.label || d.id })); }
// ถามว่า object ในกิ่งที่จะหายไปไว้ไหน: ย้ายไปกิ่งแม่ / เกิดเสมอ หรือ ลบทิ้ง
function removeDecisionsDialog(it, decs, title){
  const sp = it.spec;
  const trees = decs.map(d => ({ d, t: Spec.decisionTree(sp, d.id) }));
  const objs = trees.flatMap(x => x.t.branches.flatMap(b => Spec.branchObjects(sp, b)));
  const lose = trees.flatMap(x => x.t.branches).map(b => branchPath(sp, b));
  // Logic API: how = parent (กิ่งแม่ / เกิดเสมอถ้าไม่มีกิ่งแม่) | remove · decision ที่ซ้อนอยู่ในตัวที่ลบไปก่อนแล้ว = ข้าม
  const go = how => {
    closeDialog();
    const warn = [];
    specEdit(s => { for (const x of trees) if (Spec.byId((s.logic || {}).decisions || [], x.d.id)){ const r = Logic.removeDecision(s, x.d.id, { how: how === "remove" ? "remove" : "parent" }); warn.push(...(r.warnings || [])); } }, it, title);
    if (warn.length) flashBanner(warn.join(" · "));          // annotations removed with the objects (round 10 M2)
  };
  if (!objs.length) return go("move");
  openDialog(title, b => {
    kv(b, [[tx("ui.branchesThatWillGo"), lose.join(", ")], [tx("ui.objectsInTheBranches"), objs.map(o => o.id).join(", ")]]);
    const to = decs.length === 1 && decs[0].parent ? tx("ui.branch2", { v1: branchPath(sp, decs[0].parent) }) : tx("ui.alwaysMade2");
    div("btns", null, b).append(btn(tx("ui.moveTheObjectsTo", { to }), () => go("move")), btn(tx("ui.deleteTheObjectsIn"), () => go("remove")), btn(tx("common.cancel"), cancelDialog));
    div("hint", tx("ui.ctrlZUndoesIt2"), b);
  });
}



// ---------------- กรอบแดง (compile error / exception ของตัวที่เลือก) ----------------
function renderProblem(){
  const box = $("problem");
  let html = "";
  if (resp && !resp.ok){
    if (resp.stage === "compile"){
      const errs = resp.diagnostics.filter(d => d.severity === "Error");
      html = tx("ui.compileOfFailedErrors", { v1: esc(resp.file), n: errs.length });
      for (const d of resp.diagnostics)
        html += `<div class="d${d.severity === "Error" ? "" : " wn"}" data-line="${d.line}" data-col="${d.column}"><b>${esc(resp.file)}(${d.line},${d.column}) ${d.id}</b>  ${esc(d.message)}</div>`;
      if (resp.diagnostics.some(d => /CS0234|CS0246|CS0117|CS1061|CS0103|CS1501|CS7036/.test(d.id)))
        html += tx("ui.errorsSayingDoesNot");
    } else html = `<h3>${esc(resp.message || tx("ui.anErrorHappened"))}</h3>`;
  } else if (result && result.exception){
    const e = result.exception;
    const title = e.type === "Timeout" || e.type === "StackOverflow" ? tx("ui.theWebAppStopped", { v1: esc(e.type) })
                : tx("ui.duringAnExceptionEscaped", { v1: esc(e.type), v2: esc(result.stage || tx("ui.run")) });
    html = `<h3>${title}</h3><div class="d">${esc(e.message)}</div>`;
    for (const s of (e.stack || "").split("\n").filter(Boolean)){
      const m = /:line (\d+)/.exec(s);
      html += `<div class="d" style="color:var(--muted)"${m ? ` data-line="${m[1]}"` : ""}>${esc(s)}</div>`;
    }
  }
  if (html && editorActive() && /data-line/.test(html)) html += tx("ui.clickALineThat");
  box.innerHTML = html;
  box.classList.toggle("bottom", !!(resp && resp.ok) || editorActive());
  box.style.display = html ? "block" : "none";
}

// ---------------- 5 · แถบล่าง ----------------
function renderXY(px, py){
  const a = curAsm();
  $("bar-xy").textContent = `Offset ${fz(offOf(wx(px), a)).padStart(8)}  Elev ${fz(elevOf(wy(py))).padStart(8)}`;
}
function renderBar(){
  const b = state.bar;
  for (const t of document.querySelectorAll("#bar [data-tg]")){
    const k = t.dataset.tg;
    t.classList.toggle("on", k === "codes" ? state.showCodes : !!b[k]);
  }
  // tooltip ของปุ่ม OSNAP บอกชนิดที่เปิดอยู่ (แบบ AutoCAD)
  const onKinds = OSNAP_ITEMS.filter(([k]) => b.osnap[k]).map(([, n]) => n);
  $("b-osnap").title = tx("ui.objectSnapOnOff", { v1: b.osOn ? tx("ui.on") : tx("ui.off"), v2: onKinds.join(", ") || tx("ui.none") })
    + tx("ui.orRightClickChoose", { v1: b.track ? "\n+ Object snap tracking (F11)" : "" });
  $("b-osmenu").classList.toggle("on", b.osOn);
  if (!$("osmenu").hidden) renderOsMenu();
  const gs = $("b-gsnap");
  gs.textContent = `Grid snap ${+b.gridStep} (F9)`;
  gs.title = tx("ui.roundToEveryM", { v1: +b.gridStep });
  const sl = $("slopes"); sl.innerHTML = "";
  b.slopes.forEach((s, i) => {
    const x = document.createElement("button");
    x.className = "tg" + (b.slope === i ? " on" : ""); x.textContent = s;
    x.onclick = () => { b.slope = b.slope === i ? -1 : i; persist(); renderBar(); refreshSnap(); };
    x.ondblclick = () => {
      const v = prompt(tx("ui.presetSlopesAs1"), s);
      if (v && /^\s*1\s*:\s*\d+(\.\d+)?\s*$/.test(v)){ b.slopes[i] = v.replace(/\s+/g, ""); persist(); renderBar(); }
      else if (v) alert(tx("ui.enterItAs12"));
    };
    sl.appendChild(x);
  });
  $("ve").value = state.view.ve;
  if (typeof updateRibbon === "function") updateRibbon();
}
$("bar").addEventListener("click", e => {
  if (e.target.closest("#b-osmenu")) return toggleOsMenu();
  const t = e.target.closest("[data-tg]"); if (!t) return;
  barClick(t.dataset.tg);
});
// a status-bar toggle button; the View tab's Aux / Codes / Grid / Civil 3D preview call this too (one state, two buttons)
function barClick(k){
  if (k === "codes"){ state.showCodes = !state.showCodes; render(); }
  else {
    // style / annot: missing in an older stored bar = on
    state.bar[k] = k === "style" || k === "annot" ? state.bar[k] === false : !state.bar[k];
    if (k === "grid" || k === "ptnames") render();
    if (k === "style" || k === "c3d" || k === "annot"){ render(); renderStylePal(); renderProps(true); }
  }
  persist(); renderBar(); refreshSnap();
}
const OSNAP_HELP = { end: tx("ui.drawnPointsPointsOf"), mid: tx("ui.midpointOfALink"), cen: tx("ui.centreOfAnArc"),
  int: tx("ui.intersectionOf2Links"), perp: tx("ui.perpendicularFromThePrevious"), near: tx("ui.pointOnALink"),
  surf: tx("ui.pointOnTheSurface") };
const OSNAP_ITEMS = [["end", "Endpoint"], ["mid", "Midpoint"], ["cen", "Center"], ["int", "Intersection"],
                     ["perp", "Perpendicular"], ["near", "Nearest"], ["surf", "Surface"]];

// ---------------- เมนู OSNAP (▾ / คลิกขวาที่ปุ่ม OSNAP) ----------------
// แบบ status bar ของ AutoCAD: ติ๊กหลายชนิดต่อกันได้ เมนูไม่ปิด · คลิกข้างนอก / Esc = ปิด · เปลี่ยนแล้ว snap ที่เมาส์เดิมเปลี่ยนทันที
const osIcon = kind => `<svg viewBox="-11 -11 22 22" class="osic ${kind}" aria-hidden="true"><path d="${osnapMarker(kind, 0, 0)}"/></svg>`;
function renderOsMenu(){
  const m = $("osmenu"), b = state.bar;
  const row = (attr, on, icon, name, help) =>
    `<label class="osrow" title="${esc(help)}"><input type="checkbox" ${attr}${on ? " checked" : ""}>${icon}<span>${esc(name)}</span></label>`;
  m.innerHTML = (b.osOn ? "" : tx("ui.osnapIsOffF3"))
    + OSNAP_ITEMS.map(([k, n]) => row(`data-os="${k}"`, b.osnap[k], osIcon(k), n, OSNAP_HELP[k])).join("")
    + `<hr>` + row(`data-trk="1"`, b.track, osIcon("trk"), "Object snap tracking (F11)",
                   tx("ui.hoverOnASnap"))
    + tx("ui.hoverSeconds", { v1: (b.trackMs || 500) / 1000 })
    + tx("ui.selectAllClearAll");
}
function openOsMenu(){
  const m = $("osmenu"), r = $("b-osnap").getBoundingClientRect();
  renderOsMenu();
  m.hidden = false; $("b-osmenu").setAttribute("aria-expanded", "true");
  // แถบล่างอยู่ล่างสุด: เมนูเปิดขึ้นด้านบน
  m.style.left = Math.max(4, Math.min(r.left, innerWidth - m.offsetWidth - 4)) + "px";
  m.style.bottom = (innerHeight - r.top + 4) + "px";
}
function closeOsMenu(){ $("osmenu").hidden = true; $("b-osmenu").setAttribute("aria-expanded", "false"); }
function toggleOsMenu(){ $("osmenu").hidden ? openOsMenu() : closeOsMenu(); }
$("b-osnap").addEventListener("contextmenu", e => { e.preventDefault(); openOsMenu(); });
$("osmenu").addEventListener("change", e => {
  const t = e.target, b = state.bar;
  if (t.dataset.os) b.osnap[t.dataset.os] = t.checked;
  else if (t.dataset.trk){ b.track = t.checked; if (!b.track) trackClear(); }
  else if (t.dataset.trkms){ const s = +t.value; if (s > 0) b.trackMs = Math.round(Math.min(3, Math.max(0.1, s)) * 1000); }
  persist(); renderBar(); refreshSnap();
});
$("osmenu").addEventListener("click", e => {
  const t = e.target.closest("[data-all]"); if (!t) return;
  for (const [k] of OSNAP_ITEMS) state.bar.osnap[k] = t.dataset.all === "1";
  persist(); renderBar(); refreshSnap();
});
$("b-gsnap").ondblclick = () => {
  const v = prompt(tx("ui.gridSnapSpacingM"), state.bar.gridStep);
  if (v == null) return;
  const n = +v;
  if (!(n >= 0.001)) return alert(tx("ui.enterANumberFrom"));
  state.bar.gridStep = n; persist(); renderBar(); refreshSnap();
};
// F3 / F8 / F9 (เรียกจาก main.js)
function toggleBar(k){
  state.bar[k] = !state.bar[k];
  if (k === "track" && !state.bar.track) trackClear();
  // ซ่อน Auxiliary: เอาออกจากชุดที่เลือกด้วย (มองไม่เห็น = ไม่ควรถูกแก้โดยไม่รู้ตัว)
  if ((k === "aux" || k === "c3d") && !auxShown() && state.editing){
    const it = editItem(), sp = it && it.spec;
    if (sp) setSelList(selList().filter(o => !(o.item === it.id && (o.type === "dpt" || o.type === "dlink") && Spec.isAux(specObj(it, o)))));
  }
  persist(); renderBar(); refreshSnap(); render(); showBanner(barBanner(k));
}
function barBanner(k){
  const on = state.bar[k] ? tx("ui.on") : tx("ui.off");
  const t = { osOn: `OSNAP ${on}`, snap: `Grid snap ${on} (${+state.bar.gridStep} m)`, ortho: `Ortho ${on}`, track: `Object snap tracking ${on}`,
              aux: state.bar.aux ? tx("ui.showAuxiliary") : tx("ui.hideAuxiliaryNoSnap"),
              c3d: state.bar.c3d ? tx("ui.civil3dViewShows") : tx("ui.leaveTheCivil3d") }[k];
  setTimeout(() => { if ($("banner").textContent === t) showBanner(draw.tool ? drawBanner() : ""); }, 1200);
  return t;
}
$("ve").onchange = () => setVe(+$("ve").value);
$("b-fit").onclick = fit;

// ---------------- 3 · เมนูไฟล์ ----------------
// ไฟล์ menu, Quick Access and ribbon: js/ribbon.js (round 9)
// renderProjName: project.js

// ---------------- หน้าต่าง ----------------
// dlg.tool = เครื่องมือที่เปิดหน้าต่างนี้ (คลิกเส้น / จุดด้วย Extend, Clipped, Daylight Cut/Fill) · dlg.dirty = มีช่องที่พิมพ์ / แก้ค้าง
const DIALOG_TOOLS = new Set(["extend", "clip", "cutfill"]);
const dlg = { tool: null, dirty: false, onCancel: null };   // onCancel: a dialog that waits for an answer (project.js)
function openDialog(title, build){
  $("dlg-title").textContent = title;
  $("modal").firstElementChild.className = "dlg";          // drop size classes of the last dialog (Build: wide)
  const b = $("dlg-body"); b.innerHTML = "";
  dlg.tool = DIALOG_TOOLS.has(draw.tool) ? draw.tool : null; dlg.dirty = false; $("dlg-note").hidden = true; dlg.onCancel = null;
  build(b);
  $("modal").hidden = false;
}
// ปิดเฉยๆ (หลังกด สร้าง / ตกลง แล้วทำงานต่อ)
function closeDialog(){ $("modal").hidden = true; $("dlg-note").hidden = true; }
// ยกเลิก = ผลเดียวกันทุกช่องทาง: × · ปุ่ม ยกเลิก · Esc · คลิกพื้นหลัง → ปิด + จบเครื่องมือที่เปิดหน้าต่างนี้ (ไม่แก้ spec)
function cancelDialog(){
  if ($("modal").hidden) return;
  const t = dlg.tool, f = dlg.onCancel;
  closeDialog(); dlg.tool = null; dlg.onCancel = null;
  if (f) f();
  if (t && draw.tool === t) setTool(null);
}
$("dlg-x").onclick = cancelDialog;
$("dlg-body").addEventListener("input", () => { dlg.dirty = true; });
$("dlg-body").addEventListener("change", () => { dlg.dirty = true; });
// คลิกพื้นหลังมืด = ยกเลิก — ยกเว้นมีค่าที่แก้ค้าง (บอกในหน้าต่างแทน ไม่ทิ้งค่าให้เอง)
$("modal").addEventListener("pointerdown", e => {
  if (e.target !== $("modal")) return;
  if (!dlg.dirty) return cancelDialog();
  const n = $("dlg-note"); n.textContent = tx("ui.thereAreUnsavedChanges"); n.hidden = false;
});
// กล่องพิมพ์ค่า (#dyn): ปุ่ม × ที่หัวกล่อง = Esc ของกล่องนั้น (Intersect = ยกเลิกการเลือก · กล่องอื่น = ปิดกล่อง คำสั่งยังอยู่)
//   กล่องถูกสร้างใหม่หลายที่ (innerHTML) → เติมปุ่มเองเมื่อมี .dyn-h ใหม่
new MutationObserver(() => {
  const h = $("dyn").querySelector(".dyn-h");
  if (!h || h.querySelector(".dyn-x")) return;
  const x = document.createElement("button"); x.type = "button"; x.className = "dyn-x"; x.textContent = "×"; x.title = tx("ui.cancelEsc"); x.tabIndex = -1;
  h.appendChild(x);
}).observe($("dyn"), { childList: true });
$("dyn").addEventListener("pointerdown", e => { if (e.target.closest(".dyn-x")) e.preventDefault(); });   // ไม่ให้ช่องพิมพ์เสีย focus ก่อน
$("dyn").addEventListener("click", e => {
  if (!e.target.closest(".dyn-x")) return;
  e.stopPropagation();
  if (draw.ix) intersectCancel(); else closeTyping();
});

// Import .cs: ไฟล์ในโฟลเดอร์ / เปิดจากเครื่อง / สร้างใหม่จาก template
let importTarget = null;
function openImport(asmId){
  importTarget = asmId || curAsm().id;
  openDialog(tx("ui.importCsIntoThe"), b => {
    const row = div("row", tx("ui.intoAssembly"), b);
    const sel = document.createElement("select");
    sel.innerHTML = asms().map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join("");
    sel.value = importTarget; sel.onchange = () => importTarget = sel.value;
    row.appendChild(sel);
    div("pg-h", tx("ui.filesInTheFolder", { v1: WS().path ? tx("ui.theProject") : tx("ui.temporaryNoProjectYet"), v2: esc($("folder").textContent) }), b);
    const list = div("flist", null, b);
    if (!files.length) div("empty", tx("ui.noCsFilesIn"), list);
    const used = new Set(allItems().map(i => i.file));
    for (const f of files){
      const x = btn("", () => { closeDialog(); loadSpecFromFile(addItem({ file: f.name }, asmById(importTarget))); });
      x.innerHTML = `${esc(f.name)}<small>${used.has(f.name) ? tx("ui.alreadyInTheWorkspace") : ""}${(f.size / 1024).toFixed(1)} KB</small>`;
      list.appendChild(x);
    }
    div("btns", null, b).append(
      btn(tx("ui.openFromThisPc"), () => { closeDialog(); openFromDisk(); }, false, tx("ui.openACsFile")),
      btn(tx("ui.newFileFromA"), () => { closeDialog(); newCs(); }));
    div("hint", tx("ui.theFirstOneIn"), b);
  });
}
async function openFromDisk(){
  const target = asmById(importTarget) || curAsm();
  const use = o => { opened = o; addItem({ sourceName: o.name, source: o.text }, target); };
  if (window.showOpenFilePicker){
    try{
      const [handle] = await window.showOpenFilePicker({ types:[{ description:"C# source", accept:{ "text/plain":[".cs"] } }] });
      const f = await handle.getFile();
      use({ name: f.name, text: await f.text(), handle, lastModified: f.lastModified });
    }catch(e){ /* ยกเลิก */ }
  } else { $("f-open").onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      e.target.value = "";
      use({ name: f.name, text: await f.text(), handle: null, lastModified: f.lastModified });
    };
    $("f-open").click();
  }
}
async function newCs(){
  const name = prompt(tx("ui.nameOfTheNew2"), "new-subassembly");
  if (!name) return;
  const r = await fetch("/api/new", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) })
    .then(r => r.json()).catch(() => ({ ok: false, message: NO_SERVER }));
  if (!r.ok){ alert(r.message); return; }
  await poll();
  addItem({ file: r.file }, asmById(importTarget) || curAsm());
  if (!ed.open) openEditor();
}

function loadProjContent(c, name){
  History.act(name ? tx("ui.load", { name }) : tx("ui.loadTheWorkspace"));
  if (c.originElevation != null) state.originElevation = c.originElevation;
  if (c.surface) state.surface = c.surface;
  if (c.surfaceOn != null) state.surfaceOn = c.surfaceOn;
  if (c.layout != null) state.layout = !!c.layout;
  if (c.extendEnds != null) state.extendEnds = c.extendEnds;
  if (c.bar) state.bar = Object.assign(defaultBar(), c.bar, { osnap: Object.assign(defaultBar().osnap, c.bar.osnap) });
  const fix = list => (list || []).map(it => ({ params: {}, ...it, id: it.id || newId() }));
  WS().assemblies = c.assemblies
    ? c.assemblies.map((a, i) => ({ id: a.id || newId("a"), name: a.name || "Assembly " + (i + 1), baseline: a.baseline || { x:0, y:0 }, items: fix(a.items) }))
    : [{ id: newId("a"), name: c.name || "Assembly 1", baseline: c.baseline || { x:0, y:0 }, items: fix(c.items) }];
  allItems().forEach(normItem);   // spec รุ่นก่อน (construction) -> auxiliary
  WS().name = name; state.editing = null; asmRes = {};
  renderBar(); setSel({ type:"ws" }); run();
  setTimeout(fit, 500);
}
// Open / Save / Save as / New project: project.js (round 8)

// Scenarios: scenarios.js (round 8, in the project file)

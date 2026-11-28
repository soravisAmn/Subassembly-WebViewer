// Round 16: image underlays on the page (docs/underlay.md). Pure part: js/underlay.js (UnderlayMath, UnderlayModel).
//   Layer   svg#underlay under svg#view (index.html): above the paper, below the grid; never takes pointer events.
//           One <image> per underlay, made once from a blob URL (fetched with the page token); pan / zoom only change its
//           transform (place(), called at the end of render() in workspace.js), so a big picture is never decoded again.
//   Data    WS().underlays (project file key "underlays", undo snapshot in history.js); every change goes through apply()
//           with an UnderlayModel operation = one undo step with a label; the selected image (state.ulSel) is not undone.
//   Palette "Underlays" (dock id "underlay"): rows (show / lock / name / opacity / missing + Locate…), details of the
//           selected image, the Calibrate section (M3).
//   Tools   Calibrate picking and Move / Scale / Rotate (M3) take the clicks on the workspace while they run (capture
//           phase on #main), so the drawing never sees them; Esc leaves.
"use strict";

const Underlay = typeof document === "undefined" ? null : (() => {
  const M = UnderlayMath, U = UnderlayModel;
  const layer = $("underlay");
  const cache = new Map();      // id -> { path, status: loading | ok | missing, url, w, h, g (layer group), img, ph, lbl }
  let sigList = "", sigPal = "", paper = null;
  const on = () => typeof Edition === "undefined" || Edition.on("underlay");
  const list = () => (WS().underlays || []);
  const get = id => U.byId(list(), id);
  const selId = () => { const id = state.ulSel; return id && get(id) ? id : null; };
  const sizeOf = u => { const c = cache.get(u.id); return { w: (c && c.w) || u.w || 1000, h: (c && c.h) || u.h || 750 }; };

  // ---------- data ----------
  // res = an UnderlayModel result: { list, label } (one undo step) | { error } (banner, nothing changes)
  function apply(res, sel){
    if (!res) return false;
    if (res.error){ flashBanner(res.error); return false; }
    History.act(res.label);
    WS().underlays = res.list.length ? res.list : undefined;
    if (sel !== undefined) state.ulSel = sel;
    persist(); renderAll();
    return true;
  }
  const select = id => { state.ulSel = id; sigPal = ""; persist(); place(); if (typeof updateRibbon === "function") updateRibbon(); };
  const needSel = () => { const id = selId(); if (!id) flashBanner(t("ul.err.noImage")); return id; };

  // ---------- images ----------
  function decodeSize(url){
    return new Promise(res => {
      const im = new Image();
      im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight });
      im.onerror = () => res(null);
      im.src = url;
    });
  }
  async function fetchImage(id){
    let r = await fetch("/api/underlay/image?id=" + encodeURIComponent(id)).catch(() => null);
    return r && r.ok ? r.blob() : null;
  }
  // loads (or re-loads) the picture of u; after a server restart an image that is not in the saved file is registered again
  async function load(u, again){
    const old = cache.get(u.id);
    if (old && old.url) URL.revokeObjectURL(old.url);
    const c = { path: u.path, status: "loading", url: null, w: u.w || 0, h: u.h || 0 };
    cache.set(u.id, c);
    let blob = await fetchImage(u.id);
    if (!blob && !again){
      const g = await Proj.post("/api/underlay/register", { id: u.id, path: u.path });
      if (g && g.ok) blob = await fetchImage(u.id);
    }
    if (cache.get(u.id) !== c) return c;                 // replaced meanwhile (Locate…, undo)
    if (!blob){ c.status = "missing"; sigList = ""; place(); return c; }
    const url = URL.createObjectURL(blob), dim = await decodeSize(url);
    if (cache.get(u.id) !== c){ URL.revokeObjectURL(url); return c; }
    if (!dim){ URL.revokeObjectURL(url); c.status = "missing"; sigList = ""; place(); return c; }
    c.url = url; c.w = dim.w; c.h = dim.h; c.status = "ok";
    const cur = get(u.id);
    if (cur && cur.w && cur.h && (cur.w !== dim.w || cur.h !== dim.h)) setStatus("warn", t("ul.sizeChanged", { name: cur.name, w: dim.w, h: dim.h }));
    if (dim.w * dim.h > U.WARN_PIXELS) setStatus("warn", t("ul.bigPicture", { name: u.name, mp: Math.round(dim.w * dim.h / 1e6) }));
    sigList = ""; place();
    return c;
  }

  // ---------- layer ----------
  const NS_ = "http://www.w3.org/2000/svg";
  const mk = (tag, attrs, parent) => { const e = document.createElementNS(NS_, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const WHITE_LIFT = "brightness(1.06) contrast(1.3)";
  // light / dark paper: luminance of --paper (the workspace paper is dark in every page theme today; a light one gets multiply)
  function darkPaper(){
    const v = css("--paper"), m = /^#?([0-9a-f]{6})$/i.exec(v) || null;
    let r, g, b;
    if (m){ const n = parseInt(m[1], 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
    else { const k = /(\d+)\D+(\d+)\D+(\d+)/.exec(v); if (!k) return false; r = +k[1]; g = +k[2]; b = +k[3]; }
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
  }
  // elements of the list: one group per image (image or the dashed frame of a missing / loading one), in list order
  function sync(l){
    if (!paper){ layer.innerHTML = ""; paper = mk("rect", { class: "ul-paper", x: 0, y: 0, width: "100%", height: "100%" }, layer); }
    const ids = new Set(l.map(u => u.id));
    for (const [id, c] of cache) if (!ids.has(id)){ if (c.g) c.g.remove(); if (c.url) URL.revokeObjectURL(c.url); cache.delete(id); }
    for (const u of l){
      let c = cache.get(u.id);
      if (!c || c.path !== u.path){ load(u); c = cache.get(u.id); }
      if (c.g && c.gs === c.status){ layer.appendChild(c.g); continue; }
      if (c.g) c.g.remove();
      c.g = mk("g", { "data-id": u.id }, layer); c.gs = c.status; c.img = c.ph = c.lbl = null;
      if (c.status === "ok"){
        c.img = mk("image", { x: 0, y: 0, width: c.w, height: c.h, preserveAspectRatio: "none", class: "ul-img" }, c.g);
        c.img.setAttribute("href", c.url);
      } else {
        c.ph = mk("rect", { x: 0, y: 0, width: sizeOf(u).w, height: sizeOf(u).h, class: c.status === "missing" ? "ul-miss" : "ul-load", "vector-effect": "non-scaling-stroke" }, c.g);
        if (c.status === "missing") c.lbl = mk("text", { class: "ul-miss-lbl" }, c.g);
      }
    }
  }
  // the matrix shown now (a running tool previews its result here, M3)
  let preview = null;            // { id, m }
  const shownM = u => preview && preview.id === u.id ? preview.m : u.m;
  // image pixel -> screen: S ∘ m (S = world -> screen of core.js, with the vertical exaggeration)
  function screenMatrix(m){
    const k = state.view.scale, kv = k * state.view.ve;
    return [k * m[0], -kv * m[1], k * m[2], -kv * m[3], W / 2 + (m[4] - state.view.cx) * k, H / 2 - (m[5] - state.view.cy) * kv];
  }
  function place(){
    if (!layer) return;
    if (tool || cal) guard();
    const show = on() && list().length > 0;
    layer.style.display = show ? "" : "none";
    if (show){
      const l = U.sorted(list());
      const sig = l.map(u => u.id + "|" + u.path + "|" + ((cache.get(u.id) || {}).status || "")).join(";");
      if (sig !== sigList){ sigList = sig; sync(l); }
      const dark = darkPaper();
      for (const u of l){
        const c = cache.get(u.id);
        if (!c || !c.g) continue;
        c.g.style.display = u.visible ? "" : "none";
        if (!u.visible) continue;
        const T = screenMatrix(shownM(u)), tf = `matrix(${T.map(v => +v.toFixed(9)).join(" ")})`;
        if (c.img){
          c.img.setAttribute("transform", tf);
          c.img.style.opacity = String(u.opacity / 100);
          // Make white transparent: multiply on light paper; dark paper: invert (black lines become light) + screen.
          //   A small contrast lift first makes off-white scanned paper pure white, so it vanishes completely (M2 check)
          c.img.style.mixBlendMode = u.whiteTransparent ? (dark ? "screen" : "multiply") : "normal";
          c.img.style.filter = u.whiteTransparent ? WHITE_LIFT + (dark ? " invert(1)" : "") : "none";
        }
        if (c.ph) c.ph.setAttribute("transform", tf);
        if (c.lbl){ const p = M.apply(T, 0, 0); c.lbl.setAttribute("x", p.x + 6); c.lbl.setAttribute("y", p.y + 16); c.lbl.textContent = t("ul.missingLbl", { name: u.name }); }
      }
    }
    renderOverlay();
    renderList();
  }

  // ---------- palette ----------
  const ICON = {
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.1A9 9 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 6.6C3.9 8.3 2 12 2 12s4 7 10 7a9 9 0 0 0 4.4-1.1"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    unlock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></svg>'
  };
  let palBuilt = false;
  function buildPal(box){
    palBuilt = true;
    box.addEventListener("click", e => {
      const b = e.target.closest("[data-act]"); if (!b) { const r = e.target.closest(".ul-row"); if (r) select(r.dataset.id); return; }
      const id = b.closest("[data-id]") ? b.closest("[data-id]").dataset.id : selId();
      const a = b.dataset.act;
      if (a === "attach") attach();
      else if (a === "paste") pasteButton();
      else if (a === "vis"){ const u = get(id); if (u) apply(U.setVisible(list(), id, !u.visible)); }
      else if (a === "lock"){ const u = get(id); if (u) apply(U.setLocked(list(), id, !u.locked)); }
      else if (a === "locate") locate(id);
      else if (a === "white"){ const u = get(id); if (u) apply(U.setWhite(list(), id, !u.whiteTransparent)); }
      else if (a === "zoom") zoomTo(id);
      else if (a === "rcw") rotateQuarter(-90, id);
      else if (a === "rccw") rotateQuarter(90, id);
      else if (a === "r180") rotateQuarter(180, id);
      else if (a === "up") apply(U.reorder(list(), id, 1));
      else if (a === "down") apply(U.reorder(list(), id, -1));
      else if (a === "remove") remove(id);
      else if (a === "calib") calibrate(id);
      else if (a === "move") startTool("move");
      else if (a === "scale") startTool("scale");
      else if (a === "rotate") startTool("rotate");
      else if (typeof calAct === "function") calAct(a, b);
    });
    box.addEventListener("dblclick", e => { const r = e.target.closest(".ul-row"); if (r && !e.target.closest("[data-act]")) zoomTo(r.dataset.id); });
    box.addEventListener("contextmenu", e => {
      const r = e.target.closest(".ul-row"); if (!r) return;
      e.preventDefault(); select(r.dataset.id);
      const id = r.dataset.id;
      openCtxList(e, [{ h: get(id).name },
        { label: t("ul.calibrate"), cmd: () => calibrate(id) },
        { label: t("ul.rot90cw"), cmd: () => rotateQuarter(-90, id) }, { label: t("ul.rot90ccw"), cmd: () => rotateQuarter(90, id) },
        { label: t("ul.rot180"), cmd: () => rotateQuarter(180, id) }, { label: t("ul.zoomTo"), cmd: () => zoomTo(id) },
        { sep: true }, { label: t("ul.removeKeep"), cmd: () => remove(id) }]);
    });
    // opacity: live while dragging, one undo step on release
    box.addEventListener("input", e => {
      if (e.target.dataset.op == null) return;
      const id = selId(), u = get(id), c = id && cache.get(id);
      if (u && c && c.img) c.img.style.opacity = String(Math.max(0, Math.min(100, +e.target.value || 0)) / 100);
      const n = box.querySelector("[data-opn]"); if (n && n !== e.target) n.value = e.target.value;
    });
    box.addEventListener("change", e => {
      if (e.target.dataset.op == null && e.target.dataset.opn == null) return;
      const id = selId(); if (id) apply(U.setOpacity(list(), id, +e.target.value));
    });
  }
  const fmtN = (v, d = 4) => (Math.abs(v) < 1e-12 ? 0 : v).toPrecision(d).replace(/(\.\d*?)0+(e|$)/, "$1$2").replace(/\.(e|$)/, "$1");
  function renderList(force){
    const box = $("ul-pane");
    if (!box || !on() || !(force || palShown("underlay"))) return;
    if (!palBuilt) buildPal(box);
    const l = U.sorted(list()).reverse(), id = selId();
    const sig = JSON.stringify([l, id, l.map(u => (cache.get(u.id) || {}).status), cal && cal.sig, tool && tool.name, state.view.ve]);
    if (sig === sigPal && !force) return;
    sigPal = sig;
    const rows = l.map(u => {
      const c = cache.get(u.id), miss = c && c.status === "missing";
      return `<div class="ul-row${u.id === id ? " on" : ""}${miss ? " miss" : ""}" data-id="${esc(u.id)}">
        <button class="ul-ic" data-act="vis" title="${esc(u.visible ? t("ul.hideTip") : t("ul.showTip"))}">${u.visible ? ICON.eye : ICON.eyeOff}</button>
        <button class="ul-ic${u.locked ? " on" : ""}" data-act="lock" title="${esc(u.locked ? t("ul.unlockTip") : t("ul.lockTip"))}">${u.locked ? ICON.lock : ICON.unlock}</button>
        <span class="ul-name" title="${esc(u.path)}">${esc(u.name)}</span>
        ${miss ? `<span class="ul-warn" title="${esc(t("ul.missingTip", { path: u.path }))}">⚠</span><button class="ul-loc" data-act="locate">${esc(t("ul.locate"))}</button>` : ""}
        <span class="ul-op">${u.opacity}%</span></div>`;
    }).join("");
    const bar = `<div class="ul-bar"><button data-act="attach" title="${esc(t("ul.attachTip"))}">${esc(t("ul.attach"))}</button>`
      + `<button data-act="paste" title="${esc(t("ul.pasteTip"))}">${esc(t("ul.paste"))}</button></div>`;
    const empty = l.length ? "" : `<div class="hint ul-empty">${esc(t("ul.empty"))}</div>`;
    box.innerHTML = bar + `<div class="ul-list">${rows}</div>` + empty + details(get(id)) + (cal ? calHtml() : "");
    if (cal) calAfter(box);
  }
  function details(u){
    if (!u) return "";
    const c = cache.get(u.id), d = M.describe(u.m), sz = sizeOf(u);
    const info = [`${sz.w} × ${sz.h} px`, t("ul.scaleInfo", { s: fmtN(d.scaleX), unit: "m/px" }) + (u.mode === "free" ? ` · Y ${fmtN(d.scaleY)}` : ""),
                  t("ul.rotInfo", { deg: fmtN(d.rotation, 5) })].join(" · ");
    return `<div class="ul-det" data-id="${esc(u.id)}">
      <div class="ul-dname"><b>${esc(u.name)}</b> <small class="mono">${esc(u.path)}</small></div>
      <div class="hint">${esc(info)}${c && c.status === "missing" ? " · " + esc(t("ul.missingShort")) : ""}</div>
      ${u.stale ? `<div class="hint ul-stale">${esc(t("ul.stale"))}</div>` : ""}
      ${u.locked ? `<div class="hint">${esc(t("ul.lockedNote"))}</div>` : ""}
      <label class="ul-oprow">${esc(t("ul.opacity"))} <input type="range" min="0" max="100" step="1" value="${u.opacity}" data-op>
        <input type="number" min="0" max="100" step="1" value="${u.opacity}" data-opn class="ul-opn"> %</label>
      <label class="ul-chk"><input type="checkbox" data-act="white"${u.whiteTransparent ? " checked" : ""}> ${esc(t("ul.white"))}</label>
      <div class="btns ul-btns">
        <button data-act="calib">${esc(t("ul.calibrate"))}</button>
        <button data-act="move"${u.locked ? " disabled" : ""}>${esc(t("ul.move"))}</button>
        <button data-act="scale"${u.locked ? " disabled" : ""}>${esc(t("ul.scale"))}</button>
        <button data-act="rotate"${u.locked ? " disabled" : ""}>${esc(t("ul.rotate"))}</button>
        <button data-act="rcw" title="${esc(t("ul.rot90cw"))}"${u.locked ? " disabled" : ""}>⟳ 90°</button>
        <button data-act="rccw" title="${esc(t("ul.rot90ccw"))}"${u.locked ? " disabled" : ""}>⟲ 90°</button>
        <button data-act="r180" title="${esc(t("ul.rot180"))}"${u.locked ? " disabled" : ""}>180°</button>
        <button data-act="zoom">${esc(t("ul.zoomTo"))}</button>
        <button data-act="up" title="${esc(t("ul.upTip"))}">▲</button><button data-act="down" title="${esc(t("ul.downTip"))}">▼</button>
        <button data-act="remove" title="${esc(t("ul.removeTip"))}">${esc(t("ul.remove"))}</button>
      </div></div>`;
  }

  // ---------- commands ----------
  // a saved project is needed (images live in its folder); offers Save as… first
  async function needProject(){
    if (WS().path && !Proj.readOnly) return true;
    if (Proj.readOnly){ alert(t("ul.readOnly")); return false; }
    if (!confirm(t("ul.saveFirst"))) return false;
    await saveProjectAs();
    return !!WS().path;
  }
  const taken = () => list().map(u => u.id);
  // a new image: placed provisionally in the view (centred, 60 % of its width), selected, palette shown
  async function addNew(r){
    const blob = await fetchImage(r.id), url = blob ? URL.createObjectURL(blob) : null, dim = url ? await decodeSize(url) : null;
    if (url) URL.revokeObjectURL(url);
    if (!dim){ alert(t("ul.cannotRead")); return; }
    const m = M.provisional({ cx: state.view.cx, cy: state.view.cy, scale: state.view.scale, W }, dim.w, dim.h);
    // the provisional height follows the vertical exaggeration of the view, so the picture looks undistorted
    if (state.view.ve !== 1){ m[2] /= state.view.ve; m[3] /= state.view.ve; m[5] = state.view.cy + (-m[3]) * dim.h / 2; }
    const res = U.add(list(), { id: r.id, name: r.name || ProjectV3.baseName(r.path), path: r.path, m, w: dim.w, h: dim.h });
    if (apply(res, res.id)){
      if (Dock) Dock.show("underlay");
      if (r.copied) flashBanner(t("ul.copied", { path: r.path }));
      else flashBanner(t("ul.attached", { name: r.name || r.path }));
      if (dim.w * dim.h > U.WARN_PIXELS) setStatus("warn", t("ul.bigPicture", { name: r.name, mp: Math.round(dim.w * dim.h / 1e6) }));
    }
  }
  async function attach(){
    if (!on() || !(await needProject())) return;
    const p = await SaHost.fileDialog({ title: t("ul.attachTitle"), mode: "open", exts: U.EXTS, images: true, start: WS().dir });
    if (!p) return;
    const r = await Proj.post("/api/underlay/attach", { path: p, taken: taken() });
    if (!r.ok){ alert(r.message || t("ul.cannotRead")); return; }
    await addNew(r);
  }
  // Locate…: another file for a missing image; the id and the matrix stay
  async function locate(id){
    const u = get(id || selId()); if (!u) return flashBanner(t("ul.err.noImage"));
    if (!(await needProject())) return;
    const p = await SaHost.fileDialog({ title: t("ul.locateTitle", { name: u.name }), mode: "open", exts: U.EXTS, images: true, start: WS().dir });
    if (!p) return;
    const r = await Proj.post("/api/underlay/attach", { path: p, id: u.id });
    if (!r.ok){ alert(r.message || t("ul.cannotRead")); return; }
    cache.delete(u.id);
    if (apply(U.relink(list(), u.id, r.path, r.name))) flashBanner(r.copied ? t("ul.copied", { path: r.path }) : t("ul.located", { name: r.name }));
  }
  async function pasteBlob(blob){
    if (!on() || !blob) return;
    if (!(await needProject())) return;
    if (blob.type !== "image/png" && blob.type !== "image/jpeg") blob = await toPng(blob);
    if (!blob){ alert(t("ul.cannotRead")); return; }
    if (blob.size > U.MAX_BYTES){ alert(t("ul.tooBig")); return; }
    const r = await fetch("/api/underlay/paste?taken=" + encodeURIComponent(taken().join(",")),
                          { method: "POST", headers: { "Content-Type": blob.type }, body: blob }).then(x => x.json()).catch(() => ({ ok: false, message: NO_SERVER }));
    if (!r.ok){ if (r.needProject) alert(t("ul.saveFirstShort")); else alert(r.message || t("ul.cannotRead")); return; }
    await addNew(r);
  }
  async function toPng(blob){
    const url = URL.createObjectURL(blob);
    try{
      const im = new Image(); im.src = url; await im.decode();
      const cv = document.createElement("canvas"); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      cv.getContext("2d").drawImage(im, 0, 0);
      return await new Promise(r => cv.toBlob(r, "image/png"));
    }catch{ return null; } finally { URL.revokeObjectURL(url); }
  }
  // Paste image button: the async clipboard API (the browser may ask or refuse: then Ctrl+V works)
  async function pasteButton(){
    if (!navigator.clipboard || !navigator.clipboard.read){ flashBanner(t("ul.clipNoApi")); return; }
    let items;
    try{ items = await navigator.clipboard.read(); }catch{ flashBanner(t("ul.clipRefused")); return; }
    for (const it of items){
      const ty = it.types.find(x => x.startsWith("image/"));
      if (ty){ await pasteBlob(await it.getType(ty)); return; }
    }
    flashBanner(t("ul.clipNoImage"));
  }
  // Ctrl+V: main.js leaves the key alone when the drawing clipboard is empty, so this paste event comes;
  // text fields, the code editor and the chat keep their own paste
  document.addEventListener("paste", e => {
    if (!on() || e.defaultPrevented) return;
    const tg = e.target;
    if (tg && tg.closest && (tg.closest("input,textarea,select,[contenteditable],#ed,#chat-pane") )) return;
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    const f = items.find(i => i.kind === "file" && i.type.startsWith("image/"));
    if (f){ e.preventDefault(); pasteBlob(f.getAsFile()); return; }
    if (typeof clip === "undefined" || !clip) flashBanner(t("cmdline.clipEmpty"));
  });
  function remove(id){
    const u = get(id || selId()); if (!u) return flashBanner(t("ul.err.noImage"));
    if (apply(U.remove(list(), u.id), null)) flashBanner(t("ul.removed", { name: u.name }));
  }
  function rotateQuarter(deg, id){
    id = id || needSel(); if (!id) return;
    const s = sizeOf(get(id));
    apply(U.rotateQuarter(list(), id, deg, s.w, s.h));
  }
  function setVisible(on_){ const id = needSel(); if (id) apply(U.setVisible(list(), id, on_ == null ? !get(id).visible : on_)); }
  function setLocked(on_){ const id = needSel(); if (id) apply(U.setLocked(list(), id, on_ == null ? !get(id).locked : on_)); }
  function setWhite(){ const id = needSel(); if (id) apply(U.setWhite(list(), id, !get(id).whiteTransparent)); }
  function setOpacity(v){ const id = needSel(); if (id) apply(U.setOpacity(list(), id, v)); }
  function zoomTo(id){
    const u = get(id || selId()); if (!u) return flashBanner(t("ul.err.noImage"));
    const s = sizeOf(u), c = M.corners(u.m, s.w, s.h);
    zoomBox(c.map(p => p.x), c.map(p => p.y), 0.01);
  }

  // ---------- clicks on the workspace while a Reference command runs ----------
  // cal.pick (Calibrate) or tool (Move / Scale / Rotate) takes the left clicks in the capture phase: the drawing never sees
  // them. Middle-button / Space panning and the wheel still work. Esc / right-click leaves.
  let cal = null, tool = null, hover = null;
  // a draw tool / Move / Copy started from the ribbon, or the image went (undo): the Reference command ends quietly
  function guard(){
    const other = (typeof draw !== "undefined" && draw.tool) || (typeof cmd !== "undefined" && cmd.name) || (typeof ann !== "undefined" && ann.tool);
    if (tool && (other || !get(tool.id))){ tool = null; preview = null; showBanner(""); }
    if (cal && (other || !get(cal.id))){ cal = null; preview = null; showBanner(""); }
  }
  const busy = () => { guard(); return !!(tool || (cal && cal.pick)); };
  const OV = () => $("view");
  const inUi = e => e.target && e.target.closest && e.target.closest("#dyn,.mode-banner,#problem,.legend");
  main.addEventListener("pointerdown", e => {
    if (!busy() || e.button !== 0 || (typeof spaceDown !== "undefined" && spaceDown) || inUi(e)) return;
    e.stopPropagation(); e.preventDefault();
    const p = evtPos(e);
    if (tool) toolClick(p.px, p.py); else calClick(p.px, p.py);
  }, true);
  main.addEventListener("pointerup", e => { if (busy() && e.button === 0 && !inUi(e)){ e.stopPropagation(); } }, true);
  main.addEventListener("dblclick", e => { if (busy() && !inUi(e)){ e.stopPropagation(); e.preventDefault(); } }, true);
  main.addEventListener("pointermove", e => {
    if (!busy() || inUi(e)) return;
    const p = evtPos(e); hover = { px: p.px, py: p.py };
    if (tool && tool.stage !== "base"){ tool.cur = pickPoint(p.px, p.py, true); toolPreview(); }
    render();
  }, true);
  main.addEventListener("contextmenu", e => { if (!busy() || inUi(e)) return; e.preventDefault(); e.stopPropagation(); leave(); }, true);

  // a point the user clicks: image corners / centre of the image (tools), then the drawing's OSNAP points, else the cursor
  //   (Grid snap). Returns world { x, y, kind, label }.
  function snapList(){
    const pts = typeof wsSnapPoints === "function" ? wsSnapPoints() : [];
    state.surface.forEach((p, i) => pts.push({ x: p.x, y: p.y, label: "EG #" + i }));
    return pts;
  }
  function pickPoint(px, py, imageToo){
    if (imageToo && tool){
      const u = get(tool.id), s = sizeOf(u), m = tool.m0;
      const cs = [...M.corners(m, s.w, s.h), M.centre(m, s.w, s.h)];
      const sc = cs.map(p => ({ x: sx(p.x), y: sy(p.y) }));
      const k = M.hitHandle(sc, px, py, 10);
      if (k >= 0) return { ...cs[k], kind: k === 4 ? "cen" : "end", label: k === 4 ? t("ul.snapCentre") : t("ul.snapCorner") };
    }
    const m = { x: wx(px), y: wy(py) };
    const list = state.bar.osOn ? Snap.collect({ mouse: m, scale: { x: state.view.scale, y: state.view.scale * state.view.ve }, R: typeof OSNAP_PX !== "undefined" ? OSNAP_PX : 12,
                                                  os: { ...state.bar.osnap, on: true }, points: snapList(), segs: [], from: null, ground: null, ray: null }) : [];
    if (list.length) return { x: list[0].x, y: list[0].y, kind: list[0].kind, label: list[0].label || "" };
    return { x: snapV(m.x), y: snapV(m.y), kind: "free", label: "" };
  }
  function leave(){
    if (tool) endTool(t("ul.toolCancelled"));
    else if (cal) calCancel();
  }
  // keys from main.js (before the drawing's keys): Esc leaves, Tab / a digit types a value, Enter applies Calibrate
  function key(e){
    if (!busy() && !cal) return false;
    if (e.key === "Escape"){ e.preventDefault(); leave(); return true; }
    if (!busy()) return false;
    if (tool && tool.stage !== "base" && (e.key === "Tab" || (!e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9.\-]$/.test(e.key)))){
      e.preventDefault(); openTyping(e.key === "Tab" ? "" : e.key); return true;
    }
    if (e.ctrlKey || e.metaKey || /^F\d+$/.test(e.key)) return false;     // undo / redo, F-keys: as usual
    if (e.key.length === 1 || e.key === "Enter" || e.key === "Delete"){ e.preventDefault(); return true; }   // no drawing shortcut meanwhile
    return false;
  }
  // a Reference command never runs together with a draw tool / Move / Copy / an annotation tool
  function stopOthers(){
    if (typeof draw !== "undefined" && draw.tool && typeof setTool === "function") setTool(null);
    if (typeof cmd !== "undefined" && cmd.name && typeof endCmd === "function") endCmd();
    if (typeof ann !== "undefined" && ann.tool && typeof annEnd === "function") annEnd();
    if (typeof addMode !== "undefined" && addMode && typeof setAddMode === "function") setAddMode(false);
  }

  // ---------- Move / Scale / Rotate ----------
  //   move: base point -> target · scale: base -> reference point -> its new place (or a typed factor) · rotate: base ->
  //   reference direction -> new direction (or a typed angle, deg counter-clockwise). Image corners / centre snap.
  function startTool(name, id){
    id = id || needSel(); if (!id) return;
    const u = get(id);
    if (u.locked) return flashBanner(t("ul.err.locked", { name: u.name }));
    if (cal) calCancel();
    if (tool) endTool();
    stopOthers();
    tool = { name, id, stage: "base", m0: u.m.slice(), base: null, ref: null, cur: null };
    toolBanner(); render(); renderList(true);
  }
  function endTool(msg){
    tool = null; preview = null; closeTyping_(); showBanner(""); if (msg) flashBanner(msg);
    render(); renderList(true); if (typeof updateRibbon === "function") updateRibbon();
  }
  function toolBanner(){
    const n = get(tool.id).name;
    const key = { move: { base: "ul.b.moveBase", dest: "ul.b.moveDest" }, scale: { base: "ul.b.scaleBase", ref: "ul.b.scaleRef", dest: "ul.b.scaleDest" },
                  rotate: { base: "ul.b.rotBase", ref: "ul.b.rotRef", dest: "ul.b.rotDest" } }[tool.name][tool.stage];
    showBanner(t(key, { name: n }));
  }
  // the matrix the tool gives for the cursor now (null = not yet)
  function toolM(){
    const T = tool;
    if (!T.base || !T.cur) return null;
    if (T.name === "move") return M.compose(M.translate(T.cur.x - T.base.x, T.cur.y - T.base.y), T.m0);
    if (!T.ref) return null;
    const r0 = Math.hypot(T.ref.x - T.base.x, T.ref.y - T.base.y), r1 = Math.hypot(T.cur.x - T.base.x, T.cur.y - T.base.y);
    if (T.name === "scale") return r0 > 1e-12 && r1 > 1e-12 ? M.compose(M.scaleAbout(T.base.x, T.base.y, r1 / r0), T.m0) : null;
    const a = (Math.atan2(T.cur.y - T.base.y, T.cur.x - T.base.x) - Math.atan2(T.ref.y - T.base.y, T.ref.x - T.base.x)) * 180 / Math.PI;
    return M.compose(M.rotateAbout(T.base.x, T.base.y, a), T.m0);
  }
  function toolPreview(){ const m = tool.stage === "dest" ? toolM() : null; preview = m ? { id: tool.id, m } : null; }
  function toolClick(px, py){
    const T = tool, p = pickPoint(px, py, true);
    if (T.stage === "base"){ T.base = p; T.stage = T.name === "move" ? "dest" : "ref"; T.cur = p; toolBanner(); render(); return; }
    if (T.stage === "ref"){
      if (Math.hypot(p.x - T.base.x, p.y - T.base.y) < 1e-9) return flashBanner(t("ul.err.samePoint"));
      T.ref = p; T.stage = "dest"; T.cur = p; toolBanner(); render(); return;
    }
    T.cur = p;
    const m = toolM();
    if (!m) return flashBanner(t("ul.err.samePoint"));
    commitTool(T.name === "move" ? { dx: p.x - T.base.x, dy: p.y - T.base.y } : T.name === "scale"
      ? { k: Math.hypot(p.x - T.base.x, p.y - T.base.y) / Math.hypot(T.ref.x - T.base.x, T.ref.y - T.base.y) }
      : { deg: (Math.atan2(p.y - T.base.y, p.x - T.base.x) - Math.atan2(T.ref.y - T.base.y, T.ref.x - T.base.x)) * 180 / Math.PI });
  }
  // v = { dx, dy } | { k, ky? } | { deg }
  function commitTool(v){
    const T = tool; preview = null;
    const l = list().map(u => u.id === T.id ? { ...u, m: T.m0 } : u);
    const r = T.name === "move" ? U.move(l, T.id, v.dx, v.dy)
      : T.name === "scale" ? U.scale(l, T.id, T.base.x, T.base.y, v.k, v.ky)
      : U.rotate(l, T.id, T.base.x, T.base.y, v.deg);
    if (r.error){ flashBanner(r.error); return; }
    tool = null; closeTyping_(); showBanner("");
    apply(r);
  }
  // typed value (Tab / a digit after the base point): Move dx, dy · Scale factor (free mode: X, Y) · Rotate angle
  function openTyping(first){
    const T = tool, box = $("dyn"), u = get(T.id);
    const fields = T.name === "move" ? [["dx", "dx"], ["dy", "dy"]] : T.name === "scale" ? (u.mode === "free" ? [["k", t("ul.factorX")], ["ky", t("ul.factorY")]] : [["k", t("ul.factor")]])
      : [["deg", t("ul.angle")]];
    box.innerHTML = `<div class="dyn-h">${esc(t("ul.typeHead", { cmd: t("ul." + T.name) }))}</div>` + fields.map(([k, l]) => `<label>${esc(l)}<input data-f="${k}"></label>`).join("");
    for (const inp of box.querySelectorAll("input")) inp.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Escape"){ e.preventDefault(); closeTyping_(); return; }
      if (e.key !== "Enter") return;
      e.preventDefault();
      const v = {};
      for (const [k] of fields){
        const s = box.querySelector(`[data-f=${k}]`).value.trim();
        if (!s){ if (k === "dy" || k === "dx") v[k] = 0; else if (k === "ky") v.ky = undefined; else return box.querySelector(`[data-f=${k}]`).classList.add("bad"); continue; }
        let n; try{ n = Expr.value(s, {}); }catch{ n = NaN; }
        if (!isFinite(n)){ box.querySelector(`[data-f=${k}]`).classList.add("bad"); return; }
        v[k] = n;
      }
      if (T.name === "scale" && v.ky == null) delete v.ky;
      commitTool(v);
    });
    const mr = main.getBoundingClientRect();
    box.style.left = Math.max(4, (hover ? hover.px : 40) + 16) + "px";
    box.style.top = Math.max(4, Math.min(mr.height - 120, (hover ? hover.py : 40) + 16)) + "px";
    box.hidden = false;
    const inp = box.querySelector("input"); inp.focus();
    if (first){ inp.value = first; }
  }
  function closeTyping_(){ const b = $("dyn"); if (b && !b.hidden && b.querySelector("[data-f=k],[data-f=deg],[data-f=dx]")){ b.hidden = true; b.innerHTML = ""; } }

  // ---------- Calibrate ----------
  //   rows: [{ px, py, X, Y, rel }] in the chosen frame (Offset / Elev of the status bar, or the Edit origin); X1 absolute,
  //   X2… offsets from X1 (rel) or absolute. Every change fits again and previews the image; Apply = one undo step.
  const frameOf = kind => kind === "edit" && state.editing && typeof drawRes !== "undefined" && drawRes[state.editing]
    ? { kind: "edit", ox: drawRes[state.editing].ox, oy: drawRes[state.editing].oy }
    : { kind: "bar", bx: curAsm().baseline.x, oe: state.originElevation };
  function calibrate(id){
    id = id || needSel(); if (!id) return;
    const u = get(id);
    if (u.locked) return flashBanner(t("ul.err.locked", { name: u.name }));
    if (tool) endTool();
    stopOthers();
    const frame = state.editing ? "edit" : "bar";
    const rows = u.points.length ? M.pointsToRows(u.points, frameOf(frame)) : [{ rel: false }, { rel: true }];
    // a stale calibration (moved after the last Calibrate) shows its saved points: the fit puts the picture back on them
    cal = { id, mode: u.mode, frame, rows, pick: null, res: null, sig: "" };
    state.ulSel = id;
    if (Dock) Dock.show("underlay");
    calNextPick();
    calFit();
    render(); renderList(true);
  }
  function calNextPick(){
    const i = cal.rows.findIndex(r => !UnderlayMath.fin(r.px));
    cal.pick = i >= 0 ? { row: i, what: "img" } : null;
    calBanner();
  }
  function calBanner(){
    if (!cal) return;
    if (cal.pick && cal.pick.what === "img") showBanner(t("ul.b.calImg", { n: cal.pick.row + 1 }));
    else if (cal.pick) showBanner(t("ul.b.calReal", { n: cal.pick.row + 1 }));
    else showBanner(t("ul.b.calDone"));
    cal.sig = JSON.stringify([cal.rows.length, cal.rows.map(r => [r.px, r.py, r.rel]), cal.pick, cal.mode, cal.frame]);
  }
  function calClick(px, py){
    const u = get(cal.id), P = cal.pick;
    if (!u || !P) return;
    if (P.what === "img"){
      const inv = M.inverse(shownM(u)); if (!inv) return;
      const q = M.apply(inv, wx(px), wy(py));
      cal.rows[P.row].px = +q.x.toFixed(2); cal.rows[P.row].py = +q.y.toFixed(2);
      calNextPick();
    } else {
      const s = pickPoint(px, py, false), f = M.fromWorld(frameOf(cal.frame), s.x, s.y), r = cal.rows[P.row];
      if (P.row > 0 && r.rel){ const r0 = cal.rows[0]; if (!M.fin(r0.X) || !M.fin(r0.Y)){ flashBanner(t("ul.err.x1First")); return; } r.X = f.X - r0.X; r.Y = f.Y - r0.Y; }
      else { r.X = f.X; r.Y = f.Y; }
      r.X = +r.X.toFixed(6); r.Y = +r.Y.toFixed(6);
      calNextPick();
    }
    calFit(); render(); renderList(true);
  }
  // fit now: preview the image at the fitted matrix; result shown in the palette
  function calFit(){
    if (!cal) return;
    const { points } = M.rowsToPoints(cal.rows, frameOf(cal.frame));
    const r = points.length >= 2 ? M.fit(points, cal.mode) : { ok: false, msg: "ul.fit.need2" };
    cal.res = { ...r, points };
    preview = r.ok ? { id: cal.id, m: r.m } : null;
    calShowResult();
  }
  function calCancel(){ cal = null; preview = null; showBanner(""); render(); renderList(true); }
  function calApply(){
    if (!cal || !cal.res || !cal.res.ok) return flashBanner(t(cal && cal.res ? cal.res.msg : "ul.fit.need2", cal && cal.res && cal.res.vars));
    const pts = cal.res.points.map(p => ({ px: p.px, py: p.py, x: p.x, y: p.y, ...(p.row > 0 && !cal.rows[p.row].rel ? { rel: false } : {}) }));
    const id = cal.id, m = cal.res.m, mode = cal.mode;
    cal = null; preview = null; showBanner("");
    if (apply(U.calibrate(list(), id, m, pts, mode))) flashBanner(t("ul.calibrated"));
  }
  const fmt = v => UnderlayMath.fin(v) ? String(+(+v).toFixed(6)) : "";
  function calHtml(){
    const u = get(cal.id); if (!u) return "";
    const f = frameOf(cal.frame), edit = f.kind === "edit";
    const lx = edit ? "x" : "Offset", ly = edit ? "y" : "Elev";
    const rows = cal.rows.map((r, i) => {
      const pk = cal.pick && cal.pick.row === i ? cal.pick.what : "";
      const rel = i > 0 && r.rel;
      return `<tr data-row="${i}" class="${pk ? "pk" : ""}">
        <td><b>X${i + 1}</b></td>
        <td class="mono ul-px">${UnderlayMath.fin(r.px) ? `${fmt(r.px)}, ${fmt(r.py)}` : "—"}<br><button data-act="cal-repick" data-row="${i}" class="${pk === "img" ? "on" : ""}" title="${esc(t("ul.repickTip"))}">${esc(t("ul.repick"))}</button></td>
        <td><label>${rel ? "dx" : lx}<input data-cal="X" data-row="${i}" value="${fmt(r.X)}"></label><label>${rel ? "dy" : ly}<input data-cal="Y" data-row="${i}" value="${fmt(r.Y)}"></label>
          ${i > 0 ? `<label class="ul-chk ul-rel"><input type="checkbox" data-cal="rel" data-row="${i}"${rel ? " checked" : ""}> ${esc(t("ul.relX1"))}</label>` : ""}
          <button data-act="cal-pickreal" data-row="${i}" class="${pk === "real" ? "on" : ""}" title="${esc(t("ul.pickRealTip"))}">${esc(t("ul.pickReal"))}</button></td>
        <td class="mono ul-err" data-err="${i}"></td>
        <td>${cal.rows.length > 2 ? `<button data-act="cal-del" data-row="${i}" title="${esc(t("ul.delPoint"))}">×</button>` : ""}</td></tr>`;
    }).join("");
    return `<div class="ul-cal">
      <div class="ul-calh"><b>${esc(t("ul.calTitle", { name: u.name }))}</b></div>
      <div class="hint">${esc(t("ul.calHint"))}</div>
      <label class="ul-oprow">${esc(t("ul.frame"))} <select data-cal="frame">
        <option value="bar"${cal.frame === "bar" ? " selected" : ""}>${esc(t("ul.frameBar"))}</option>
        ${state.editing ? `<option value="edit"${cal.frame === "edit" ? " selected" : ""}>${esc(t("ul.frameEdit"))}</option>` : ""}</select></label>
      <div class="ul-modes"><label class="ul-chk"><input type="radio" name="ul-mode" data-cal="mode" value="aspect"${cal.mode !== "free" ? " checked" : ""}> ${esc(t("ul.modeAspect"))}</label>
        <label class="ul-chk"><input type="radio" name="ul-mode" data-cal="mode" value="free"${cal.mode === "free" ? " checked" : ""}> ${esc(t("ul.modeFree"))}</label></div>
      <table class="ul-ctab"><tbody>${rows}</tbody></table>
      <div class="btns"><button data-act="cal-add">${esc(t("ul.addPoint"))}</button></div>
      <div class="ul-res" data-res></div>
      <div class="btns"><button class="primary" data-act="cal-apply">${esc(t("ul.apply"))}</button><button data-act="cal-cancel">${esc(t("common.cancel"))}</button></div>
    </div>`;
  }
  // after the palette was rebuilt: typed values update the rows and the fit without rebuilding (focus stays in the field)
  function calAfter(box){
    for (const inp of box.querySelectorAll(".ul-cal [data-cal]")){
      const ev_ = inp.tagName === "SELECT" || inp.type === "radio" || inp.type === "checkbox" ? "change" : "input";
      inp.addEventListener(ev_, () => {
        if (!cal) return;
        const k = inp.dataset.cal, i = +inp.dataset.row;
        if (k === "X" || k === "Y"){
          const s = inp.value.trim();
          let v = NaN; if (s) { try{ v = Expr.value(s, {}); }catch{ v = NaN; } }
          cal.rows[i][k] = v; inp.classList.toggle("bad", !!s && !isFinite(v));
          calFit(); render(); return;
        }
        if (k === "rel"){
          // keep the same real point: switch between absolute and offset from X1
          const r = cal.rows[i], r0 = cal.rows[0], ok = M.fin(r0.X) && M.fin(r0.Y) && M.fin(r.X) && M.fin(r.Y);
          if (ok){ if (inp.checked){ r.X -= r0.X; r.Y -= r0.Y; } else { r.X += r0.X; r.Y += r0.Y; } r.X = +r.X.toFixed(9); r.Y = +r.Y.toFixed(9); }
          r.rel = inp.checked;
        } else if (k === "mode") cal.mode = inp.value;
        else if (k === "frame"){
          // same real points in the other frame
          const pts = M.rowsToPoints(cal.rows, frameOf(cal.frame)).points, rows = M.pointsToRows(pts.map(p => ({ ...p, rel: cal.rows[p.row].rel })), frameOf(inp.value));
          pts.forEach((p, j) => { cal.rows[p.row].X = rows[j].X; cal.rows[p.row].Y = rows[j].Y; });
          cal.frame = inp.value;
        }
        calBanner(); calFit(); render(); renderList(true);
      });
    }
    calShowResult();
  }
  function calAct_(a, b){
    if (!cal) return;
    const i = +b.dataset.row;
    if (a === "cal-repick"){ cal.pick = { row: i, what: "img" }; }
    else if (a === "cal-pickreal"){ cal.pick = { row: i, what: "real" }; }
    else if (a === "cal-add"){ cal.rows.push({ rel: true }); cal.pick = { row: cal.rows.length - 1, what: "img" }; }
    else if (a === "cal-del"){ cal.rows.splice(i, 1); if (cal.rows.length && i === 0) cal.rows[0].rel = false; cal.pick = null; }
    else if (a === "cal-apply") return calApply();
    else if (a === "cal-cancel") return calCancel();
    calBanner(); calFit(); render(); renderList(true);
  }
  function calShowResult(){
    const box = $("ul-pane"), out = box && box.querySelector("[data-res]");
    if (!cal || !out) return;
    const r = cal.res || {};
    for (const td of box.querySelectorAll("[data-err]")) td.textContent = "";
    if (!r.ok){ out.innerHTML = `<div class="hint ul-stale">${esc(t(r.msg || "ul.fit.need2", r.vars))}</div>`; box.querySelector("[data-act=cal-apply]").disabled = true; return; }
    box.querySelector("[data-act=cal-apply]").disabled = false;
    const d = M.describe(r.m), unit = "m/px";
    r.points.forEach((p, k) => { const td = box.querySelector(`[data-err="${p.row}"]`); if (td){ td.textContent = (+r.errors[k].toPrecision(3)).toString(); td.classList.toggle("bad", k === r.worst); } });
    const lines = [cal.mode === "free" ? t("ul.resScaleXY", { x: fmtN(d.scaleX), y: fmtN(d.scaleY), unit }) : t("ul.resScale", { s: fmtN(d.scaleX), unit }),
                   t("ul.resRot", { deg: fmtN(d.rotation, 6) }),
                   r.points.length > (cal.mode === "free" ? 3 : 2) ? t("ul.resRms", { e: fmtN(r.rms, 3) }) : t("ul.resExact")];
    let warn = "";
    if (cal.mode === "free" && Math.abs(d.shear) > 0.5) warn += `<div class="hint ul-stale">${esc(t("ul.resShear", { deg: fmtN(d.shear, 3) }))}</div>`;
    if (d.mirrored) warn += `<div class="hint ul-stale">${esc(t("ul.resMirror"))}</div>`;
    if (r.worst >= 0) warn += `<div class="hint ul-stale">${esc(t("ul.resCheck", { n: r.points[r.worst].row + 1 }))}</div>`;
    out.innerHTML = `<div class="hint">${lines.map(esc).join("<br>")}</div>${warn}`;
  }
  const calAct = calAct_;

  // ---------- overlay on the drawing (outline, corner marks, X1… markers, tool rubber band) ----------
  function renderOverlay(){
    const view = OV(); if (!view) return;
    const old = view.querySelector("g.ul-ov"); if (old) old.remove();
    if (!tool && !cal) return;
    const g = el("g", { class: "ul-ov" }, view);
    const id = tool ? tool.id : cal.id, u = get(id); if (!u) return;
    const s = sizeOf(u), m = shownM(u), T = screenMatrix(m);
    const cs = [[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]].map(([a, b]) => M.apply(T, a, b));
    el("polygon", { points: cs.map(p => p.x + "," + p.y).join(" "), class: "ul-outline" }, g);
    if (tool) for (const p of cs) el("rect", { x: p.x - 4, y: p.y - 4, width: 8, height: 8, class: "ul-corner" }, g);
    if (cal){
      cal.rows.forEach((r, i) => {
        if (!M.fin(r.px)) return;
        const p = M.apply(T, r.px, r.py), bad = cal.res && cal.res.ok && cal.res.worst >= 0 && cal.res.points[cal.res.worst].row === i;
        el("path", { d: `M${p.x - 9} ${p.y}H${p.x + 9}M${p.x} ${p.y - 9}V${p.y + 9}`, class: "ul-x" + (bad ? " bad" : "") }, g);
        el("text", { x: p.x + 6, y: p.y - 6, class: "ul-x-lbl" + (bad ? " bad" : "") }, g).textContent = "X" + (i + 1);
      });
      // where each real position lands now (after the fit): a small circle at the typed position
      if (cal.res && cal.res.points) for (const p of cal.res.points) el("circle", { cx: sx(p.x), cy: sy(p.y), r: 4, class: "ul-real" }, g);
    }
    // the snap under the cursor (tools; Calibrate "Pick on drawing")
    if (hover && (tool || (cal && cal.pick && cal.pick.what === "real"))){
      const p = pickPoint(hover.px, hover.py, !!tool);
      if (p.kind !== "free"){ el("rect", { x: sx(p.x) - 6, y: sy(p.y) - 6, width: 12, height: 12, class: "ul-snap" }, g); if (p.label) el("text", { x: sx(p.x) + 9, y: sy(p.y) + 16, class: "ul-x-lbl" }, g).textContent = p.label; }
    }
    if (tool && tool.base){
      const b = { x: sx(tool.base.x), y: sy(tool.base.y) };
      el("circle", { cx: b.x, cy: b.y, r: 5, class: "ul-base" }, g);
      if (tool.ref) el("line", { x1: b.x, y1: b.y, x2: sx(tool.ref.x), y2: sy(tool.ref.y), class: "ul-rub ref" }, g);
      if (tool.cur && tool.stage === "dest") el("line", { x1: b.x, y1: b.y, x2: sx(tool.cur.x), y2: sy(tool.cur.y), class: "ul-rub" }, g);
    }
  }

  // a project was opened / closed: pictures are read again (a file may have changed or gone since)
  function reset(){
    for (const c of cache.values()){ if (c.g) c.g.remove(); if (c.url) URL.revokeObjectURL(c.url); }
    cache.clear(); sigList = ""; sigPal = ""; preview = null;
    if (tool || cal){ tool = null; cal = null; showBanner(""); }
  }

  return {
    place, renderList, apply, reset, attach, locate, pasteBlob, pasteButton, remove, rotateQuarter, setVisible, setLocked, setWhite, setOpacity,
    zoomTo, calibrate, startTool, endTool, key, leave, select, selId, get, list, cache, sizeOf,
    get tool(){ return tool; }, get cal(){ return cal; }
  };
})();

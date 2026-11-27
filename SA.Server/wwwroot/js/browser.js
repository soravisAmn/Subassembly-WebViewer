// Round 15: the Browser palette (docs/prompts/prompt-15-design.md section 5; server side SA.Server/Projects/BrowserApi.cs).
//   Toolbar (Add folder, Refresh, Collapse all, Search) → folder tree (roots: the open project, library and shared folders
//   from the machine setting) → path line of the selected folder → thumbnail grid of its .cs files → hint.
//   Lists names and thumbnails only: it never imports, runs or caches library code (M3 adds drag / copy into lib\).
//   Every request names a root id and a path relative to it; the page never sends a free path except "Add folder…".
"use strict";

// ---------- pure part (node: SA.Tests/js/browser.test.js) ----------
const BrowserModel = (() => {
  const KEY = "sa.browser";                     // tab storage: { sel, open[] } (the roots themselves are a machine setting)
  const key = (root, dir) => root + "|" + (dir || "");
  const split = k => { const i = String(k).indexOf("|"); return i < 0 ? { root: String(k), dir: "" } : { root: k.slice(0, i), dir: k.slice(i + 1) }; };
  function parentKey(k){
    const { root, dir } = split(k);
    if (!dir) return null;
    const i = dir.lastIndexOf("\\");
    return key(root, i < 0 ? "" : dir.slice(0, i));
  }
  const create = () => ({ roots: [], rootsError: null, nodes: {}, open: new Set(), sel: null, tile: null, search: null });
  const rootOf = (st, id) => st.roots.find(r => r.id === id) || null;
  // a node can be opened while it is not read yet, or when it has sub-folders
  const expandable = n => !n || !n.folders || n.folders.length > 0;

  // the tree as shown, depth first: roots, the children of open nodes, and a note row under an open node that is
  // loading or failed. Rows: { key, root, dir, name, depth, kind (project | library | shared | folder | note), open,
  // count, error, expandable } · notes: { key, kind: "note", depth, note: "loading" | "error", error }
  function rows(st){
    const out = [];
    const notes = (k, depth) => {
      const n = st.nodes[k];
      if (n && n.loading) out.push({ key: k + "#note", kind: "note", depth, note: "loading" });
      else if (n && n.error) out.push({ key: k + "#note", kind: "note", depth, note: "error", error: n.error });
    };
    const walk = (root, dir, depth) => {
      const n = st.nodes[key(root, dir)];
      if (!n || !n.folders) return notes(key(root, dir), depth);
      for (const f of n.folders){
        const k = key(root, f.dir), c = st.nodes[k];
        out.push({ key: k, root, dir: f.dir, name: f.name, depth, kind: "folder", open: st.open.has(k), count: f.count === undefined ? null : f.count,
                   error: null, expandable: expandable(c) });
        if (st.open.has(k)) walk(root, f.dir, depth + 1);
      }
    };
    for (const r of st.roots){
      const k = key(r.id, ""), gone = r.exists === false;
      out.push({ key: k, root: r.id, dir: "", name: r.name, depth: 0, kind: r.kind, open: !gone && st.open.has(k), count: null,
                 error: gone ? (r.error || "") : null, expandable: !gone && expandable(st.nodes[k]) });
      if (!gone && st.open.has(k)) walk(r.id, "", 1);
    }
    return out;
  }

  // path line of a folder: "Root\sub\dir" and the full path (tooltip)
  function pathLine(st, k){
    if (!k) return null;
    const { root, dir } = split(k), r = rootOf(st, root);
    if (!r) return null;
    const sep = /[\\/]$/.test(r.path) ? "" : "\\";
    return { text: r.name + (dir ? "\\" + dir : ""), full: r.path + (dir ? sep + dir : "") };
  }

  // tiles of the selected folder (null = not read yet / nothing selected)
  function tiles(st){
    if (!st.sel) return null;
    const n = st.nodes[st.sel];
    if (!n || !n.files) return null;
    const { root } = split(st.sel);
    return n.files.map(f => ({ key: key(root, f.file), root, file: f.file, name: f.name, hasPng: !!f.hasPng, size: f.size || 0 }));
  }

  // search results as a flat list: name + where (root name \ folder)
  function flatten(res){
    return ((res && res.results) || []).map(h => ({ key: key(h.root, h.file), root: h.root, file: h.file, name: h.name, hasPng: !!h.hasPng,
                                                    where: h.rootName + (h.dir ? "\\" + h.dir : "") }));
  }

  // keyboard in the tree → { sel?, open?, close? } (the page applies it; it loads a node it opens)
  function move(st, k){
    const list = rows(st).filter(r => r.kind !== "note");
    if (!list.length) return {};
    const i = list.findIndex(r => r.key === st.sel), cur = list[i];
    if (k === "ArrowDown") return { sel: list[i < 0 ? 0 : Math.min(i + 1, list.length - 1)].key };
    if (k === "ArrowUp") return { sel: list[i < 0 ? 0 : Math.max(i - 1, 0)].key };
    if (k === "Home") return { sel: list[0].key };
    if (k === "End") return { sel: list[list.length - 1].key };
    if (!cur) return { sel: list[0].key };
    if (k === "ArrowRight"){
      if (cur.expandable && !cur.open) return { open: cur.key };
      const next = list[i + 1];
      return next && next.depth > cur.depth ? { sel: next.key } : {};
    }
    if (k === "ArrowLeft"){
      if (cur.open) return { close: cur.key };
      const p = parentKey(cur.key);
      return p ? { sel: p } : {};
    }
    if (k === "Enter") return cur.open ? { close: cur.key } : cur.expandable ? { open: cur.key } : {};
    return {};
  }

  // Collapse all: every node closed, the selection goes up to its root
  function collapseAll(st){
    st.open.clear();
    if (st.sel) st.sel = key(split(st.sel).root, "");
  }

  const save = st => ({ sel: st.sel, open: [...st.open] });
  // restore the tab's selection / open nodes, keeping only keys of roots that exist now
  function restore(st, saved){
    const ok = k => typeof k === "string" && !!rootOf(st, split(k).root);
    if (saved && typeof saved === "object"){
      if (Array.isArray(saved.open)) for (const k of saved.open) if (ok(k)) st.open.add(k);
      if (ok(saved.sel)) st.sel = saved.sel;
    }
    prune(st);
  }
  // after the roots changed (added, removed, another project): forget what belongs to roots that are gone
  function prune(st){
    const ok = k => !!rootOf(st, split(k).root);
    for (const k of [...st.open]) if (!ok(k)) st.open.delete(k);
    for (const k of Object.keys(st.nodes)) if (!ok(k)) delete st.nodes[k];
    if (st.sel && !ok(st.sel)) st.sel = null;
    if (st.tile && !ok(st.tile)) st.tile = null;
  }
  // forget the nodes of one root (Refresh of a root, another project for the project root)
  function forget(st, root){
    for (const k of Object.keys(st.nodes)) if (split(k).root === root) delete st.nodes[k];
  }

  // ---------- M3: using an object (drag, double-click, Add to assembly) ----------
  const DRAG = "application/x-sa-browser";      // dataTransfer type of a dragged tile (never OS files)
  // what a drop / double-click may do now: needProject | readOnly | editing | add
  function useAction(c){
    if (!c || !c.hasProject) return "needProject";
    if (c.readOnly) return "readOnly";
    if (c.editing) return "editing";
    return "add";
  }
  // the dragged tile's data (text from dataTransfer) → { root, file, name } or null
  function parsePayload(s){
    let o;
    try{ o = JSON.parse(s); }catch{ return null; }
    if (!o || typeof o.root !== "string" || typeof o.file !== "string" || !/\.cs$/i.test(o.file)) return null;
    return { root: o.root, file: o.file, name: typeof o.name === "string" && o.name ? o.name : o.file.split("\\").pop() };
  }
  // target assembly of a drop on the workspace tree: the row's data-sel ({ type, asm?, item? }); null = the current assembly
  function dropAsm(sel, asmOfItem){
    if (sel && sel.asm) return sel.asm;
    if (sel && sel.item && typeof asmOfItem === "function"){ const a = asmOfItem(sel.item); if (a) return a.id; }
    return null;
  }
  // an answer of POST /api/browser/copy-in → what the page does next
  function copyOutcome(r){
    if (!r) return { kind: "error", msg: "" };
    if (r.needProject) return { kind: "needProject" };
    if (r.readOnly) return { kind: "readOnly" };
    if (!r.ok) return { kind: "error", msg: r.message || "" };
    if (r.conflict) return { kind: "ask" };
    return { kind: "add", file: r.file, origin: r.origin || null, status: r.status,
             banner: { copied: "browser.copiedIn", replaced: "browser.replacedIn", kept: "browser.keptIn" }[r.status] || null };
  }

  // ---------- M4: unified line diff for Update from library (read-only view) ----------
  // a = the project's copy, b = the library file. Hunks with `ctx` lines of context:
  //   [{ a, b (first line numbers, 1-based), lines: [{ op: " " | "-" | "+", text }] }]
  // Common head / tail are cut first; a very large middle (> 4 million cells) shows as removed + added instead of an LCS.
  const lines = s => String(s || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  function diffLines(oldText, newText, ctx = 3){
    const A = lines(oldText), B = lines(newText);
    let p = 0;
    while (p < A.length && p < B.length && A[p] === B[p]) p++;
    let s = 0;
    while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
    const a = A.slice(p, A.length - s), b = B.slice(p, B.length - s), n = a.length, m = b.length;
    let mid = [];
    if (n * m > 4e6) mid = [...a.map(t => ({ op: "-", text: t })), ...b.map(t => ({ op: "+", text: t }))];
    else {
      const w = m + 1, L = new Uint32Array((n + 1) * w);           // L[i][j] = LCS of a[i..] and b[j..]
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
        L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
      let i = 0, j = 0;
      while (i < n || j < m){
        if (i < n && j < m && a[i] === b[j]){ mid.push({ op: " ", text: a[i] }); i++; j++; }
        else if (i < n && (j >= m || L[(i + 1) * w + j] >= L[i * w + j + 1])){ mid.push({ op: "-", text: a[i] }); i++; }   // removed before added
        else { mid.push({ op: "+", text: b[j] }); j++; }
      }
    }
    const all = [...A.slice(0, p).map(t => ({ op: " ", text: t })), ...mid, ...A.slice(A.length - s).map(t => ({ op: " ", text: t }))];
    // line numbers, then group the changes with their context
    let la = 1, lb = 1;
    for (const x of all){ x.a = la; x.b = lb; if (x.op !== "+") la++; if (x.op !== "-") lb++; }
    const hunks = [];
    let cur = null, last = -1;
    all.forEach((x, k) => {
      if (x.op === " ") return;
      const from = Math.max(k - ctx, last + 1);
      if (!cur || from > last + 1){ cur = { a: all[from].a, b: all[from].b, lines: [] }; hunks.push(cur); }
      for (let q = Math.max(from, last + 1); q <= k; q++) cur.lines.push({ op: all[q].op, text: all[q].text });
      last = k;
      // trailing context, stopping at the next change (it continues this hunk)
      for (let q = k + 1; q <= Math.min(k + ctx, all.length - 1) && all[q].op === " "; q++){ cur.lines.push({ op: " ", text: all[q].text }); last = q; }
    });
    return hunks;
  }

  return { KEY, key, split, parentKey, create, rootOf, rows, pathLine, tiles, flatten, move, collapseAll, save, restore, prune, forget,
           DRAG, useAction, parsePayload, dropAsm, copyOutcome, diffLines };
})();
if (typeof module !== "undefined") module.exports = BrowserModel;

// ---------- page part ----------
const Browser = typeof document === "undefined" || typeof Edition === "undefined" || !Edition.on("browser") ? null : (() => {
  const M = BrowserModel, st = M.create();
  let built = false, loaded = false, restored = false, handle;
  let searchT = null, searchSeq = 0, rootsSeq = 0;
  const thumbs = new Map();          // tile key → blob URL of the grid shown now (freed when the grid source changes)
  let thumbSrc = null, observer = null;
  const ICON = { project: "◆", library: "▣", shared: "▣", folder: "📁" };
  const el = id => document.getElementById(id);
  const shown = () => typeof palShown !== "function" || palShown("browser");
  const persistTab = () => { try{ tabStore.set(M.KEY, M.save(st)); }catch{} };   // the Browser's own per-tab state

  async function getJ(url){
    const r = await fetch(url).catch(() => null);
    if (!r) return { ok: false, message: NO_SERVER };
    return r.json().catch(() => ({ ok: false, message: "HTTP " + r.status }));
  }
  async function postJ(url, body){
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }).catch(() => null);
    if (!r) return { ok: false, message: NO_SERVER };
    return r.json().catch(() => ({ ok: false, message: "HTTP " + r.status }));
  }
  const listUrl = k => { const { root, dir } = M.split(k); return `/api/browser/list?root=${encodeURIComponent(root)}&dir=${encodeURIComponent(dir)}`; };

  function build(){
    const pane = el("br-pane");
    if (!pane || built) return !!pane;
    built = true;
    pane.innerHTML = `
      <div class="br-bar">
        <button id="br-add" class="br-tb">＋</button><button id="br-refresh" class="br-tb">⟳</button><button id="br-collapse" class="br-tb">⊟</button>
        <input id="br-q" type="search" class="br-q" autocomplete="off" spellcheck="false">
      </div>
      <div id="br-tree" class="tree br-tree" tabindex="0" role="tree"></div>
      <div id="br-path" class="br-path"></div>
      <div id="br-grid" class="br-grid"></div>
      <div id="br-hint" class="br-hint"></div>`;
    el("br-add").title = t("browser.addTip"); el("br-add").setAttribute("aria-label", t("browser.add"));
    el("br-refresh").title = t("browser.refreshTip"); el("br-refresh").setAttribute("aria-label", t("browser.refresh"));
    el("br-collapse").title = t("browser.collapse"); el("br-collapse").setAttribute("aria-label", t("browser.collapse"));
    const q = el("br-q"); q.placeholder = t("browser.search"); q.title = t("browser.searchTip");
    el("br-add").onclick = addRoot;
    el("br-refresh").onclick = refreshAll;
    el("br-collapse").onclick = () => { M.collapseAll(st); persistTab(); draw(); };
    q.oninput = () => { clearTimeout(searchT); searchT = setTimeout(runSearch, 300); };
    q.onkeydown = e => { if (e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); clearSearch(); } };
    const tree = el("br-tree");
    tree.onclick = e => {
      const row = e.target.closest("[data-k]"); if (!row) return;
      const k = row.dataset.k;
      if (e.target.closest(".car")) toggle(k); else select(k);
    };
    tree.ondblclick = e => { const row = e.target.closest("[data-k]"); if (row) toggle(row.dataset.k); };
    tree.oncontextmenu = e => {
      const row = e.target.closest("[data-k]"); if (!row) return;
      e.preventDefault(); select(row.dataset.k); menu(e, row.dataset.k);
    };
    tree.onkeydown = e => {
      if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const a = M.move(st, e.key);
      if (a.open) toggle(a.open, true);
      else if (a.close) toggle(a.close, false);
      else if (a.sel) select(a.sel);
      const s = tree.querySelector(".tn.sel"); if (s && s.scrollIntoView) s.scrollIntoView({ block: "nearest" });
    };
    const grid = el("br-grid");
    const tileOf = e => { const x = e.target.closest(".br-tile[data-k]"); return x ? { el: x, f: gridItems.get(x.dataset.k) } : null; };
    const pick = x => { st.tile = x.el.dataset.k; grid.querySelectorAll(".on").forEach(y => y.classList.remove("on")); x.el.classList.add("on"); };
    grid.onclick = e => {
      const b = e.target.closest("[data-act]");
      if (b && b.dataset.act === "add") return addRoot();
      const x = tileOf(e); if (x) pick(x);
    };
    // M3: double-click = Add to assembly (current assembly); drag = drop on the workspace tree or the drawing
    grid.ondblclick = e => { const x = tileOf(e); if (x && x.f) useObject(x.f, null); };
    grid.ondragstart = e => {
      const x = tileOf(e); if (!x || !x.f) return;
      pick(x);
      e.dataTransfer.setData(M.DRAG, JSON.stringify({ root: x.f.root, file: x.f.file, name: x.f.name }));
      e.dataTransfer.effectAllowed = "copy";
    };
    grid.oncontextmenu = e => {
      const x = tileOf(e); if (!x || !x.f) return;
      e.preventDefault(); pick(x);
      const a = typeof curAsm === "function" ? curAsm() : null;
      openCtxList(e, [{ h: x.f.name },
        { label: a ? t("browser.addTo", { asm: a.name }) : t("browser.addToAsm"), cmd: () => useObject(x.f, null), disabled: M.useAction(useCtx()) !== "add" },
        { label: t("browser.copyPath"), cmd: () => copyPath(x.f.key) }]);
    };
    return true;
  }

  // ---------- M3: copy into <project>\lib\ and add to an assembly ----------
  const gridItems = new Map();       // tile key → { key, root, file, name, … } of the grid shown now
  const useCtx = () => ({ hasProject: !!(typeof WS === "function" && WS().path), readOnly: !!(typeof Proj !== "undefined" && Proj.readOnly),
                          editing: !!(typeof state !== "undefined" && state.editing) });
  const REFUSED = { needProject: "browser.saveFirst", readOnly: "browser.readOnly", editing: "browser.leaveEdit" };
  // the collision question: "use" | "replace" | null (Cancel / Esc / ×)
  function askConflict(name){
    return new Promise(resolve => {
      let done = false;
      const end = v => { if (done) return; done = true; dlg.onCancel = null; closeDialog(); resolve(v); };
      openDialog(t("browser.conflictTitle", { file: name }), b => {
        div("hint", esc(t("browser.conflictText", { file: name })), b);
        div("btns", null, b).append(btn(t("browser.useExisting"), () => end("use")), btn(t("browser.replace"), () => end("replace")),
                                    btn(t("common.cancel"), cancelDialog));
        dlg.onCancel = () => { if (!done){ done = true; resolve(null); } };
      });
    });
  }
  async function useObject(f, asmId){
    const act = M.useAction(useCtx());
    if (act !== "add"){ flashBanner(t(REFUSED[act])); return; }
    let mode = "ask";
    for (;;){
      const o = M.copyOutcome(await postJ("/api/browser/copy-in", { root: f.root, file: f.file, mode }));
      if (o.kind === "ask"){ const m = await askConflict(f.name); if (!m) return; mode = m; continue; }
      if (REFUSED[o.kind]){ flashBanner(t(REFUSED[o.kind])); return; }
      if (o.kind === "error"){ flashBanner(t("browser.copyFailed", { msg: o.msg })); return; }
      const asm = (asmId && asmById(asmId)) || curAsm();
      const props = { file: o.file };
      if (o.origin) props.origin = o.origin;
      loadSpecFromFile(addItem(props, asm));       // as Import .cs does (js/ui.js openImport)
      if (o.origin) setOrigin(o.file, o.origin);   // every item on this lib\ file shares one origin
      if (o.banner) flashBanner(t(o.banner, { file: o.file }));
      if (o.status !== "same" && o.status !== "inProject"){ M.forget(st, "project"); for (const k of st.open) if (M.split(k).root === "project") load(k); if (st.sel && M.split(st.sel).root === "project") load(st.sel); }
      return;
    }
  }
  // drop targets: the workspace tree (the assembly of the row under the pointer) and the drawing (current assembly)
  function dropZone(zone, asmOf){
    if (!zone) return;
    const ours = e => !!e.dataTransfer && [...e.dataTransfer.types].includes(M.DRAG);
    zone.addEventListener("dragover", e => { if (!ours(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; zone.classList.add("br-drop"); });
    zone.addEventListener("dragleave", e => { if (!zone.contains(e.relatedTarget)) zone.classList.remove("br-drop"); });
    zone.addEventListener("drop", e => {
      if (!ours(e)) return;
      e.preventDefault(); e.stopPropagation(); zone.classList.remove("br-drop");
      const p = M.parsePayload(e.dataTransfer.getData(M.DRAG));
      if (p) useObject(p, asmOf(e));
    });
  }
  dropZone(document.getElementById("tree"), e => {
    const row = e.target.closest && e.target.closest("[data-sel]");
    let sel = null;
    try{ sel = row ? JSON.parse(row.dataset.sel) : null; }catch{}
    return M.dropAsm(sel, typeof asmOfItem === "function" ? asmOfItem : null);
  });
  dropZone(document.getElementById("center"), () => null);

  // ---------- data ----------
  async function loadRoots(){
    const seq = ++rootsSeq;
    const r = await getJ("/api/browser/roots");
    if (seq !== rootsSeq) return;
    if (!r.ok){ st.rootsError = r.message || ""; st.roots = []; draw(); return; }
    st.rootsError = null;
    st.roots = r.roots || [];
    if (!restored){ restored = true; M.restore(st, tabStore.get(M.KEY)); } else M.prune(st);
    // a tab that never used the Browser: the first root is open and selected
    if (!st.sel && st.roots.length && !st.open.size){ const k = M.key(st.roots[0].id, ""); if (st.roots[0].exists !== false){ st.open.add(k); st.sel = k; } }
    draw();
    for (const k of new Set([...st.open, ...(st.sel ? [st.sel] : [])])) if (!st.nodes[k]) load(k);
  }
  async function load(k){
    const { root } = M.split(k), r = M.rootOf(st, root);
    if (!r || r.exists === false) return;
    const n = st.nodes[k];
    if (n && (n.loading || n.folders)) return;
    st.nodes[k] = { loading: true };
    draw();
    const res = await getJ(listUrl(k));
    if (st.nodes[k] && !st.nodes[k].loading) return;     // forgotten / refreshed meanwhile
    st.nodes[k] = res.ok ? { folders: res.folders || [], files: res.files || [] } : { error: res.message || "", timeout: !!res.timeout };
    draw();
  }
  function select(k){
    if (!k || k.endsWith("#note")) return;
    if (st.sel !== k){ st.sel = k; st.tile = null; }
    persistTab();
    if (typeof updateRibbon === "function") updateRibbon();    // Remove folder follows the selected root
    if (!st.nodes[k]) load(k);
    draw();
  }
  function toggle(k, want){
    const r = M.rootOf(st, M.split(k).root);
    if (!r || r.exists === false) return;
    const open = want === undefined ? !st.open.has(k) : want;
    if (open){ st.open.add(k); if (!st.nodes[k]) load(k); } else st.open.delete(k);
    persistTab(); draw();
  }
  function refreshAll(){
    st.nodes = {};
    clearThumbs();
    loadRoots();
    if (st.search && st.search.q && st.search.q.length >= 2) runSearch();
  }
  function refreshRoot(id){
    M.forget(st, id);
    clearThumbs();
    loadRoots();
  }

  async function addRoot(){
    const p = await SaHost.fileDialog({ title: t("browser.addTitle"), mode: "dir", start: (Proj.settings && Proj.settings.startEffective) || undefined });
    if (!p) return;
    const r = await postJ("/api/browser/roots", { op: "add", path: typeof p === "string" ? p : p.dir });
    if (!r.ok){ flashBanner(t("browser.addFailed", { msg: r.message || "" })); return; }
    st.roots = r.roots || st.roots;
    M.prune(st);
    if (r.root){ const k = M.key(r.root.id, ""); st.open.add(k); st.sel = k; st.tile = null; load(k); flashBanner(t("browser.added", { name: r.root.name })); }
    persistTab(); draw();
  }
  async function renameRoot(id){
    const r0 = M.rootOf(st, id); if (!r0) return;
    const n = prompt(t("browser.renamePrompt"), r0.name);
    if (n === null || !n.trim() || n.trim() === r0.name) return;
    const r = await postJ("/api/browser/roots", { op: "rename", id, name: n.trim() });
    if (!r.ok){ flashBanner(r.message || ""); return; }
    st.roots = r.roots || st.roots; draw();
  }
  async function removeRoot(id){
    const r0 = M.rootOf(st, id); if (!r0) return;
    if (!confirm(t("browser.removeConfirm", { name: r0.name }))) return;
    const r = await postJ("/api/browser/roots", { op: "remove", id });
    if (!r.ok){ flashBanner(r.message || ""); return; }
    st.roots = r.roots || st.roots;
    M.prune(st); persistTab(); draw();
  }
  async function copyPath(k){
    const p = M.pathLine(st, k); if (!p) return;
    let ok = false;
    try{ if (SaHost && SaHost.present && SaHost.nativeDialogs()) ok = await SaHost.copyText(p.full); }catch{}
    if (!ok){ try{ await navigator.clipboard.writeText(p.full); ok = true; }catch{} }
    if (ok) flashBanner(t("browser.copied"));
  }
  function menu(e, k){
    const { root, dir } = M.split(k), r = M.rootOf(st, root);
    if (!r) return;
    const list = [{ h: dir ? dir.split("\\").pop() : r.name }];
    if (!dir && r.kind !== "project") list.push({ label: t("browser.rename"), cmd: () => renameRoot(root) });
    list.push({ label: t("browser.refresh"), cmd: () => refreshRoot(root) });
    list.push({ label: t("browser.copyPath"), cmd: () => copyPath(k) });
    if (!dir && r.kind !== "project") list.push({ sep: true }, { label: t("browser.remove"), cmd: () => removeRoot(root) });
    openCtxList(e, list);
  }

  // ---------- M4: Save to library ----------
  // every item of the workspace that uses this file gets the new origin (the project file is then unsaved: ●)
  function setOrigin(file, origin){
    for (const it of allItems()) if (it.file && it.file.toLowerCase() === file.toLowerCase()) it.origin = origin;
    persist();                                   // core.js: workspace state (the project file becomes unsaved)
  }
  async function saveTo(id){
    const it = itemById(id);
    if (!it || !it.file){ flashBanner(t("browser.saveNoFile")); return; }
    if (drawingDirty(it)){ flashBanner(t("browser.saveDirty")); return; }
    if (!loaded){ loaded = true; await loadRoots(); }
    const libs = st.roots.filter(r => r.kind !== "project" && r.exists !== false);
    if (!libs.length){ flashBanner(t("browser.saveNoRoots")); return; }
    const file = it.file, base = file.split(/[\\/]/).pop();
    let root = libs[0].id, dir = "", made = new Set();
    openDialog(t("browser.saveTitle", { file: base }), b => {
      const rowRoot = div("row", `<label>${esc(t("browser.saveRoot"))}</label>`, b);
      const sel = document.createElement("select");
      sel.innerHTML = libs.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("");
      sel.onchange = () => { root = sel.value; dir = ""; go(); };
      rowRoot.appendChild(sel);
      div("pg-h", esc(t("browser.saveFolder")), b);
      const where = div("br-path br-save-path", "", b);
      const list = div("flist br-save-list", "", b);
      const rowName = div("row wide-row", `<label>${esc(t("browser.saveName"))}</label>`, b);
      const name = document.createElement("input"); name.type = "text"; name.className = "wide"; name.value = base;
      rowName.appendChild(name);
      const note = div("hint", "", b);
      div("btns", null, b).append(btn(t("common.save"), () => save()), btn(t("common.cancel"), cancelDialog));
      async function go(){
        const r = M.rootOf(st, root);
        where.textContent = r.name + (dir ? "\\" + dir : ""); where.title = (M.pathLine(st, M.key(root, dir)) || {}).full || "";
        list.innerHTML = "";
        if (dir) list.appendChild(btn("↑ ..", () => { dir = dir.includes("\\") ? dir.slice(0, dir.lastIndexOf("\\")) : ""; go(); }, false, t("browser.up")));
        list.appendChild(btn("＋ " + t("browser.newFolder"), () => {
          const n = (prompt(t("browser.newFolderPrompt"), "") || "").trim();
          if (!n) return;
          if (/[\\/:*?"<>|]/.test(n) || n.startsWith(".")){ note.textContent = t("fd.badName"); return; }
          dir = dir ? dir + "\\" + n : n; made.add(M.key(root, dir)); go();
        }));
        if (made.has(M.key(root, dir))) return;          // a folder made here exists only after Save
        const res = await getJ(listUrl(M.key(root, dir)));
        if (!res.ok){ note.textContent = t("browser.readFailed", { msg: res.message || "" }); return; }
        for (const f of res.folders || []) list.appendChild(btn("📁 " + f.name, () => { dir = f.dir; go(); }));
      }
      async function save(mode){
        const n = name.value.trim();
        if (!n || /[\\/:*?"<>|]/.test(n)){ note.textContent = t("fd.badName"); return; }
        const r = await postJ("/api/browser/save-to", { file, root, dir, name: n, mode: mode || "ask" });
        if (!r.ok){ note.textContent = t("browser.saveFailed", { msg: r.message || "" }); return; }
        if (r.conflict){
          if (confirm(t(r.status === "same" ? "browser.saveExistsSame" : "browser.saveExistsDiff", { file: r.file }))) save("replace");
          return;
        }
        closeDialog();
        setOrigin(file, r.origin);
        flashBanner(t("browser.saved", { file: r.file, root: M.rootOf(st, root).name }));
        M.forget(st, root); if (built && shown()) loadRoots();
      }
      go();
    });
  }

  // ---------- M4: Update from library ----------
  const CUT = 400;                                 // long lines (the sa-spec line) are cut in the view
  function diffHtml(hunks){
    if (!hunks.length) return `<div class="br-diff-same">${esc(t("browser.diffSame"))}</div>`;
    return hunks.map(h => `<div class="br-hunk">@@ −${h.a} +${h.b} @@</div>` + h.lines.map(l => {
      const text = l.text.length > CUT ? l.text.slice(0, CUT) + " …" : l.text;
      return `<div class="br-dl${l.op === "+" ? " add" : l.op === "-" ? " del" : ""}"><span>${l.op === " " ? "&nbsp;" : l.op === "-" ? "−" : "+"}</span>${esc(text) || "&nbsp;"}</div>`;
    }).join("")).join("");
  }
  // ids = item ids to check (null = every item with an origin); one section per file
  async function update(ids){
    const items = allItems().filter(it => it.file && it.origin && (!ids || ids.includes(it.id)));
    const files = [...new Map(items.map(it => [it.file.toLowerCase(), it])).values()];
    openDialog(t("browser.updTitle"), b => {
      $("modal").firstElementChild.classList.add("wide");
      if (!files.length){ div("empty", esc(t("browser.updNone")), b); div("btns", null, b).append(btn(t("dlg.close"), closeDialog)); return; }
      for (const it of files) section(b, it.file, it.origin);
      div("btns", null, b).append(btn(t("dlg.close"), closeDialog));
    });
  }
  function section(b, file, origin, rootId){
    const box = div("br-upd", "", b);
    const from = origin.root + "\\" + origin.path;
    const head = div("br-upd-h", esc(t("browser.updFrom", { file, from })), box);
    head.title = from;
    const body = div("br-upd-b", esc(t("browser.updChecking")), box);
    (async () => {
      const r = await postJ("/api/browser/update", { op: "check", file, origin, ...(rootId ? { root: rootId } : {}) });
      body.innerHTML = "";
      if (!r.ok){ div("hint err", esc(t("browser.updFailed", { msg: r.message || "" })), body); return; }
      if (r.state === "upToDate"){ div("hint", esc(t("browser.updUpToDate")), body); return; }
      if (r.state === "noLib"){ div("hint err", esc(t("browser.updFailed", { msg: r.message || "" })), body); return; }
      if (r.state === "noRoot" || r.state === "missing"){
        div("hint err", esc(r.state === "noRoot" ? t("browser.updNoRoot", { root: origin.root }) : t("browser.updMissing", { msg: r.message || "" })), body);
        const libs = st.roots.filter(x => x.kind !== "project" && x.exists !== false);
        if (!libs.length) return;
        const row = div("row", "", body), sel = document.createElement("select");
        sel.innerHTML = libs.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
        row.append(sel, btn(t("browser.locate"), () => { box.remove(); section(b, file, origin, sel.value); }));
        return;
      }
      // changed: diff + Accept / Skip (Replace my changes when the project's copy was edited)
      div("hint" + (r.libEdited ? " warn" : ""), esc(t(r.libEdited ? "browser.updEdited" : "browser.updChanged")), body);
      div("br-diff-legend", esc(t("browser.diffLegend")), body);
      div("br-diff", diffHtml(M.diffLines(r.lib, r.source)), body);
      const btns = div("btns", null, body);
      const go = async () => {
        const o = { ...origin, root: r.rootName };
        const a = await postJ("/api/browser/update", { op: "accept", file, origin: o, root: r.root, expectSha: r.sourceSha, force: !!r.libEdited });
        if (!a.ok){ div("hint err", esc(t("browser.updFailed", { msg: a.message || "" })), body); return; }
        setOrigin(file, a.origin);
        for (const it of allItems()) if (it.file && it.file.toLowerCase() === file.toLowerCase()) loadSpecFromFile(it).then(() => { if (typeof run === "function") run(); }).catch(() => {});
        body.innerHTML = ""; div("hint", esc(t("browser.updated", { file })), body);
        M.forget(st, "project"); if (built && shown()) loadRoots();
      };
      btns.append(btn(t(r.libEdited ? "browser.replaceMine" : "browser.accept"), go), btn(t("browser.skip"), () => { body.innerHTML = ""; div("hint", esc(t("browser.skipped")), body); }));
    })();
  }
  // right-click entries of a workspace item (js/ui.js ctxItems)
  function itemMenu(it){
    return [{ label: t("browser.saveTo"), cmd: () => saveTo(it.id), disabled: !it.file || !!state.editing },
            { label: t("browser.updateFrom"), cmd: () => update([it.id]), disabled: !it.origin || !!state.editing }];
  }

  // ---------- search ----------
  async function runSearch(){
    const q = (el("br-q").value || "").trim();
    if (!q){ clearSearch(true); return; }
    const seq = ++searchSeq;
    if (q.length < 2){ st.search = { q, short: true }; draw(); return; }
    st.search = { q, loading: true }; draw();
    const r = await getJ("/api/browser/search?q=" + encodeURIComponent(q));
    if (seq !== searchSeq) return;
    st.search = r.ok ? { q, items: M.flatten(r), truncated: !!r.truncated, timeout: !!r.timeout, max: r.max || 500 } : { q, error: r.message || "" };
    draw();
  }
  function clearSearch(keepText){
    searchSeq++; clearTimeout(searchT);
    if (!keepText && el("br-q")) el("br-q").value = "";
    st.search = null; draw();
  }

  // ---------- thumbnails (fetched with the page token, shown as blob URLs) ----------
  function clearThumbs(){
    for (const u of thumbs.values()) if (u) try{ URL.revokeObjectURL(u); }catch{}
    thumbs.clear();
    if (observer) observer.disconnect();
  }
  async function loadThumb(box){
    const k = box.dataset.thumb;
    if (!k || box.dataset.loaded) return;
    box.dataset.loaded = "1";
    if (thumbs.has(k)) return showThumb(box, thumbs.get(k));
    const { root, dir: file } = M.split(k);
    const r = await fetch(`/api/browser/thumb?root=${encodeURIComponent(root)}&file=${encodeURIComponent(file)}`).catch(() => null);
    const url = r && r.ok ? URL.createObjectURL(await r.blob()) : null;
    thumbs.set(k, url);
    showThumb(box, url);
  }
  function showThumb(box, url){
    if (!url){ box.classList.add("none"); box.textContent = t("browser.noImage"); return; }
    const img = new Image(); img.alt = ""; img.src = url; img.draggable = false;
    box.textContent = ""; box.appendChild(img);
  }
  function watchThumbs(grid){
    const boxes = grid.querySelectorAll("[data-thumb]");
    if (typeof IntersectionObserver === "undefined"){ boxes.forEach(loadThumb); return; }
    if (!observer) observer = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting){ observer.unobserve(e.target); loadThumb(e.target); } }, { root: grid, rootMargin: "120px" });
    boxes.forEach(b => observer.observe(b));
  }

  // ---------- drawing ----------
  function drawTree(){
    const tree = el("br-tree");
    if (st.rootsError != null){ tree.innerHTML = `<div class="br-note err">${esc(t("browser.failed", { msg: st.rootsError }))}</div>`; return; }
    if (!st.roots.length){ tree.innerHTML = ""; return; }
    tree.innerHTML = M.rows(st).map(r => {
      const pad = `style="padding-left:${6 + r.depth * 14}px"`;
      if (r.kind === "note")
        return `<div class="br-note${r.note === "error" ? " err" : ""}" ${pad}>${r.note === "loading" ? esc(t("browser.loading")) : "⚠ " + esc(t("browser.readFailed", { msg: r.error }))}</div>`;
      const isRoot = r.depth === 0, root = M.rootOf(st, r.root);
      const tip = isRoot ? t("browser.rootTip", { kind: t("browser.kind." + r.kind), path: root.path }) : (M.pathLine(st, r.key) || {}).full || "";
      const meta = isRoot ? (r.error != null ? `<span class="meta warn">⚠ ${esc(t("browser.unreachable"))}</span>` : "")
        : r.count == null ? `<span class="meta" title="${esc(t("browser.countSlow"))}">…</span>` : `<span class="meta" title="${esc(t("browser.countTip"))}">${r.count}</span>`;
      return `<div class="tn br-row${isRoot ? " br-root" : ""}${r.key === st.sel ? " sel" : ""}${r.error != null ? " br-gone" : ""}" data-k="${esc(r.key)}" role="treeitem"` +
        ` aria-level="${r.depth + 1}"${r.expandable ? ` aria-expanded="${r.open}"` : ""} title="${esc(isRoot && r.error ? r.error : tip)}" ${pad}>` +
        `<span class="car">${r.expandable ? (r.open ? "▾" : "▸") : ""}</span><span class="ic br-${r.kind}">${ICON[r.kind] || ICON.folder}</span>` +
        `<span class="nm">${esc(r.name)}</span>${meta}</div>`;
    }).join("");
  }
  function drawPath(){
    const p = el("br-path"), line = st.search ? null : M.pathLine(st, st.sel);
    p.textContent = line ? line.text : "";
    p.title = line ? line.full : "";
  }
  function tileHtml(f, where){
    const tip = t("browser.fileTip", { file: f.file, size: (f.size / 1024).toFixed(1) });
    const img = f.hasPng ? `<div class="br-img" data-thumb="${esc(f.key)}"></div>` : `<div class="br-img none">${esc(t("browser.noImage"))}</div>`;
    gridItems.set(f.key, f);
    return `<div class="br-tile${f.key === st.tile ? " on" : ""}" data-k="${esc(f.key)}" draggable="true" title="${esc((where ? f.name + " · " + where : tip) + "\n" + t("browser.tileHint"))}">${img}` +
      `<div class="br-name">${esc(f.name)}</div>${where ? `<div class="br-where">${esc(where)}</div>` : ""}</div>`;
  }
  function drawGrid(){
    const grid = el("br-grid");
    const src = st.search ? "q:" + st.search.q : "f:" + (st.sel || "");
    if (src !== thumbSrc){ clearThumbs(); thumbSrc = src; }
    gridItems.clear();
    grid.classList.remove("br-list");
    const note = (text, cls) => { grid.innerHTML = `<div class="br-empty${cls ? " " + cls : ""}">${text}</div>`; };
    if (st.search){
      const s = st.search;
      if (s.short) return note(esc(t("browser.searchShort")));
      if (s.loading) return note(esc(t("browser.searching")));
      if (s.error != null) return note("⚠ " + esc(s.error), "err");
      if (!s.items.length) return note(esc(t("browser.searchNone", { q: s.q })) + (s.timeout ? "<br>" + esc(t("browser.searchTimeout")) : ""));
      const head = esc(s.truncated ? t("browser.searchMore", { n: s.items.length }) : t("browser.searchCount", { n: s.items.length })) +
        (s.timeout ? " " + esc(t("browser.searchTimeout")) : "");
      grid.classList.add("br-list");
      grid.innerHTML = `<div class="br-count">${head}</div>` + s.items.map(f => tileHtml(f, f.where)).join("");
      return watchThumbs(grid);
    }
    if (st.rootsError != null) return note("");
    if (!st.roots.length) return note(`${esc(t("browser.empty"))}<br><button data-act="add">${esc(t("browser.add"))}</button>`);
    if (!st.sel) return note(esc(t("browser.noSelection")));
    const n = st.nodes[st.sel];
    if (!n || n.loading) return note(esc(t("browser.loading")));
    if (n.error != null) return note("⚠ " + esc(t("browser.readFailed", { msg: n.error })), "err");
    const list = M.tiles(st);
    if (!list.length) return note(esc(t("browser.noFiles")));
    grid.innerHTML = list.map(f => tileHtml(f)).join("");
    watchThumbs(grid);
  }
  function drawHint(){
    const ws = typeof WS === "function" ? WS() : {};
    el("br-hint").textContent = ws.path ? t("browser.hint", { project: projBaseName() }) : t("browser.hintNoProject");
  }
  function draw(){
    if (!built || !shown()) return;
    drawTree(); drawPath(); drawGrid(); drawHint();
  }

  // the palette came into view (js/dock.js refresh) or the tab's project changed
  function render(){
    if (!shown() || !build()) return;
    if (!loaded){ loaded = true; loadRoots(); }
    draw();
  }
  // Proj.use (core.js): another project (or none) in this tab → the project root changes
  function sync(){
    const h = typeof Proj !== "undefined" ? Proj.handle : null;
    if (h === handle) return;
    handle = h;
    M.forget(st, "project");
    if (loaded){ loaded = false; render(); }
  }
  // Settings dialog (js/project.js openSettings): "Browser folders" — rename, remove, add; each change is saved at once
  function settingsSection(b){
    div("pg-h", esc(t("browser.setTitle")), b);
    const box = div("br-set", "", b);
    div("hint", esc(t("browser.setHint")), b);
    const apply = r => { st.roots = r.roots || st.roots; M.prune(st); persistTab(); draw(); paint(); };
    async function paint(){
      if (!loaded){ loaded = true; await loadRoots(); }
      box.innerHTML = "";
      const libs = st.roots.filter(r => r.kind !== "project");
      if (!libs.length) div("hint", esc(t("browser.empty")), box);
      for (const r of libs){
        const row = div("br-set-row", "", box);
        const name = document.createElement("input"); name.type = "text"; name.value = r.name; name.maxLength = 60; name.title = t("browser.renamePrompt");
        name.onchange = async () => {
          const v = name.value.trim();
          if (!v || v === r.name){ name.value = r.name; return; }
          const x = await postJ("/api/browser/roots", { op: "rename", id: r.id, name: v });
          if (!x.ok){ alert(x.message || ""); name.value = r.name; return; }
          apply(x);
        };
        const p = div("br-set-path", esc(r.path) + (r.exists === false ? ` <span class="warn">⚠ ${esc(t("browser.unreachable"))}</span>` : ""), null);
        p.title = r.path;
        const x = btn("×", async () => {
          if (!confirm(t("browser.removeConfirm", { name: r.name }))) return;
          const y = await postJ("/api/browser/roots", { op: "remove", id: r.id });
          if (!y.ok){ alert(y.message || ""); return; }
          apply(y);
        }, false, t("browser.remove"));
        row.append(name, p, x);
      }
      div("btns", null, box).appendChild(btn(t("browser.add"), async () => { await addRoot(); paint(); }));
    }
    paint();
  }

  // ribbon (js/commands.js): the selected palette root when it is a stored (removable) one
  function selectedStoredRoot(){
    if (!st.sel) return null;
    const r = M.rootOf(st, M.split(st.sel).root);
    return r && r.kind !== "project" ? r.id : null;
  }
  return { render, sync, saveTo, update, itemMenu, addRoot, refresh: refreshAll, removeSelectedRoot: () => { const id = selectedStoredRoot(); if (id) removeRoot(id); },
           selectedStoredRoot, settingsSection, get state(){ return st; } };
})();

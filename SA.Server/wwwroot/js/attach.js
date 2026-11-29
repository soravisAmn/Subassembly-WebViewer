// Chat attachments (round 11b, docs/prompts/prompt-11b-design.md): images and text files attached to a chat message.
//   AttachCore = pure rules (node: SA.Tests/js/attach.test.js): type by content, limits, resize sizes, ids, names.
//   ChatAttach = page memory: the pending tray and every attachment's data by id ("A1", "A2", ...), read later by
//   the MCP tool sa_attachment (M2). Images are re-drawn on a canvas (drops EXIF / GPS) and resized; nothing is uploaded here.
"use strict";

const AttachCore = (() => {
  const MB = 1024 * 1024;
  const LIMITS = {
    perMessage: 4, fileBytes: 5 * MB, totalBytes: 8 * MB,   // before resizing (user decision 3)
    textBytes: 200 * 1024,                                  // decision 4
    imageBudget: 1.5 * MB,                                  // after encoding (design 2, question 1)
    steps: [1568, 1280, 1024],                              // long edge tried in turn; below 1568 = a notice (addition A1)
    nameMax: 80
  };
  const TEXT_EXT = [".cs", ".txt", ".csv", ".json", ".md", ".dxf"];

  // Image type by magic bytes, never by the file name. null = not a supported image.
  function sniff(b){
    const at = (i, xs) => xs.every((x, k) => b[i + k] === x);
    if (b.length >= 8 && at(0, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return "image/png";
    if (b.length >= 3 && at(0, [0xFF, 0xD8, 0xFF])) return "image/jpeg";
    if (b.length >= 12 && at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "image/webp";
    return null;
  }
  const extOf = name => { const m = /\.[^.\\/]+$/.exec(String(name || "")); return m ? m[0].toLowerCase() : ""; };

  // UTF-8 text without NUL (BOM removed); null = not text
  function decodeText(b){
    if (b.includes(0)) return null;
    let s;
    try{ s = new TextDecoder("utf-8", { fatal: true }).decode(b); }catch{ return null; }
    return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
  }

  // → { kind: "image", mime } | { kind: "text", mime: "text/plain", text } | { error: "type" | "notText" | "tooLarge" }
  function classify(bytes, name){
    const mime = sniff(bytes);
    if (mime) return { kind: "image", mime };
    if (!TEXT_EXT.includes(extOf(name))) return { error: "type" };
    if (bytes.length > LIMITS.textBytes) return { error: "tooLarge", limit: "200 KB" };
    const text = decodeText(bytes);
    return text == null ? { error: "notText" } : { kind: "text", mime: "text/plain", text };
  }

  // Before reading a file: count, per-file and per-message size. count / total = what the tray already holds.
  // left = room in the project's {name}.chat-files\ (50 MB guard, M3); null / undefined = not saved to disk (no check)
  function precheck(size, count, total, left){
    if (count >= LIMITS.perMessage) return { error: "tooMany" };
    if (size > LIMITS.fileBytes) return { error: "tooLarge", limit: "5 MB" };
    if (total + size > LIMITS.totalBytes) return { error: "total" };
    if (left != null && total + Math.min(size, LIMITS.imageBudget) > left) return { error: "disk" };
    return null;
  }

  // Sizes to try for an image w x h: long edge 1568, then 1280, 1024; never larger than the original.
  // reduced = this size is below 1568 px only to fit the byte budget (the chat says so: addition A1).
  function sizes(w, h){
    const long = Math.max(w, h), out = [];
    for (const L of LIMITS.steps){
      const k = Math.min(1, L / long), s = { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), long: Math.min(L, long), reduced: L < LIMITS.steps[0] && long > L };
      if (!out.some(o => o.w === s.w && o.h === s.h)) out.push(s);
    }
    return out;
  }
  // JPEG photos stay JPEG; PNG and WebP become PNG (line art and screenshots stay sharp)
  const outMime = mime => mime === "image/jpeg" ? "image/jpeg" : "image/png";

  // Display name: no control characters or path, at most 80 characters
  function cleanName(name){
    let s = String(name || "").replace(/[\u0000-\u001f\u007f]/g, "").split(/[\\/]/).pop().trim();
    if (s.length > LIMITS.nameMax){ const e = extOf(s); s = s.slice(0, LIMITS.nameMax - e.length - 1) + "…" + e; }
    return s || "attachment";
  }
  // Next id after every A<n> already used in this project's chat (never reused, also after New chat: question 5)
  function nextId(used){
    let n = 0;
    for (const id of used){ const m = /^A(\d+)$/.exec(id || ""); if (m) n = Math.max(n, +m[1]); }
    return "A" + (n + 1);
  }
  function fmtSize(n){
    if (n < 1024) return n + " B";
    if (n < MB) return Math.max(1, Math.round(n / 1024)) + " KB";
    return (n / MB).toFixed(1) + " MB";
  }
  // Metadata kept on a message and in the history (no bytes)
  function meta(a){
    const o = { id: a.id, name: a.name, kind: a.kind, mime: a.mime, size: a.size };
    if (a.kind === "image"){ o.w = a.w; o.h = a.h; if (a.reduced) o.reduced = a.reduced; }
    return o;
  }
  // A metadata entry read from a history file: only known fields, sane values; null = dropped
  function cleanMeta(a){
    if (!a || typeof a !== "object" || !/^A\d{1,6}$/.test(a.id || "") || !["image", "text"].includes(a.kind)) return null;
    const o = { id: a.id, name: cleanName(a.name), kind: a.kind, mime: String(a.mime || "").slice(0, 40), size: Math.max(0, +a.size || 0) };
    if (a.kind === "image"){ o.w = Math.max(0, +a.w || 0); o.h = Math.max(0, +a.h || 0); if (+a.reduced > 0) o.reduced = +a.reduced; }
    return o;
  }
  // sa_attachment (M2): a text file in parts of 40 000 characters, so a result never passes Claude Code's
  // 50 000-character limit (bigger results go to a file the chat cannot read). Every part states range, total, next offset (A2).
  const PART = 40000;
  function textPart(a, offset){
    const text = a.text, total = text.length;
    const from = Math.min(Math.max(0, Math.floor(+offset || 0)), total);
    let to = Math.min(total, from + PART);
    if (to < total && /[\ud800-\udbff]/.test(text[to - 1])) to--;      // never split a surrogate pair
    const next = to < total ? `next offset ${to}` : "next offset: none (end of file)";
    return `${a.id} "${a.name}" (text file, chars ${from}-${to} of ${total}, ${next})\n` + text.slice(from, to)
      + (to < total ? `\n[chars ${from}-${to} of ${total}; the rest is not shown: call sa_attachment with offset=${to}]` : "");
  }
  // sa_attachment for an id the chat does not have
  const missing = (id, ids) => `No attachment ${id} in this chat. Attachments: ${ids.length ? ids.join(", ") : "none"}.`;
  // image result for McpHost.Forward: base64 + type, first line names it
  function imagePart(a){
    const m = /^data:([^;,]+);base64,(.*)$/.exec(a.url || "");
    if (!m) return null;
    return { text: `${a.id} "${a.name}" (image, ${a.w}x${a.h} px)`, image: m[2], mime: m[1] };
  }
  return { LIMITS, TEXT_EXT, PART, sniff, decodeText, classify, precheck, sizes, outMime, cleanName, nextId, fmtSize, meta, cleanMeta, textPart, missing, imagePart };
})();
if (typeof module !== "undefined") module.exports = AttachCore;

// ---------- browser part ----------
const ChatAttach = typeof window === "undefined" ? null : (() => {
  const store = new Map();      // id → { id, name, kind, mime, size, w, h, reduced?, url (images: data URL), text (text files) }
  let tray = [];                // pending: { key, status: "busy" | "ok" | "error", id?, name, error? }
  let keys = 0, usedIds = () => [], changed = () => {}, rerender = () => {}, diskLeft = () => null;
  const gone = new Set(), loading = new Map();   // M3: ids not on disk either / being fetched from {name}.chat-files\
  const waiting = new Set();    // ids messageHtml already waits for (one redraw callback each)
  let redrawT = null;
  const redrawSoon = () => { if (!redrawT) redrawT = setTimeout(() => { redrawT = null; rerender(); }); };

  function init(opts){ usedIds = opts.usedIds; changed = opts.changed; rerender = opts.rerender || rerender; diskLeft = opts.diskLeft || diskLeft; }
  // another project in the tab: ids are per project, so nothing of the old one may stay
  function reset(){ store.clear(); tray = []; gone.clear(); loading.clear(); waiting.clear(); changed(); }
  const ids = () => [...usedIds(), ...store.keys()];
  const busy = () => tray.some(x => x.status === "busy");
  const ready = () => tray.filter(x => x.status === "ok");

  async function add(files){
    for (const f of Array.from(files || [])){
      const name = AttachCore.cleanName(f.name || (f.type === "image/png" ? "pasted.png" : "pasted"));
      const holding = tray.filter(x => x.status !== "error");
      const pre = AttachCore.precheck(f.size, holding.length, holding.reduce((n, x) => n + (x.inSize || 0), 0), diskLeft());
      const e = { key: ++keys, status: pre ? "error" : "busy", name, inSize: f.size, error: pre ? errText(pre, name) : null };
      tray.push(e);
      changed();
      if (!pre) read(f, e).then(changed);
    }
  }

  async function read(f, e){
    try{
      const bytes = new Uint8Array(await f.arrayBuffer());
      const c = AttachCore.classify(bytes, e.name);
      if (c.error) return fail(e, errText(c, e.name));
      const id = AttachCore.nextId(ids().concat(tray.filter(x => x.id).map(x => x.id)));
      e.id = id;                                            // reserved now (no await before), so two files never share an id
      let a;
      if (c.kind === "text") a = { id, name: e.name, kind: "text", mime: c.mime, size: new TextEncoder().encode(c.text).length, text: c.text };
      else a = await image(f, c.mime, id, e.name);
      if (!a) return fail(e, t("chat.att.stillLarge", { name: e.name }));
      if (e.status === "gone") return;                      // removed from the tray while reading
      store.set(id, a);
      Object.assign(e, { status: "ok", reduced: a.reduced });
    }catch{
      fail(e, t("chat.att.unreadable", { name: e.name }));
    }
  }
  function fail(e, msg){ if (e.status !== "gone") Object.assign(e, { status: "error", error: msg, id: undefined }); }

  // re-draw (drops metadata), resize to the first size that fits the budget; null = still too large at 1024 px
  async function image(f, mime, id, name){
    const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
    const out = AttachCore.outMime(mime);
    try{
      for (const s of AttachCore.sizes(bmp.width, bmp.height)){
        const cv = document.createElement("canvas");
        cv.width = s.w; cv.height = s.h;
        const g = cv.getContext("2d");
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
        if (out === "image/jpeg"){ g.fillStyle = "#fff"; g.fillRect(0, 0, s.w, s.h); }
        g.drawImage(bmp, 0, 0, s.w, s.h);
        const blob = await new Promise(r => cv.toBlob(r, out, 0.9));
        if (!blob || blob.size > AttachCore.LIMITS.imageBudget) continue;
        const url = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
        return { id, name, kind: "image", mime: out, size: blob.size, w: s.w, h: s.h, reduced: s.reduced ? s.long : 0, url };
      }
      return null;
    }finally{ bmp.close(); }
  }

  function errText(c, name){
    switch (c.error){
      case "tooMany": return t("chat.att.tooMany", { n: AttachCore.LIMITS.perMessage });
      case "tooLarge": return t("chat.att.tooLarge", { name, limit: c.limit });
      case "total": return t("chat.att.total", { name });
      case "notText": return t("chat.att.notText", { name });
      case "disk": return t("chat.att.disk");
      default: return t("chat.att.type", { name });
    }
  }

  function remove(key){
    const e = tray.find(x => x.key === key);
    if (!e) return;
    if (e.id) store.delete(e.id);
    e.status = "gone";
    tray = tray.filter(x => x !== e);
    changed();
  }
  // on Send: the metadata of the ready attachments; the tray (errors too) is emptied
  function take(){
    const out = ready().map(x => AttachCore.meta(store.get(x.id)));
    tray = [];
    changed();
    return out;
  }
  const get = id => store.get(id) || null;

  // ---- M3: {name}.chat-files\ (SA.Engine/Ai/ChatFiles.cs) ----
  // after a reload: the copy on disk; null = not there (the chip says "not available", sa_attachment answers "No attachment")
  function ensure(id){
    if (store.has(id)) return Promise.resolve(store.get(id));
    if (gone.has(id)) return Promise.resolve(null);
    if (!loading.has(id)) loading.set(id, fetch("/api/ai/attachment?id=" + encodeURIComponent(id)).then(r => r.ok ? r.json() : null).catch(() => null).then(r => {
      loading.delete(id);
      if (!r || !r.ok){ gone.add(id); return null; }
      const m = metaOf(id) || { name: id };
      const a = r.kind === "image"
        ? { id, name: m.name, kind: "image", mime: r.mime, size: m.size || 0, w: m.w || 0, h: m.h || 0, reduced: m.reduced || 0, url: `data:${r.mime};base64,${r.data}` }
        : { id, name: m.name, kind: "text", mime: "text/plain", size: m.size || 0, text: r.text };
      store.set(id, a);
      return a;
    }));
    return loading.get(id);
  }
  let metaOf = () => null;
  // stores the copy beside the history (called by the chat's save); → { ok, message }
  async function upload(a){
    const body = { id: a.id, name: a.name, kind: a.kind };
    if (a.kind === "image") body.data = (/^data:[^,]*;base64,(.*)$/.exec(a.url) || [])[1] || ""; else body.text = a.text;
    return fetch("/api/ai/attachment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(r => r.json()).catch(() => ({ ok: false, message: NO_SERVER }));
  }

  // ---- tray HTML (chips above the input) ----
  function trayHtml(){
    const esc = ChatCore.esc;
    return tray.map(e => {
      const a = e.id ? store.get(e.id) : null;
      const x = `<button class="ghost chat-att-x" data-key="${e.key}" aria-label="${esc(t("chat.att.remove"))}" title="${esc(t("chat.att.remove"))}">×</button>`;
      if (e.status === "error") return `<div class="chat-att err">${x}<span>${esc(e.error)}</span></div>`;
      if (e.status === "busy") return `<div class="chat-att busy">${x}<span>${esc(e.name)} · ${esc(t("chat.att.processing"))}</span></div>`;
      return `<div class="chat-att" data-aid="${esc(a.id)}" title="${esc(a.name)}">${x}${a.kind === "image"
        ? `<img src="${esc(a.url)}" alt="${esc(a.name)}">` : `<span class="chat-att-icon" aria-hidden="true">📄</span>`}
        <span class="chat-att-name">${esc(a.name)}<br><small>${esc(info(a))}</small></span>
        ${a.reduced ? `<span class="chat-att-warn">${esc(t("chat.att.reduced", { px: a.reduced }))}</span>` : ""}</div>`;
    }).join("");
  }
  const info = a => a.kind === "image" ? `${a.w}×${a.h} · ${AttachCore.fmtSize(a.size)}` : AttachCore.fmtSize(a.size);

  // ---- under a sent user message ----
  function messageHtml(list){
    if (!list || !list.length) return "";
    const esc = ChatCore.esc;
    return `<div class="chat-atts">${list.map(m => {
      const a = store.get(m.id);
      if (!a && !gone.has(m.id)){                           // after a reload: fetched from disk, then drawn again
        // one wait per id and one coalesced redraw: a callback per render per pending id doubled the renders with
        // every image (20 images = ~2^20 renders, the page hung at start-up)
        if (!waiting.has(m.id)){ waiting.add(m.id); ensure(m.id).then(x => { waiting.delete(m.id); if (x) redrawSoon(); }); }
        return `<span class="chat-file missing" title="${esc(m.name)}">${esc(m.id)} · ${esc(m.name)} · ${esc(t("chat.att.loading"))}</span>`;
      }
      if (!a) return `<span class="chat-file missing" title="${esc(m.name)}">${esc(m.id)} · ${esc(m.name)} · ${esc(t("chat.att.missing"))}</span>`;
      if (a.kind === "image") return `<button class="chat-thumb" data-aid="${esc(a.id)}" title="${esc(t("chat.att.open", { name: a.name }))}"><img src="${esc(a.url)}" alt="${esc(a.name)}"></button>`;
      return `<span class="chat-file" title="${esc(a.name)}">📄 ${esc(a.id)} · ${esc(a.name)} · ${esc(AttachCore.fmtSize(a.size))}</span>`;
    }).join("")}${list.filter(m => m.reduced).map(m => `<div class="chat-att-warn">${esc(m.id)}: ${esc(t("chat.att.reduced", { px: m.reduced }))}</div>`).join("")}</div>`;
  }

  // ---- large view: Esc or a click outside the image closes it; focus goes back to the input ----
  function view(id, back){
    const a = store.get(id);
    if (!a || a.kind !== "image") return;
    const ov = document.createElement("div");
    ov.className = "chat-view"; ov.tabIndex = -1; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", a.name);
    ov.innerHTML = `<img src="${ChatCore.esc(a.url)}" alt="${ChatCore.esc(a.name)}"><div class="chat-view-cap">${ChatCore.esc(`${a.id} · ${a.name} · ${info(a)}`)} — ${ChatCore.esc(t("chat.att.close"))}</div>`;
    const close = () => { ov.remove(); if (back) back.focus(); };
    ov.addEventListener("click", e => { if (e.target.tagName !== "IMG") close(); });
    ov.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape"){ e.preventDefault(); close(); } });
    document.body.appendChild(ov);
    ov.focus();
  }

  return { init, reset, add, remove, take, get, ensure, upload, busy, trayHtml, messageHtml, view, get count(){ return tray.length; },
           set metaOf(f){ metaOf = f; } };
})();

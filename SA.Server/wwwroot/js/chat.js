// Chat palette (round 11, docs/ai-chat.md): talk to the user's own Claude Code from inside the app.
//   The server runs Claude Code headless (/api/ai/chat, Server-Sent Events over a fetch stream); Claude uses only the
//   existing sa_* MCP tools, so every edit still arrives as a proposal in the AI palette (round 6 flow).
//   All text of this palette is English through t() (js/i18n.js). Messages stay in memory in M2 (history file: M4).
"use strict";

// ---------- pure part (node: SA.Tests/js/chat.test.js) ----------
const ChatCore = (() => {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Simple Markdown → HTML. Everything is escaped first; only these come back as tags:
  // ``` code blocks ```, `inline code`, **bold**, "- " / "* " / "1. " lists, blank line = new paragraph.
  function md(text){
    const out = [], blocks = String(text || "").replace(/\r\n?/g, "\n").split(/^```[^\n]*\n?/m);
    blocks.forEach((b, i) => {
      if (i % 2 === 1){ out.push(`<pre><code>${esc(b.replace(/\n$/, ""))}</code></pre>`); return; }
      for (const para of b.split(/\n{2,}/)){
        const lines = para.split("\n").filter(l => l.trim() !== "");
        if (!lines.length) continue;
        let list = null, buf = [];
        const flushP = () => { if (buf.length){ out.push(`<p>${buf.map(inline).join("<br>")}</p>`); buf = []; } };
        const flushL = () => { if (list){ out.push(`<${list.tag}>${list.items.map(x => `<li>${inline(x)}</li>`).join("")}</${list.tag}>`); list = null; } };
        for (const l of lines){
          const m = /^\s*([-*]|\d+[.)])\s+(.*)$/.exec(l);
          if (m){
            const tag = /\d/.test(m[1]) ? "ol" : "ul";
            flushP();
            if (!list || list.tag !== tag){ flushL(); list = { tag, items: [] }; }
            list.items.push(m[2]);
          } else { flushL(); buf.push(l); }
        }
        flushP(); flushL();
      }
    });
    return out.join("");
  }
  function inline(s){
    return esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  }

  // One SSE stream ("event: x\ndata: {json}\n\n"): returns [events, rest of the buffer]
  function parseSse(buf){
    const evs = [];
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0){
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = chunk.split("\n").filter(l => l.startsWith("data: ")).map(l => l.slice(6)).join("\n");
      if (!data) continue;
      try{ evs.push(JSON.parse(data)); }catch{}
    }
    return [evs, buf];
  }

  // state = { messages: [{ id, role: user | assistant, text, t, tools: [{ name, summary }], error?, pending? }], sessionId, busy }
  const empty = () => ({ messages: [], sessionId: null, busy: false, seq: 0 });
  function reduce(st, ev, now){
    const s = { ...st, messages: st.messages.slice() };
    const last = () => s.messages[s.messages.length - 1];
    const cur = () => {
      let m = last();
      if (!m || m.role !== "assistant" || !m.pending){
        m = { id: "m" + (++s.seq), role: "assistant", text: "", t: now, tools: [], proposals: [], pending: true };
        s.messages.push(m);
      }
      return m;
    };
    const edit = (m, ch) => { const i = s.messages.indexOf(m); s.messages[i] = { ...m, ...ch }; };
    switch (ev.type){
      case "user":
        s.messages.push({ id: "m" + (++s.seq), role: "user", text: ev.text, t: now, tools: [],
                          ...(ev.attachments && ev.attachments.length ? { attachments: ev.attachments } : {}) });
        s.busy = true;
        break;
      case "text": { const m = cur(); edit(m, { text: m.text + (ev.text || "") }); break; }
      case "tool": { const m = cur(); edit(m, { tools: [...m.tools, { name: ev.name, summary: ev.summary || "" }] }); break; }
      case "error": { const m = cur(); edit(m, { error: { code: ev.code, text: ev.text } }); break; }
      case "proposal": {                                   // one chip per proposal id in the answer
        const m = cur();
        const ps = m.proposals || [], i = ps.findIndex(p => p.id === ev.id), chip = { id: ev.id, ops: ev.summary || (i >= 0 ? ps[i].ops : "") };
        edit(m, { proposals: i >= 0 ? ps.map((p, k) => k === i ? chip : p) : [...ps, chip] });   // same id again = new op count
        break;
      }
      case "note": { const m = cur(); edit(m, { note: ev.text }); break; }
      case "done": {
        const m = last();
        if (m && m.role === "assistant" && m.pending) edit(m, { pending: false });
        if (ev.sessionId) s.sessionId = ev.sessionId;
        s.busy = false;
        break;
      }
    }
    return s;
  }
  // after a failed resume: the last finished messages before the one being sent (user decision 3: 6)
  function contextOf(st, n = 6){
    return st.messages.slice(0, -1).filter(m => m.text && !m.pending && m.role !== "note").slice(-n).map(m => ({ role: m.role, text: m.text }));
  }

  // ---- history file {project}.chat.json (round 11 M4; server: SA.Server/Ai/ChatHistory.cs) ----
  // saved: id, role, text, t, proposal ids, attachment metadata (round 11b; no bytes). Not saved: tool lines, errors, op counts, a pending answer.
  function toHistory(st){
    return { version: 1, sessionId: st.sessionId || null, messages: st.messages
      .filter(m => !m.pending && !m.local && (m.text || m.role === "note"))
      .map(m => ({ id: m.id, role: m.role, text: m.text, t: m.t,
                   ...(m.proposals && m.proposals.length ? { proposals: m.proposals.map(p => p.id) } : {}),
                   ...(m.attachments && m.attachments.length ? { attachments: m.attachments } : {}) })) };
  }
  function fromHistory(h){
    const s = empty();
    if (!h || h.version !== 1 || !Array.isArray(h.messages)) return s;
    s.sessionId = typeof h.sessionId === "string" ? h.sessionId : null;
    for (const m of h.messages){
      if (!m || !["user", "assistant", "note"].includes(m.role) || typeof m.id !== "string") continue;
      s.messages.push({ id: m.id, role: m.role, text: String(m.text || ""), t: m.t || "", tools: [],
                        proposals: (m.proposals || []).map(id => ({ id: String(id), ops: "" })),
                        ...attsOf(m) });
      const n = /^m(\d+)$/.exec(m.id); if (n) s.seq = Math.max(s.seq, +n[1]);
    }
    return s;
  }
  // attachments of a history message (user messages only; bad entries dropped)
  function attsOf(m){
    if (m.role !== "user" || !Array.isArray(m.attachments) || typeof AttachCore === "undefined") return {};
    const a = m.attachments.map(AttachCore.cleanMeta).filter(Boolean).slice(0, AttachCore.LIMITS.perMessage);
    return a.length ? { attachments: a } : {};
  }
  // every attachment id of the chat (the next one continues after the highest: question 5)
  const attachIds = st => st.messages.flatMap(m => (m.attachments || []).map(a => a.id));
  // New chat: a new Claude Code session; the earlier messages stay above a divider (one history per project)
  function newChat(st, text, now){
    if (!st.messages.length || st.messages[st.messages.length - 1].role === "note") return { ...st, sessionId: null };
    const s = { ...st, sessionId: null, seq: st.seq + 1 };
    s.messages = [...st.messages, { id: "m" + s.seq, role: "note", text, t: now, tools: [] }];
    return s;
  }
  function remove(st, id){ return { ...st, messages: st.messages.filter(m => m.id !== id) }; }
  // one activity line per tool call: a plain English phrase, the raw tool name when it is not known
  function toolText(tr, name, summary){
    const k = "chat.tool." + name, known = tr(k) !== k;
    return (known ? tr(k) : tr("chat.tool", { name })) + (summary ? " (" + summary + ")" : "");
  }
  return { esc, md, parseSse, reduce, empty, contextOf, toolText, toHistory, fromHistory, newChat, remove, attachIds };
})();
if (typeof module !== "undefined"){ globalThis.AttachCore = globalThis.AttachCore || require("./attach.js"); module.exports = ChatCore; }

// ---------- browser part ----------
// round 12: no Chat in an edition without AI (web): every caller already checks `if (Chat)`
const Chat = typeof window === "undefined" || !Edition.on("ai") ? null : (() => {
  let st = ChatCore.empty(), status = null, ctrl = null, stuckBottom = true, built = false;
  const el = id => document.getElementById(id);

  function build(){
    if (built) return; built = true;
    const pane = el("chat-pane");
    pane.innerHTML = `
      <div class="chat-head" id="chat-head">
        <span class="dot" id="chat-dot"></span><span id="chat-status" class="chat-status"></span>
        <span class="spacer"></span>
        <button class="ghost" id="chat-refresh"></button>
        <button class="ghost" id="chat-new"></button>
        <button class="ghost" id="chat-clear"></button>
      </div>
      <div class="chat-notice" id="chat-notice" hidden></div>
      <div class="chat-notice" id="chat-save-note" hidden></div>
      <div class="chat-list" id="chat-list" role="log" aria-live="polite"></div>
      <div class="chat-tray" id="chat-tray" hidden></div>
      <div class="chat-input">
        <textarea id="chat-text" rows="3"></textarea>
        <div class="chat-btns"><button class="ghost chat-clip" id="chat-attach">📎</button><button id="chat-send"></button></div>
        <input type="file" id="chat-file" multiple hidden accept="image/png,image/jpeg,image/webp,.cs,.txt,.csv,.json,.md,.dxf">
      </div>
      <div class="chat-drop" id="chat-drop" hidden></div>`;
    ChatAttach.init({ usedIds: () => ChatCore.attachIds(st), changed: renderTray, rerender: render,
      // 50 MB guard of {name}.chat-files\ (only when this tab writes files)
      diskLeft: () => where.file && !where.readOnly ? where.maxFilesBytes - where.filesBytes - unsavedBytes() : null });
    ChatAttach.metaOf = id => { for (const m of st.messages) for (const a of m.attachments || []) if (a.id === id) return a; return null; };
    el("chat-attach").title = t("chat.att.attach"); el("chat-attach").setAttribute("aria-label", t("chat.att.attach"));
    el("chat-attach").onclick = () => el("chat-file").click();
    el("chat-file").onchange = e => { ChatAttach.add(e.target.files); e.target.value = ""; };
    el("chat-drop").textContent = t("chat.att.drop");
    el("chat-tray").addEventListener("click", e => {
      const x = e.target.closest(".chat-att-x"); if (x){ ChatAttach.remove(+x.dataset.key); el("chat-text").focus(); return; }
      const im = e.target.closest(".chat-att[data-aid] img"); if (im) ChatAttach.view(im.closest(".chat-att").dataset.aid, el("chat-text"));
    });
    // paste: image files on the clipboard become attachments; pasted text stays normal text
    el("chat-text").addEventListener("paste", e => {
      const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
      if (!files.length) return;
      e.preventDefault();
      ChatAttach.add(files);
    });
    // drag-and-drop of files anywhere on the palette (the drawing's own drop handlers never see it)
    let depth = 0;
    const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
    pane.addEventListener("dragenter", e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; el("chat-drop").hidden = false; });
    pane.addEventListener("dragover", e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    pane.addEventListener("dragleave", e => { if (!hasFiles(e)) return; if (--depth <= 0){ depth = 0; el("chat-drop").hidden = true; } });
    pane.addEventListener("drop", e => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation(); depth = 0; el("chat-drop").hidden = true;
      ChatAttach.add(e.dataTransfer.files);
      el("chat-text").focus();
    });
    el("chat-head").title = t("chat.planNote");
    el("chat-refresh").textContent = t("chat.refresh"); el("chat-refresh").setAttribute("aria-label", t("chat.refresh"));
    el("chat-new").textContent = t("chat.new"); el("chat-new").setAttribute("aria-label", t("chat.new"));
    el("chat-text").placeholder = t("chat.placeholder"); el("chat-text").setAttribute("aria-label", t("chat.placeholder"));
    el("chat-refresh").onclick = () => loadStatus(true);
    el("chat-new").title = t("chat.newTip");
    el("chat-clear").textContent = t("chat.clear"); el("chat-clear").setAttribute("aria-label", t("chat.clear")); el("chat-clear").title = t("chat.clearTip");
    el("chat-new").onclick = () => {
      if (!st.busy){ st = ChatCore.newChat(st, t("chat.newNote"), new Date().toISOString()); render(); save(); }
      el("chat-text").focus();
    };
    el("chat-clear").onclick = () => {
      if (st.busy || !st.messages.length || !confirm(t("chat.clearAsk"))) return;
      st = ChatCore.empty(); render(); save();
    };
    el("chat-send").onclick = () => st.busy ? stop() : send();
    el("chat-text").addEventListener("keydown", e => {
      // typing here never triggers drawing shortcuts; round 16b: Ctrl+S / Ctrl+Shift+S still save (js/savekey.js)
      if (!((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "s" || e.key === "S"))) e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing){ e.preventDefault(); if (!st.busy) send(); }
    });
    const list = el("chat-list");
    list.addEventListener("click", e => {
      if (mdClick(e)) return;                                // round 16b: links, Copy, Copy table, Show raw text
      const b = e.target.closest(".chat-chip"); if (b){ openProposal(b.dataset.pid); return; }
      const cp = e.target.closest(".chat-copy");            // ⋯ → Copy text: the raw text (Markdown as Claude wrote it)
      if (cp){
        const m = st.messages.find(x => x.id === cp.dataset.mid);
        copyText(m ? m.text : "").then(ok => { cp.closest(".chat-menu-pop").hidden = true; flashBanner(ok ? t("chat.copied") : t("chat.copyFailed")); });
        return;
      }
      const th = e.target.closest(".chat-thumb"); if (th){ ChatAttach.view(th.dataset.aid, el("chat-text")); return; }
      const more = e.target.closest(".chat-more");   // ⋯ → a small menu with "Delete message"
      if (more){ const mm = more.nextElementSibling; mm.hidden = !mm.hidden; return; }
      const del = e.target.closest(".chat-del");
      if (del && !st.busy){ st = ChatCore.remove(st, del.dataset.mid); render(); save(); }
    });
    // middle click / Ctrl+click on a link: same path (the app page never navigates, never opens a popup itself)
    list.addEventListener("auxclick", e => { const a = e.target.closest(".chat-body a"); if (a){ e.preventDefault(); if (e.button === 1) openLink(a.getAttribute("href")); } });
    list.addEventListener("dragstart", e => { if (e.target.closest && e.target.closest(".chat-body a")) e.preventDefault(); });
    list.addEventListener("scroll", () => { stuckBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30; });
  }

  async function loadStatus(fresh){
    build();
    status = { state: "checking", message: t("chat.checking") };
    renderStatus();
    const r = await fetch("/api/ai/status" + (fresh ? "?fresh=1" : "")).catch(() => null);
    if (!r || r.status === 404){ status = { state: "off", message: r ? t("chat.off") : NO_SERVER }; renderStatus(); return; }
    status = await r.json().catch(() => ({ state: "error", message: t("chat.badReply") }));
    renderStatus();
  }

  function renderStatus(){
    if (!built) return;
    const s = status || {};
    el("chat-dot").className = "dot" + (s.state === "ready" ? "" : s.state === "checking" ? " busy" : " off");
    el("chat-status").textContent = s.message || "";
    el("chat-status").title = [s.message, s.version ? "Claude Code " + s.version : ""].filter(Boolean).join("\n");
    const n = el("chat-notice");
    n.hidden = !s.notice; n.textContent = s.notice || "";
    renderButtons();
  }

  function renderButtons(){
    const b = el("chat-send");
    b.textContent = st.busy ? t("chat.stop") : t("chat.send");
    b.setAttribute("aria-label", b.textContent);
    b.classList.toggle("danger", st.busy);
    b.disabled = !st.busy && (!(status && status.state === "ready") || ChatAttach.busy());   // wait for files being prepared
    el("chat-new").disabled = st.busy;
    el("chat-clear").disabled = st.busy || !st.messages.length;
  }

  // round 16b: the assistant's text as Markdown (js/mdrender.js); cached per message so finished answers are not
  // parsed again on every streamed chunk. "Show raw text" (a cut table) switches one message to its raw text (not saved).
  const mdCache = new Map(), rawShown = new Set();
  function bodyHtml(m){
    if (m.role === "user") return `<p>${ChatCore.esc(m.text).replace(/\n/g, "<br>")}</p>`;
    if (typeof MdRender === "undefined") return ChatCore.md(m.text);
    if (rawShown.has(m.id)) return MdRender.raw(m.text)
      + `<p class="md-note"><button type="button" class="ghost md-btn" data-md="formatted">${ChatCore.esc(t("chat.md.showFormatted"))}</button></p>`;
    const c = mdCache.get(m.id);
    if (c && c.text === m.text) return c.html;
    const html = MdRender.render(m.text, { tr: t });
    mdCache.set(m.id, { text: m.text, html });
    return html;
  }
  function msgHtml(m){
    return m.role === "note" ? `
      <div class="chat-divider" data-mid="${ChatCore.esc(m.id)}">${ChatCore.esc(m.text)}${m.local ? "" : menu(m)}</div>` : `
      <div class="chat-msg ${m.role}" data-mid="${ChatCore.esc(m.id)}">
        ${m.pending || m.local ? "" : menu(m)}
        ${m.note ? `<div class="chat-note">${ChatCore.esc(m.note)}</div>` : ""}
        ${m.tools.map(x => `<div class="chat-tool">${ChatCore.esc(ChatCore.toolText(t, x.name, x.summary))}</div>`).join("")}
        ${m.text ? `<div class="chat-body">${bodyHtml(m)}</div>` : ""}
        ${ChatAttach.messageHtml(m.attachments)}
        ${(m.proposals || []).map(chip).join("")}
        ${m.pending && !m.text && !m.error ? `<div class="chat-wait">${ChatCore.esc(t("chat.thinking"))}</div>` : ""}
        ${m.error ? `<div class="chat-err">${ChatCore.esc(errText(m.error))}</div>` : ""}
      </div>`;
  }

  // round 16b: only the messages whose HTML changed are replaced, so a selection in a finished answer and the
  // horizontal scroll of tables / code blocks survive a streamed chunk; a replaced message gets its scroll back
  let nodes = new Map();                                     // message id -> { html, node }
  function render(){
    if (!built) return;
    clearTimeout(textTimer); textTimer = null;
    const list = el("chat-list");
    if (!st.messages.length){
      nodes = new Map(); mdCache.clear();
      list.innerHTML = `<div class="chat-empty">${ChatCore.esc(t("chat.empty"))}</div>`;
      renderButtons();
      return;
    }
    const next = new Map(), order = [], moved = [];
    for (const m of st.messages){
      const html = msgHtml(m).trim();
      let c = nodes.get(m.id);
      if (!c || c.html !== html){
        const tpl = document.createElement("template");
        tpl.innerHTML = html;
        const node = tpl.content.firstElementChild;
        if (c) moved.push([scrollOf(c.node), node]);          // read while the old node is still in the page
        c = { html, node };
      }
      next.set(m.id, c); order.push(c.node);
    }
    for (const id of mdCache.keys()) if (!next.has(id)) mdCache.delete(id);
    const keep = new Set(order);
    for (const ch of Array.from(list.children)) if (!keep.has(ch)) list.removeChild(ch);
    order.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] || null); });
    for (const [a, b] of moved) keepScroll(a, b);
    nodes = next;
    if (stuckBottom) list.scrollTop = list.scrollHeight;
    renderButtons();
  }
  const SCROLLS = ".md-scroll, pre";
  const scrollOf = node => Array.from(node.querySelectorAll(SCROLLS), x => x.scrollLeft);
  function keepScroll(lefts, to){
    const b = to.querySelectorAll(SCROLLS);
    lefts.forEach((x, i) => { if (b[i] && x) b[i].scrollLeft = x; });
  }
  // streamed text: at most one render every ~100 ms (other events render at once)
  let textTimer = null;
  function renderSoon(){ if (!textTimer) textTimer = setTimeout(() => { textTimer = null; render(); }, 100); }

  // ---- clipboard and links (desktop shell: saHost; browser: navigator.clipboard / a new tab) ----
  async function copyText(text){
    try{
      if (typeof window !== "undefined" && window.saHost && window.saHost.copyText) return await window.saHost.copyText(text);
      await navigator.clipboard.writeText(text);
      return true;
    }catch{ return false; }
  }
  function copied(btn, good){
    if (!btn) return;
    const was = btn.textContent;
    btn.textContent = good ? t("chat.copied") : t("chat.copyFailed");
    btn.disabled = true;
    setTimeout(() => { btn.textContent = was; btn.disabled = false; }, 1200);
  }
  function openLink(href){
    const url = typeof MdRender !== "undefined" ? MdRender.safeUrl(href) : null;
    if (!url) return;
    if (window.saHost && window.saHost.openExternal) window.saHost.openExternal(url);
    else window.open(url, "_blank", "noopener");
  }
  // clicks on our Markdown controls; true = handled
  function mdClick(e){
    const a = e.target.closest("a[data-md='link'], .chat-body a");
    if (a){ e.preventDefault(); openLink(a.getAttribute("href")); return true; }
    const b = e.target.closest("[data-md]");
    if (!b) return false;
    const owner = b.closest("[data-mid]"), mid = owner ? owner.dataset.mid : null;
    switch (b.dataset.md){
      case "copy-code": {
        const code = b.closest(".md-code").querySelector("pre code");
        copyText(code ? code.textContent : "").then(ok => copied(b, ok));
        return true;
      }
      case "copy-table": {
        const rows = Array.from(b.closest(".md-table").querySelectorAll("tr")).map(r => Array.from(r.children).map(c => c.textContent));
        copyText(MdRender.tableTsv(rows)).then(ok => copied(b, ok));
        return true;
      }
      case "raw": if (mid){ rawShown.add(mid); render(); } return true;
      case "formatted": if (mid){ rawShown.delete(mid); render(); } return true;
    }
    return false;
  }

  function renderTray(){
    if (!built) return;
    const tr = el("chat-tray");
    tr.hidden = !ChatAttach.count;
    tr.innerHTML = ChatAttach.trayHtml();
    tr.scrollTop = tr.scrollHeight;                          // the newest chip (or its error) stays in view
    renderButtons();
  }

  function menu(m){
    return `<span class="chat-menu"><button class="ghost chat-more" aria-label="${ChatCore.esc(t("chat.more"))}" title="${ChatCore.esc(t("chat.more"))}">⋯</button>`
         + `<span class="chat-menu-pop" hidden>`
         + (m.role !== "note" ? `<button class="chat-copy" data-mid="${ChatCore.esc(m.id)}">${ChatCore.esc(t("chat.copyText"))}</button>` : "")
         + `<button class="chat-del" data-mid="${ChatCore.esc(m.id)}">${ChatCore.esc(t("chat.delete"))}</button></span></span>`;
  }

  // proposal chip: live status from the AI palette (js/proposal.js); gone = expired (proposals are not saved, round 6)
  function chip(p){
    const x = typeof Proposals !== "undefined" ? Proposals.byId(p.id) : null, s = x ? x.status : "expired";
    const txt = t("chat.chip", { id: p.id, ops: p.ops ? " · " + p.ops : "", status: t("chat.pstatus." + s) });
    return `<button class="chat-chip ${s}" data-pid="${ChatCore.esc(p.id)}" title="${ChatCore.esc(t("chat.chipTip"))}">${ChatCore.esc(txt)}</button>`;
  }
  function openProposal(id){
    if (typeof aiFocus === "function") aiFocus();
    if (typeof renderAi === "function") renderAi();
    setTimeout(() => {
      const card = document.querySelector(`.ai-card[data-pid="${CSS.escape(id)}"]`);
      if (card){ card.scrollIntoView({ block: "nearest" }); card.classList.add("flash"); setTimeout(() => card.classList.remove("flash"), 1200); }
    });
  }

  // known codes get an English line around Claude Code's own words; others show its words as they are
  const errText = e => I18N.EN["chat.err." + e.code] ? t("chat.err." + e.code, { text: e.text || "" }) : (e.text || e.code);
  function dispatch(ev){
    st = ChatCore.reduce(st, ev, new Date().toISOString());
    if (ev.type === "text") renderSoon(); else render();     // round 16b: streamed text re-rendered at most every ~100 ms
  }

  async function send(){
    const box = el("chat-text"), text = box.value.trim();
    if (!text || st.busy || ChatAttach.busy()) return;
    sync();
    box.value = ""; stuckBottom = true;
    const attachments = ChatAttach.take();                  // metadata only; Claude reads them with sa_attachment
    dispatch({ type: "user", text, attachments });
    try{
      // a stale session (other PC, Claude Code cleaned it): once, a new session with the last messages as plain context
      if (await run(text, st.sessionId, null, attachments) === "resume-failed"){
        dispatch({ type: "note", text: t("chat.resumed") });
        st = { ...st, sessionId: null };
        await run(text, null, ChatCore.contextOf(st), attachments);
      }
    }finally{
      if (st.busy) dispatch({ type: "done" });
      save();                                                // written after each finished answer
      el("chat-text").focus();
    }
  }

  // one request; returns "resume-failed" when the session could not be continued (that error is not shown)
  async function run(text, sessionId, context, attachments){
    ctrl = new AbortController();
    let failedResume = false;
    try{
      const r = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, sessionId, context, attachments }), signal: ctrl.signal });   // attachments: metadata only
      if (!(r.headers.get("content-type") || "").includes("text/event-stream")){
        const j = await r.json().catch(() => ({}));
        dispatch({ type: "error", code: j.code || "failed", text: j.message || t("chat.badReply") });
        return null;
      }
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;){
        const { value, done } = await rd.read();
        if (done) break;
        let evs; [evs, buf] = ChatCore.parseSse(buf + dec.decode(value, { stream: true }));
        for (const e of evs){
          if (e.type === "error" && e.code === "resume-failed" && !context){ failedResume = true; continue; }
          if (failedResume) continue;
          dispatch(e);
        }
      }
    }catch(e){
      if (e.name !== "AbortError") dispatch({ type: "error", code: "network", text: NO_SERVER });
    }finally{
      ctrl = null;
    }
    return failedResume ? "resume-failed" : null;
  }

  async function stop(){
    await fetch("/api/ai/stop", { method: "POST" }).catch(() => {});
    setTimeout(() => { if (ctrl) ctrl.abort(); }, 3000);   // the stream normally ends by itself right after the kill
  }

  // one conversation per tab and project: the project's {name}.chat.json is read when the tab opens / changes project
  let key = null, where = { file: null, readOnly: false, filesBytes: 0, maxFilesBytes: 50 * 1024 * 1024 }, loading = null;
  let uploaded = new Set();                                  // attachment ids already in {name}.chat-files\ (round 11b M3)
  const allAtts = () => st.messages.flatMap(m => m.attachments || []);
  const unsavedBytes = () => allAtts().filter(a => !uploaded.has(a.id)).reduce((n, a) => n + (a.size || 0), 0);
  function sync(){
    // the server finds the project by the tab's handle: wait until the tab has one (Proj.use calls sync again)
    if (typeof Proj === "undefined" || !Proj.handle) return loading;
    const k = Proj.handle + "|" + (typeof WS === "function" ? (WS().path || "") : "");
    if (k === key) return loading;
    key = k;
    if (st.busy) stop();
    st = ChatCore.empty();
    uploaded = new Set();
    if (typeof ChatAttach !== "undefined" && ChatAttach) ChatAttach.reset();   // attachment ids belong to one project
    render();
    return loading = load(k);
  }
  async function load(k){
    const r = await fetch("/api/ai/history").then(x => x.ok ? x.json() : null).catch(() => null);
    if (k !== key) return;                                   // another project meanwhile
    where = { file: r && r.file, readOnly: !!(r && r.readOnly), filesBytes: (r && r.filesBytes) || 0, maxFilesBytes: (r && r.maxFilesBytes) || 50 * 1024 * 1024 };
    const typed = st.messages;                               // the user may have sent a message while it loaded: kept after the history
    st = ChatCore.fromHistory(r && r.history);
    uploaded = new Set(ChatCore.attachIds(st));              // on disk already (or gone: the chip says so)
    for (const m of typed) st.messages.push({ ...m, id: "m" + (++st.seq) });
    if (typed.length && !st.busy) save();
    // said once, at the bottom, not saved: why this chat is not written to a file
    const why = where.readOnly ? t("chat.readOnlyNote") : !where.file ? t("chat.noProjectNote") : null;
    if (why) st.messages.push({ id: "local", role: "note", local: true, text: why, t: "", tools: [] });
    stuckBottom = true;
    render();
  }
  async function save(){
    if (where.readOnly || !where.file) return;
    // round 11b M3: new attachments first (the resized copy), then the history that refers to them;
    // the server deletes the files of attachments the new history no longer has (Clear, delete message)
    let failed = null;
    for (const a of allAtts()){
      if (uploaded.has(a.id)) continue;
      const data = ChatAttach.get(a.id);
      if (!data) continue;
      const u = await ChatAttach.upload(data);
      if (u.ok) uploaded.add(a.id); else failed = failed || u.message;
    }
    const r = await fetch("/api/ai/history", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ history: ChatCore.toHistory(st) }) }).then(x => x.json()).catch(() => ({ ok: false, message: NO_SERVER }));
    if (r.ok){
      const keep = new Set(ChatCore.attachIds(st));
      uploaded = new Set([...uploaded].filter(id => keep.has(id)));
      where.filesBytes = allAtts().filter(a => uploaded.has(a.id)).reduce((n, a) => n + (a.size || 0), 0);
    }
    const msg = !r.ok ? t("chat.saveFailed", { text: r.message || "" }) : failed ? t("chat.att.saveFailed", { text: failed }) : "";
    const n = el("chat-save-note");
    if (n){ n.hidden = !msg; n.textContent = msg; }
  }

  function show(){ build(); sync(); if (!status) loadStatus(false); render(); setTimeout(() => el("chat-text").focus()); }
  function focus(){ if (Dock) Dock.show("chat"); show(); }
  // proposals changed (accepted / rejected / cancelled in the AI palette): chips show the new status
  function chips(){ if (built && st.messages.some(m => m.proposals && m.proposals.length)) render(); }
  return { show, focus, loadStatus, sync, chips, get state(){ return st; }, get where(){ return where; } };
})();
function renderChat(){ if (Chat) Chat.show(); }

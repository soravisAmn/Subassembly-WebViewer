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
        s.messages.push({ id: "m" + (++s.seq), role: "user", text: ev.text, t: now, tools: [] });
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

  // ---- history file {project}.chat.json (round 11 M4; server: SA.Web/Ai/ChatHistory.cs) ----
  // saved: id, role, text, t, proposal ids. Not saved: tool lines, errors, op counts, a pending answer.
  function toHistory(st){
    return { version: 1, sessionId: st.sessionId || null, messages: st.messages
      .filter(m => !m.pending && !m.local && (m.text || m.role === "note"))
      .map(m => ({ id: m.id, role: m.role, text: m.text, t: m.t,
                   ...(m.proposals && m.proposals.length ? { proposals: m.proposals.map(p => p.id) } : {}) })) };
  }
  function fromHistory(h){
    const s = empty();
    if (!h || h.version !== 1 || !Array.isArray(h.messages)) return s;
    s.sessionId = typeof h.sessionId === "string" ? h.sessionId : null;
    for (const m of h.messages){
      if (!m || !["user", "assistant", "note"].includes(m.role) || typeof m.id !== "string") continue;
      s.messages.push({ id: m.id, role: m.role, text: String(m.text || ""), t: m.t || "", tools: [],
                        proposals: (m.proposals || []).map(id => ({ id: String(id), ops: "" })) });
      const n = /^m(\d+)$/.exec(m.id); if (n) s.seq = Math.max(s.seq, +n[1]);
    }
    return s;
  }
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
  return { esc, md, parseSse, reduce, empty, contextOf, toolText, toHistory, fromHistory, newChat, remove };
})();
if (typeof module !== "undefined") module.exports = ChatCore;

// ---------- browser part ----------
const Chat = typeof window === "undefined" ? null : (() => {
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
      <div class="chat-input">
        <textarea id="chat-text" rows="3"></textarea>
        <div class="chat-btns"><button id="chat-send"></button></div>
      </div>`;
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
      e.stopPropagation();                                   // typing here never triggers drawing shortcuts
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing){ e.preventDefault(); if (!st.busy) send(); }
    });
    const list = el("chat-list");
    list.addEventListener("click", e => {
      const b = e.target.closest(".chat-chip"); if (b){ openProposal(b.dataset.pid); return; }
      const more = e.target.closest(".chat-more");   // ⋯ → a small menu with "Delete message"
      if (more){ const mm = more.nextElementSibling; mm.hidden = !mm.hidden; return; }
      const del = e.target.closest(".chat-del");
      if (del && !st.busy){ st = ChatCore.remove(st, del.dataset.mid); render(); save(); }
    });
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
    b.disabled = !st.busy && !(status && status.state === "ready");
    el("chat-new").disabled = st.busy;
    el("chat-clear").disabled = st.busy || !st.messages.length;
  }

  function render(){
    if (!built) return;
    const list = el("chat-list");
    list.innerHTML = st.messages.length ? st.messages.map(m => m.role === "note" ? `
      <div class="chat-divider">${ChatCore.esc(m.text)}${m.local ? "" : menu(m)}</div>` : `
      <div class="chat-msg ${m.role}">
        ${m.pending || m.local ? "" : menu(m)}
        ${m.note ? `<div class="chat-note">${ChatCore.esc(m.note)}</div>` : ""}
        ${m.tools.map(x => `<div class="chat-tool">${ChatCore.esc(ChatCore.toolText(t, x.name, x.summary))}</div>`).join("")}
        ${m.text ? `<div class="chat-body">${m.role === "user" ? `<p>${ChatCore.esc(m.text).replace(/\n/g, "<br>")}</p>` : ChatCore.md(m.text)}</div>` : ""}
        ${(m.proposals || []).map(chip).join("")}
        ${m.pending && !m.text && !m.error ? `<div class="chat-wait">${ChatCore.esc(t("chat.thinking"))}</div>` : ""}
        ${m.error ? `<div class="chat-err">${ChatCore.esc(errText(m.error))}</div>` : ""}
      </div>`).join("") : `<div class="chat-empty">${ChatCore.esc(t("chat.empty"))}</div>`;
    if (stuckBottom) list.scrollTop = list.scrollHeight;
    renderButtons();
  }

  function menu(m){
    return `<span class="chat-menu"><button class="ghost chat-more" aria-label="${ChatCore.esc(t("chat.more"))}" title="${ChatCore.esc(t("chat.more"))}">⋯</button>`
         + `<span class="chat-menu-pop" hidden><button class="chat-del" data-mid="${ChatCore.esc(m.id)}">${ChatCore.esc(t("chat.delete"))}</button></span></span>`;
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
  function dispatch(ev){ st = ChatCore.reduce(st, ev, new Date().toISOString()); render(); }

  async function send(){
    const box = el("chat-text"), text = box.value.trim();
    if (!text || st.busy) return;
    sync();
    box.value = ""; stuckBottom = true;
    dispatch({ type: "user", text });
    try{
      // a stale session (other PC, Claude Code cleaned it): once, a new session with the last messages as plain context
      if (await run(text, st.sessionId, null) === "resume-failed"){
        dispatch({ type: "note", text: t("chat.resumed") });
        st = { ...st, sessionId: null };
        await run(text, null, ChatCore.contextOf(st));
      }
    }finally{
      if (st.busy) dispatch({ type: "done" });
      save();                                                // written after each finished answer
      el("chat-text").focus();
    }
  }

  // one request; returns "resume-failed" when the session could not be continued (that error is not shown)
  async function run(text, sessionId, context){
    ctrl = new AbortController();
    let failedResume = false;
    try{
      const r = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, sessionId, context }), signal: ctrl.signal });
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
  let key = null, where = { file: null, readOnly: false }, loading = null;
  function sync(){
    // the server finds the project by the tab's handle: wait until the tab has one (Proj.use calls sync again)
    if (typeof Proj === "undefined" || !Proj.handle) return loading;
    const k = Proj.handle + "|" + (typeof WS === "function" ? (WS().path || "") : "");
    if (k === key) return loading;
    key = k;
    if (st.busy) stop();
    st = ChatCore.empty();
    render();
    return loading = load(k);
  }
  async function load(k){
    const r = await fetch("/api/ai/history").then(x => x.ok ? x.json() : null).catch(() => null);
    if (k !== key) return;                                   // another project meanwhile
    where = { file: r && r.file, readOnly: !!(r && r.readOnly) };
    const typed = st.messages;                               // the user may have sent a message while it loaded: kept after the history
    st = ChatCore.fromHistory(r && r.history);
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
    const r = await fetch("/api/ai/history", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ history: ChatCore.toHistory(st) }) }).then(x => x.json()).catch(() => ({ ok: false, message: NO_SERVER }));
    const n = el("chat-save-note");
    if (n){ n.hidden = !!r.ok; n.textContent = r.ok ? "" : t("chat.saveFailed", { text: r.message || "" }); }
  }

  function show(){ build(); sync(); if (!status) loadStatus(false); render(); setTimeout(() => el("chat-text").focus()); }
  function focus(){ if (Dock) Dock.show("chat"); show(); }
  // proposals changed (accepted / rejected / cancelled in the AI palette): chips show the new status
  function chips(){ if (built && st.messages.some(m => m.proposals && m.proposals.length)) render(); }
  return { show, focus, loadStatus, sync, chips, get state(){ return st; }, get where(){ return where; } };
})();
function renderChat(){ if (Chat) Chat.show(); }

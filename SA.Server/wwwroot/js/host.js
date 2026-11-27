// Round 13: the desktop shell's bridge (Subassembly Drawer, ..\Subassembly-Drawer). window.saHost exists only when the
// shell announced itself: its document script sets window.__saShell = { version, fresh } before any page script runs, and
// WebView2 provides chrome.webview. In a plain browser and in the web app SaHost.present is false and every call below
// falls back to what the page did before round 13 (docs/security.md "Desktop bridge").
//   saHost.hasUnsaved()    -> "" or a short English summary of unsaved work (the shell asks before closing a window)
//   saHost.projectHandle() -> this window's project handle (the shell releases it on the server when the window closes)
//   saHost.newWindow()     -> asks the shell for another window (file.newWindow, Ctrl+N)
//   saHost.fresh           -> true in a window the shell opened as "new": no last-project reopen, no workspace backup
//   M3, only when info.host.nativeDialogs is also true (js/edition.js):
//   saHost.pickFolder / openFile / saveFile (promise: path or null = cancelled), copyText, openExternal
//   M4: saHost.copyDiagnostics() (ไฟล์ › Copy diagnostics, the setup check)
//   SaHost.fileDialog(o)   -> same contract as the web fileDialog(o) of project.js: native when possible, else the web one
// Messages: page -> shell { sa: "call", id, op, args } · shell -> page { sa: "reply", id, ok, value | error }.
// The shell checks the origin and the arguments; the server still validates every path it receives.
"use strict";
const SaHost = (() => {
  const tr = typeof t === "function" ? t : require("./i18n.js").t;
  const DIALOG_MS = 30 * 60 * 1000;   // a native dialog may stay open a long time; the shell answers when it closes
  const SHORT_MS = 5000;
  const BAD_NAME = /[\\/:*?"<>|]/;

  // w = the window object; page = the page's state readers; info = () => Edition.info; web = the web fileDialog (tests pass fakes)
  function make(w, page, info, web){
    const shell = w && w.__saShell;
    const wv = w && w.chrome && w.chrome.webview;
    if (!shell || typeof shell !== "object" || !wv || typeof wv.postMessage !== "function") return null;
    const post = m => { try{ wv.postMessage(m); return true; }catch{ return false; } };

    // ---------- request / reply ----------
    let nextId = 1;
    const pending = new Map();
    if (typeof wv.addEventListener === "function") wv.addEventListener("message", e => {
      const d = e && e.data;
      if (!d || typeof d !== "object" || d.sa !== "reply" || !pending.has(d.id)) return;
      const p = pending.get(d.id); pending.delete(d.id); clearTimeout(p.timer);
      if (d.ok) p.resolve(d.value === undefined ? null : d.value); else p.reject(new Error(String(d.error || "host error")));
    });
    const call = (op, args, ms) => new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("no answer from the app window")); }, ms);
      if (timer && typeof timer.unref === "function") timer.unref();   // node tests: an unanswered call must not keep the process alive
      pending.set(id, { resolve, reject, timer });
      if (!post({ sa: "call", id, op, args })){ clearTimeout(timer); pending.delete(id); reject(new Error("bridge unavailable")); }
    });
    const str = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
    const exts = v => Array.isArray(v) ? v.filter(x => typeof x === "string" && /^\.[A-Za-z0-9.]{1,20}$/.test(x)).slice(0, 5) : [];
    const pathOrNull = v => typeof v === "string" && v.length ? v : null;

    const hasUnsaved = () => {
      const p = page();
      const parts = [];
      if (p.projectDirty) parts.push(p.projectName ? tr("host.unsaved.project", { name: p.projectName }) : tr("host.unsaved.workspace"));
      if (p.drawings) parts.push(tr("host.unsaved.drawings", { n: p.drawings }));
      if (p.code) parts.push(tr("host.unsaved.code"));
      return parts.join(", ");
    };
    const host = {
      present: true,
      version: 1,
      shellVersion: Number(shell.version) || 1,
      fresh: shell.fresh === true,
      hasUnsaved,
      projectHandle: () => page().handle || null,
      newWindow: () => { post({ sa: "newWindow" }); },
      nativeDialogs: () => { const i = info(); return !!(i && i.host && i.host.nativeDialogs === true); },
      pickFolder: o => call("pickFolder", { title: str(o && o.title, 200), start: str(o && o.start, 1024) }, DIALOG_MS).then(pathOrNull),
      openFile: o => call("openFile", { title: str(o && o.title, 200), exts: exts(o && o.exts), start: str(o && o.start, 1024) }, DIALOG_MS).then(pathOrNull),
      saveFile: o => call("saveFile", { title: str(o && o.title, 200), name: str(o && o.name, 255), exts: exts(o && o.exts), start: str(o && o.start, 1024) }, DIALOG_MS).then(pathOrNull),
      copyText: text => call("copyText", { text: str(text, 100000) }, SHORT_MS).then(v => v === true),
      // M4: the shell builds the support text itself (versions, Civil 3D, SDKs, its log; no secrets) and copies it
      copyDiagnostics: () => call("diagnostics", {}, 20000).then(v => v === true),
      openExternal: url => { post({ sa: "openExternal", url: str(url, 2048) }); }
    };
    // the web fileDialog contract: open -> path · save -> path (ext added) · folder -> { dir, name } · dir -> path · cancel -> null.
    // Native only when the host offers it; a failing bridge falls back to the web dialog (never a lost click).
    host.fileDialog = async o => {
      if (!host.nativeDialogs()) return web(o);
      try{
        if (o.mode === "open") return await host.openFile(o);
        if (o.mode === "save"){
          const ext = (o.exts && o.exts[0]) || "";
          const name = o.name ? (ext && !o.name.toLowerCase().endsWith(ext) ? o.name + ext : o.name) : "";
          return await host.saveFile({ ...o, name });
        }
        if (o.mode === "dir") return await host.pickFolder(o);   // round 15: an existing folder -> path
        if (o.mode === "folder"){
          const dir = await host.pickFolder(o);
          if (!dir) return null;
          for (;;){
            const n = (w.prompt(o.nameLabel || tr("host.name"), o.name || "") || "").trim();   // the shell shows prompt() natively
            if (!n) return null;
            if (!BAD_NAME.test(n)) return { dir, name: n };
            w.alert(tr("host.badName"));
          }
        }
      }catch(e){
        if (typeof console !== "undefined") console.warn("native dialog failed, using the web dialog:", e && e.message);
      }
      return web(o);
    };
    return host;
  }

  // the page's state, read at call time (globals of core.js / project.js / draw.js / editor.js)
  const pageNow = () => {
    const items = typeof allItems === "function" ? allItems() : [];
    const ws = typeof WS === "function" ? WS() : {};
    return {
      projectDirty: typeof projDirty === "function" && (items.length > 0 || !!ws.path) && projDirty(),
      projectName: typeof projBaseName === "function" && ws.path ? projBaseName() : "",
      drawings: typeof drawingDirty === "function" ? items.filter(drawingDirty).length : 0,
      code: typeof ed !== "undefined" && !!ed && !!(ed.open && ed.dirty && !ed.conflict),
      handle: typeof Proj !== "undefined" && Proj ? Proj.handle : null
    };
  };
  const infoNow = () => typeof Edition !== "undefined" ? Edition.info : null;
  const webNow = o => fileDialog(o);   // project.js (loaded later; called only after start-up)
  const host = typeof window !== "undefined" ? make(window, pageNow, infoNow, webNow) : null;
  if (host){ window.saHost = host; return Object.assign(host, { make }); }
  // no shell: the same names, doing what the page did before round 13
  return { present: false, make, nativeDialogs: () => false, fileDialog: o => webNow(o) };
})();
if (typeof module !== "undefined") module.exports = SaHost;

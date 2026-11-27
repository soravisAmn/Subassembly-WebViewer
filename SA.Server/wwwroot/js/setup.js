// Round 13: Setup check — is this PC ready for Build? (GET /api/setup/check, docs/architecture.md "Setup check")
//   ไฟล์ › Setup check… (desktop edition: needs "build") and once by itself on the first run of the desktop app
//   (window.saHost present, machine setting setupSeen false). Reads only: it never installs or downloads anything;
//   a missing .NET SDK gets a link to the official download page. Drawing and creating .cs need none of this.
//   ไฟล์ › Copy diagnostics (desktop app only, needs "host"): the shell copies a support text to the clipboard.
"use strict";
const SetupUI = (() => {
  // the rows of the dialog from the server's answer (pure: node tests call it)
  function rows(r, hostPresent){
    const out = [];
    for (const c of r.civil3d || []){
      if (!c.installed){ out.push({ label: `Civil 3D ${c.year}`, state: "off", text: t("setup.notInstalled") }); continue; }
      if (c.problem) out.push({ label: `Civil 3D ${c.year}`, state: "bad", text: c.problem, link: c.download || null,
                                linkText: c.download ? t("setup.download", { n: c.sdkMajor }) : null });
      else out.push({ label: `Civil 3D ${c.year}`, state: "ok", text: t("setup.ready", { n: c.sdkMajor }) });
    }
    out.push({ label: ".NET SDK", state: (r.sdks || []).length ? "ok" : "bad", text: (r.sdks || []).length ? r.sdks.join(", ") : t("setup.noSdk") });
    if (r.claude){
      const s = r.claude.state;
      out.push({ label: "Claude Code", state: s === "ready" ? "ok" : "bad",
                 text: s === "ready" ? t("setup.claudeReady", { v: r.claude.version || "" }).trim()
                     : s === "missing" ? t("setup.claudeMissing") : s === "not-signed-in" ? t("setup.claudeSignIn") : t("setup.claudeError") });
    }
    if (hostPresent) out.push({ label: "WebView2", state: "ok", text: t("setup.webview") });
    return out;
  }

  async function open(firstRun){
    const r = await getJson("/api/setup/check");
    if (!r || !r.ok){ alert(t("setup.failed")); return; }
    if (firstRun || !r.setupSeen) api("/api/setup/seen", { method: "POST" }).catch(() => {});
    openDialog(t("setup.title"), b => {
      b.classList.add("setup");
      div("hint", esc(firstRun ? t("setup.intro") : t("setup.introAgain")), b);
      div(r.buildReady ? "setup-sum ok" : "setup-sum bad", esc(r.summary || t("setup.allReady")), b);
      const tbl = div("setup-rows", null, b);
      for (const x of rows(r, SaHost.present)){
        const line = div("setup-row " + x.state, `<b>${esc(x.label)}</b><span>${esc(x.text)}</span>`, tbl);
        if (x.link){
          const a = document.createElement("a");
          a.href = x.link; a.textContent = x.linkText; a.target = "_blank"; a.rel = "noopener";   // the desktop app opens it in the default browser
          line.lastElementChild.append(" ", a);
        }
      }
      div("hint", esc(t("setup.optional")), b);
      const btns = div("btns", null, b);
      if (!r.anyCivil3D) btns.appendChild(btn(t("setup.chooseFolder"), () => { closeDialog(); openSettings(); }));
      if (SaHost.present) btns.appendChild(btn(t("setup.copyDiag"), copyDiagnostics));
      btns.append(btn(t("setup.again"), () => { closeDialog(); open(false); }), btn(t("setup.close"), cancelDialog));
    });
  }

  async function copyDiagnostics(){
    if (!SaHost.present) return;
    try{ const ok = await SaHost.copyDiagnostics(); setStatus(ok ? "ok" : "warn", t(ok ? "setup.copied" : "setup.copyFailed")); }
    catch(e){ alert(t("setup.copyFailedWhy", { text: e.message })); }
  }

  // first run of the desktop app: after the page's start-up (Proj.start), once per machine
  async function firstRun(){
    if (!SaHost.present || !Edition.on("build")) return;
    for (let i = 0; i < 150 && (Proj.opening || !Proj.settings); i++) await new Promise(r => setTimeout(r, 200));
    const r = await getJson("/api/setup/check");
    if (r && r.ok && !r.setupSeen && $("modal").hidden) open(true);
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") window.addEventListener("load", () => { firstRun(); });
  return { rows, open, copyDiagnostics };
})();
if (typeof module !== "undefined") module.exports = SetupUI;

// Round 12: which edition this server is (desktop | web) and what it can do (build, ai, mcp).
//   index.html carries <meta name="sa-edition" content="{json}"> (SA.Server/Security/ApiGuard.cs + SaStudio.EditionMeta),
//   so the page knows before anything is drawn; /api/info answers the same fields.
//   No meta (an older server, a file opened directly) = desktop, everything on.
//   Commands with needs: "build" | "ai" | "mcp" | "browser" | "underlay" are hidden when the feature is off (js/commands.js), palettes too (js/dock.js).
"use strict";
const Edition = (() => {
  function from(o){
    o = o && typeof o === "object" ? o : {};
    const f = o.features && typeof o.features === "object" ? o.features : {};
    return {
      edition: o.edition === "web" ? "web" : "desktop",
      product: typeof o.product === "string" && o.product ? o.product : "SA Drawing Studio",
      version: typeof o.appVersion === "string" ? o.appVersion : "",
      features: { build: f.build !== false, ai: f.ai !== false, mcp: f.mcp !== false, browser: f.browser !== false, underlay: f.underlay !== false },   // round 15: browser · round 16: underlay
      // round 13: the host can show native dialogs (desktop shell); missing = no
      host: { nativeDialogs: !!(o.host && typeof o.host === "object" && o.host.nativeDialogs === true) }
    };
  }
  let cur = from(null);
  if (typeof document !== "undefined"){
    const m = document.querySelector('meta[name="sa-edition"]');
    if (m){ try{ cur = from(JSON.parse(m.content)); }catch{} }
  }
  // no need = always on; round 13: need "host" = only inside the desktop shell (window.saHost, js/host.js)
  const on = need => !need || (need === "host" ? !!(typeof globalThis !== "undefined" && globalThis.saHost) : cur.features[need] !== false);
  // the app part of the tab title: desktop keeps "SA Drawing Studio"; web says it is the web edition (t() of js/i18n.js)
  const title = () => cur.edition === "web" && typeof t === "function" ? t("edition.title", { product: cur.product }) : "SA Drawing Studio";
  return { from, on, title, set(o){ cur = from(o); }, get info(){ return cur; } };
})();
if (typeof module !== "undefined") module.exports = Edition;
// web edition: the tab title says so (the desktop default keeps "SA Drawing Studio")
if (typeof document !== "undefined" && Edition.info.edition === "web") document.title = Edition.title();

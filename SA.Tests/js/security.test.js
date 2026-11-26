// Round 11 M1: t() of js/i18n.js, and no page code sends a raw request to /api (every call goes through api() in core.js,
// which adds X-SA-Token). Run: node SA.Tests/js/security.test.js
"use strict";
const fs = require("fs"), path = require("path");
const { t, I18N } = require("../../SA.Server/wwwroot/js/i18n.js");
const JS = path.join(__dirname, "../../SA.Server/wwwroot/js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };

console.log("t()");
test("known key, variables, missing key, missing variable", () => {
  I18N.EN["test.x"] = "Proposed {id}: {n} changes";
  ok(t("api.stale").includes("Reload"), "known");
  ok(t("test.x", { id: "AI3", n: 4 }) === "Proposed AI3: 4 changes", "vars");
  ok(t("no.such.key") === "no.such.key", "missing key = key");
  ok(t("test.x", { id: "AI3" }) === "Proposed AI3: {n} changes", "missing var stays");
  delete I18N.EN["test.x"];
});
test("every EN string is English text (no Thai)", () => {
  for (const [k, v] of Object.entries(I18N.EN)) ok(!/[฀-๿]/.test(v), k);
});

console.log("\nraw /api requests");
const files = fs.readdirSync(JS).filter(f => f.endsWith(".js"));
test("no sendBeacon (it cannot send the token)", () => {
  for (const f of files) ok(!/sendBeacon\s*\(/.test(fs.readFileSync(path.join(JS, f), "utf8")), f);
});
test("rawFetch is used only inside core.js (api() and the fetch wrapper)", () => {
  for (const f of files){
    const n = (fs.readFileSync(path.join(JS, f), "utf8").match(/rawFetch\s*\(/g) || []).length;
    ok(f === "core.js" ? n === 2 : n === 0, `${f}: ${n}`);
  }
});
test("core.js: api() adds X-SA-Token and the fetch wrapper sends every /api URL through api()", () => {
  const s = fs.readFileSync(path.join(JS, "core.js"), "utf8");
  ok(/h\.set\("X-SA-Token", SA_TOKEN\)/.test(s), "header");
  ok(/meta\[name="sa-token"\]/.test(s), "meta");
  ok(/window\.fetch = async/.test(s), "wrapper");
  ok(/if \(typeof url !== "string" \|\| !url\.startsWith\("\/api\/"\)\) return rawFetch\(url, opt\);/.test(s), "only non-/api goes raw");
});
test("i18n.js loads before core.js in index.html", () => {
  const h = fs.readFileSync(path.join(JS, "../index.html"), "utf8");
  const i = h.indexOf('src="js/i18n.js"'), c = h.indexOf('src="js/core.js"');
  ok(i > 0 && i < c, "order");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

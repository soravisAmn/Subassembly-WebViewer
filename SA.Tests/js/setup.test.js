// Round 13 M4: js/setup.js — the rows of the Setup check dialog from the server's answer
// Run: node SA.Tests/js/setup.test.js
"use strict";
global.t = require("../../SA.Server/wwwroot/js/i18n.js").t;
const SetupUI = require("../../SA.Server/wwwroot/js/setup.js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const eq = (exp, act, what) => { const a = JSON.stringify(act), e = JSON.stringify(exp); if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`); };

const answer = {
  civil3d: [
    { year: 2025, installed: false, sdkMajor: 8 },
    { year: 2026, installed: true, sdkMajor: 8, sdkOk: true, problem: null },
    { year: 2027, installed: true, sdkMajor: 10, sdkOk: false, problem: "Build for Civil 3D 2027 needs the .NET 10 SDK (or newer). Install it, then restart the app.",
      download: "https://dotnet.microsoft.com/download/dotnet/10.0" }],
  sdks: ["8.0.400"], claude: { state: "not-signed-in", version: "2.1.0" }
};
console.log("setup check");
test("rows: not installed, ready, missing SDK with its link, SDK list, Claude state, WebView2 only in the app", () => {
  const r = SetupUI.rows(answer, true);
  eq(["Civil 3D 2025", "Civil 3D 2026", "Civil 3D 2027", ".NET SDK", "Claude Code", "WebView2"], r.map(x => x.label), "labels");
  eq(["off", "ok", "bad", "ok", "bad", "ok"], r.map(x => x.state), "states");
  eq("https://dotnet.microsoft.com/download/dotnet/10.0", r[2].link, "link");
  eq("Download the .NET 10 SDK", r[2].linkText, "link text");
  eq("8.0.400", r[3].text, "sdks");
  eq(true, /sign in/.test(r[4].text), "claude text");
  eq(false, SetupUI.rows(answer, false).some(x => x.label === "WebView2"), "browser: no WebView2 row");
});
test("rows: no SDK at all, no Claude row when the AI feature is off, ready Claude shows its version", () => {
  const r = SetupUI.rows({ civil3d: [], sdks: [], claude: null }, false);
  eq([".NET SDK"], r.map(x => x.label), "only the SDK row");
  eq("bad", r[0].state, "no SDK");
  const c = SetupUI.rows({ civil3d: [], sdks: ["10.0.401"], claude: { state: "ready", version: "2.1.0" } }, false);
  eq("installed and signed in 2.1.0", c[1].text, "ready");
  eq("could not be checked: see AI › Chat", SetupUI.rows({ sdks: [], claude: { state: "error" } }, false)[1].text, "error");
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

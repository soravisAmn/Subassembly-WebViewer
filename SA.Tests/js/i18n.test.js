// Round 14: the string tables of js/i18n.js (EN default, TH optional) and the lint that keeps the UI translated.
// Run: node SA.Tests/js/i18n.test.js   (rules: docs/i18n.md)
"use strict";
const fs = require("fs"), path = require("path");
const I = require("../../SA.Server/wwwroot/js/i18n.js");
const { thaiCodeLines, thaiHtmlLines, code } = require("./i18n-scan.js");
const { t, I18N } = I;
const WWW = path.join(__dirname, "../../SA.Server/wwwroot"), JS = path.join(WWW, "js");

// Files that still hold Thai UI text in code. Each milestone removes the files it migrated; empty at the end of round 14.
const ALLOW = new Set([
  
  
  
  
]);

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + e.message); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const varsOf = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",");
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const jsFiles = fs.readdirSync(JS).filter(f => f.endsWith(".js"));

console.log("i18n tables");
test("EN and TH have the same keys and the same {vars} per key", () => {
  const en = Object.keys(I18N.EN), th = Object.keys(I18N.TH);
  const onlyEn = en.filter(k => !has(I18N.TH, k)), onlyTh = th.filter(k => !has(I18N.EN, k));
  ok(!onlyEn.length, "missing in TH: " + onlyEn.join(", "));
  ok(!onlyTh.length, "missing in EN: " + onlyTh.join(", "));
  const bad = en.filter(k => varsOf(I18N.EN[k]) !== varsOf(I18N.TH[k]));
  ok(!bad.length, "different {vars}: " + bad.join(", "));
});
test("every string is a non-empty string; EN has no Thai", () => {
  for (const L of ["EN", "TH"]) for (const [k, v] of Object.entries(I18N[L])) ok(typeof v === "string" && v.length, L + " " + k);
  for (const [k, v] of Object.entries(I18N.EN)) ok(!/[฀-๿]/.test(v), "Thai in EN " + k);
});
test("every key renders in both languages with sample vars (no {x} or undefined left)", () => {
  for (const L of ["en", "th"]){
    I.setLang(L);
    for (const k of Object.keys(I18N.EN)){
      const names = varsOf(I18N.EN[k]).split(",").filter(Boolean), vars = {};
      for (const n of names) vars[n] = "\u0001";
      const s = t(k, vars);
      // every {var} is filled; literal braces around a var ("{{name}}" = a placeholder the user types) are text
      ok(!names.some(n => s.includes("{" + n + "}")) && !s.includes("undefined"), L + " " + k + ": " + s);
    }
  }
  I.setLang("en");
});
test("key names: area.thing (letters, digits, _ - . only)", () => {
  for (const k of Object.keys(I18N.EN)) ok(/^[a-z][\w-]*(\.[\w-]+)+$/.test(k), k);
});

console.log("t()");
test("language switch, EN fallback, {vars}, missing key, bad language", () => {
  I.setLang("th");
  ok(I.uiLang() === "th" && t("chat.send") === I18N.TH["chat.send"], "th");
  I18N.EN["test.onlyEn"] = "Only {x}";
  ok(t("test.onlyEn", { x: 1 }) === "Only 1", "falls back to EN");
  delete I18N.EN["test.onlyEn"];
  ok(t("no.such.key") === "no.such.key", "missing key = key");
  I.setLang("en");
  ok(t("chat.send") === "Send", "en");
  ok(t("setup.download", {}) === "Download the .NET {n} SDK", "missing var stays");
  I.setLang("xx");
  ok(I.uiLang() === "en", "unknown language = en");
});
test("languages: en and th, each named in its own language", () => {
  ok(JSON.stringify(Object.keys(I.I18N_LANGS)) === '["en","th"]', "list");
  ok(I.I18N_LANGS.en === "English" && I.I18N_LANGS.th === "ไทย", "names");
});

console.log("lint");
test("every literal t(\"…\") / data-i18n*=\"…\" key exists in both tables", () => {
  const miss = [];
  for (const f of jsFiles){
    const src = code(fs.readFileSync(path.join(JS, f), "utf8"));
    for (const m of src.matchAll(/(?<![\w.$])(?:t|tr|tx)\(\s*"([^"]+)"/g))
      if (!m[1].endsWith(".") && (!has(I18N.EN, m[1]) || !has(I18N.TH, m[1]))) miss.push(f + ": " + m[1]);
  }
  const html = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  for (const m of html.matchAll(/data-i18n(?:-title|-placeholder|-aria|-html)?="([^"]+)"/g))
    if (!has(I18N.EN, m[1]) || !has(I18N.TH, m[1])) miss.push("index.html: " + m[1]);
  ok(!miss.length, "missing keys: " + miss.join(", "));
});
test("no Thai in JS code or index.html outside i18n.js and the allow-list (comments ignored)", () => {
  const bad = [];
  for (const f of jsFiles){
    if (f === "i18n.js" || ALLOW.has(f)) continue;
    const lines = thaiCodeLines(fs.readFileSync(path.join(JS, f), "utf8"));
    if (lines.length) bad.push(f + ":" + lines.slice(0, 5).join(","));
  }
  if (!ALLOW.has("index.html")){
    const lines = thaiHtmlLines(fs.readFileSync(path.join(WWW, "index.html"), "utf8"));
    if (lines.length) bad.push("index.html:" + lines.slice(0, 5).join(","));
  }
  ok(!bad.length, "Thai UI text outside the table (use t()): " + bad.join(" · "));
});
test("the allow-list has no stale entries (a migrated file leaves it)", () => {
  const stale = [...ALLOW].filter(f => f === "index.html"
    ? !thaiHtmlLines(fs.readFileSync(path.join(WWW, f), "utf8")).length
    : !fs.existsSync(path.join(JS, f)) || !thaiCodeLines(fs.readFileSync(path.join(JS, f), "utf8")).length);
  ok(!stale.length, "remove from ALLOW: " + stale.join(", "));
});
test("i18n.js loads before every other app script in index.html", () => {
  const h = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
  const first = h.match(/<script src="js\/([\w-]+)\.js"/);
  ok(first && first[1] === "i18n", "first app script: " + (first && first[1]));
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // the summary line SA.Tests/test-all.js reads
if (failed) process.exit(1);

// Round 14: a small JS tokeniser for the i18n lint (SA.Tests/js/i18n.test.js).
// scan(src) -> [{ kind: "comment" | "str" | "tpl" | "regex", text, line }] — template literals are split at ${…},
// so text inside ${} is scanned as code. Good enough for the app's own files (not a full JS parser).
"use strict";
function scan(src){
  const out = [], n = src.length, stack = [];
  let i = 0, line = 1, prev = "";
  const push = (kind, text, l, at) => out.push({ kind, text, line: l, at });
  function tpl(){
    const l0 = line; let buf = "";
    while (i < n){
      const c = src[i];
      if (c === "\\"){ buf += src.substr(i, 2); i += 2; continue; }
      if (c === "\n") line++;
      if (c === "`"){ i++; push("tpl", buf, l0); return "end"; }
      if (c === "$" && src[i + 1] === "{"){ i += 2; push("tpl", buf, l0); stack.push(0); return "expr"; }
      buf += c; i++;
    }
    push("tpl", buf, l0); return "end";
  }
  while (i < n){
    const c = src[i], d = src[i + 1];
    if (c === "\n"){ line++; i++; continue; }
    if (c === "/" && d === "/"){ const e = src.indexOf("\n", i); const end = e < 0 ? n : e; push("comment", src.slice(i, end), line, i); i = end; continue; }
    if (c === "/" && d === "*"){
      const e = src.indexOf("*/", i + 2), end = e < 0 ? n : e + 2, s = src.slice(i, end);
      push("comment", s, line, i); line += (s.match(/\n/g) || []).length; i = end; continue;
    }
    if (c === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev) || /\b(return|typeof|case)\s*$/.test(src.slice(Math.max(0, i - 8), i)))){
      let j = i + 1, cls = false;
      while (j < n && src[j] !== "\n"){
        if (src[j] === "\\"){ j += 2; continue; }
        if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; else if (src[j] === "/" && !cls) break;
        j++;
      }
      push("regex", src.slice(i, j + 1), line); i = j + 1; while (/[a-z]/.test(src[i] || "")) i++; prev = "x"; continue;
    }
    if (c === '"' || c === "'"){
      const l0 = line; let buf = ""; i++;
      while (i < n && src[i] !== c && src[i] !== "\n"){ if (src[i] === "\\"){ buf += src.substr(i, 2); i += 2; continue; } buf += src[i]; i++; }
      i++; push("str", buf, l0); prev = "x"; continue;
    }
    if (c === "`"){ i++; prev = tpl() === "end" ? "x" : "{"; continue; }
    if (stack.length){
      if (c === "{") stack[stack.length - 1]++;
      else if (c === "}"){
        if (stack[stack.length - 1] === 0){ stack.pop(); i++; prev = tpl() === "end" ? "x" : "{"; continue; }
        stack[stack.length - 1]--;
      }
    }
    if (!/\s/.test(c)) prev = /[\w$)\].]/.test(c) ? "x" : c;
    i++;
  }
  return out;
}
const THAI = /[฀-๿]/;
// lines of code (strings / templates, not comments) that hold Thai
const thaiCodeLines = src => [...new Set(scan(src).filter(x => (x.kind === "str" || x.kind === "tpl") && THAI.test(x.text)).map(x => x.line))];
// index.html: Thai outside <!-- comments -->
const thaiHtmlLines = html => html.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, " ")).split("\n").map((l, k) => THAI.test(l) ? k + 1 : 0).filter(Boolean);
// the source with comments blanked out (same length and lines), for regex scans of code
const code = src => { let r = src; for (const x of scan(src)) if (x.kind === "comment") r = r.slice(0, x.at) + x.text.replace(/[^\r\n]/g, " ") + r.slice(x.at + x.text.length); return r; };
module.exports = { scan, code, thaiCodeLines, thaiHtmlLines, THAI };

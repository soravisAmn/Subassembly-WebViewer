// Round 16b: Markdown of the AI chat's replies (SA.Server/wwwroot/js/mdrender.js, markdown-it in wwwroot/lib/markdown).
// Rendering, streaming prefixes, the attack list (docs/security.md "Chat output") and the limits. No DOM.
// Run: node SA.Tests/js/mdrender.test.js
"use strict";
const MdRender = require("../../SA.Server/wwwroot/js/mdrender.js");
const { t, I18N } = require("../../SA.Server/wwwroot/js/i18n.js");

let passed = 0, failed = 0;
function test(name, body){
  try{ body(); passed++; console.log("  PASS  " + name); }
  catch(e){ failed++; console.log("  FAIL  " + name + "\n        " + String(e.message).slice(0, 400)); }
}
const ok = (c, what) => { if (!c) throw new Error(what); };
const R = s => MdRender.render(s, { tr: t });

// every tag of the output is on the allow-list, every attribute is ours, every href is http(s)
const TAGS = new Set(["p", "br", "h1", "h2", "h3", "h4", "strong", "em", "del", "code", "pre", "ul", "ol", "li", "blockquote", "hr",
                      "a", "table", "thead", "tbody", "tr", "th", "td", "span", "div", "button"]);
const ATTRS = new Set(["href", "title", "rel", "target", "class", "data-md", "type", "start"]);
function safe(h, what){
  for (const m of h.matchAll(/<\/?([a-zA-Z][\w-]*)([^>]*)>/g)){
    ok(TAGS.has(m[1].toLowerCase()), `${what}: tag <${m[1]}> in ${h.slice(0, 200)}`);
    for (const a of m[2].matchAll(/\s([^\s=]+)(?:="([^"]*)")?/g)){
      ok(ATTRS.has(a[1]), `${what}: attribute ${a[1]}`);
      if (a[1] === "href") ok(/^https?:\/\/[^/]/i.test(a[2]), `${what}: href ${a[2]}`);
      if (a[1] === "class") ok(/^[\w -]+$/.test(a[2]) && a[2].split(" ").every(c => /^(md-[\w-]+|ghost)$/.test(c)), `${what}: class ${a[2]}`);
    }
  }
  // a "<" that is not one of our tags would be text that escaped escaping
  for (const m of h.matchAll(/<(?!\/?(?:p|br|h[1-4]|strong|em|del|code|pre|ul|ol|li|blockquote|hr|a|table|thead|tbody|tr|th|td|span|div|button)[\s>])/g))
    throw new Error(`${what}: unescaped < at ${m.index}: ${h.slice(m.index, m.index + 40)}`);
  // the forbidden words are checked in the markup (the tags); in the visible text they are harmless escaped words
  // (a reply may talk about "javascript:" or show "<img onerror>": it is shown as plain text, decision 2)
  const markup = (h.match(/<[^>]*>/g) || []).join("");
  const bad = [/<script/i, /\son\w+=/i, /javascript:/i, /<img/i, /<iframe/i, /<svg/i, /style=/i, /vbscript:/i, /data:/i, /file:/i, /\bid=/i];
  for (const b of bad) ok(!b.test(markup), `${what}: ${b} in the markup of ${h.slice(0, 300)}`);
}

console.log("rendering");
test("table with alignment: own classes, no style", () => {
  const h = R("| id | file | n |\n|:--|:-:|--:|\n| AI1 | a.cs | 12 |");
  ok(h.includes('<div class="md-table">') && h.includes('<div class="md-scroll"><table>'), h);
  ok(h.includes('<th class="md-l">id</th>') && h.includes('<th class="md-c">file</th>') && h.includes('<td class="md-r">12</td>'), h);
  ok(h.includes('data-md="copy-table"') && h.includes(">Copy table<"), "copy table button");
  safe(h, "table");
});
test("table with inline code / bold / link in cells; header-only table", () => {
  const h = R("| a | b |\n|---|---|\n| `x<y` | **b** [s](https://example.com/p?q=1&r=2) |");
  ok(h.includes("<code>x&lt;y</code>") && h.includes("<strong>b</strong>") && h.includes('href="https://example.com/p?q=1&amp;r=2"'), h);
  const hh = R("| only | head |\n|---|---|");
  ok(hh.includes("<thead>") && hh.includes(">only</th>"), hh);
  safe(h, "cells"); safe(hh, "header only");
});
test("headings 1-6 are h1-h4 with md-h", () => {
  const h = R("# a\n## b\n### c\n#### d\n##### e\n###### f");
  for (const [tag, x] of [["h1", "a"], ["h2", "b"], ["h3", "c"], ["h4", "d"], ["h4", "e"], ["h4", "f"]])
    ok(h.includes(`<${tag} class="md-h">${x}</${tag}>`), tag + x + " " + h);
  safe(h, "headings");
});
test("bold, italic, strike, inline code with backticks, line breaks", () => {
  const h = R("**b** *i* ~~s~~ `` a`b ``\nnext");
  ok(h === "<p><strong>b</strong> <em>i</em> <del>s</del> <code>a`b</code><br>next</p>", h);
});
test("nested lists, ordered start, quote, rule", () => {
  const h = R("- a\n  - b\n    1. c\n- d\n\n3. x\n4. y\n\n> quote **q**\n\n---");
  ok(h.includes("<ul><li>a<ul><li>b<ol><li>c</li></ol></li></ul></li><li>d</li></ul>"), h);
  ok(h.includes('<ol start="3"><li>x</li><li>y</li></ol>'), h);
  ok(h.includes("<blockquote><p>quote <strong>q</strong></p></blockquote>") && h.includes("<hr>"), h);
  safe(h, "lists");
});
test("code fence with language: label, Copy button, escaped code; no class from the language", () => {
  const h = R("```csharp\nvar a = 1 < 2 && b;\n```");
  ok(h.includes('<span class="md-lang">csharp</span>') && h.includes('data-md="copy-code"'), h);
  ok(h.includes("<pre><code>var a = 1 &lt; 2 &amp;&amp; b;</code></pre>"), h);
  const evil = R('```"><script>alert(1)</script> x\ncode\n```');
  safe(evil, "fence info");
});
test("links: http(s) shown with the real URL as tooltip, new tab marker, rel", () => {
  const h = R("see [the docs](https://example.com/a)");
  ok(h.includes('<a href="https://example.com/a" title="https://example.com/a" rel="noopener noreferrer" target="_blank" data-md="link">the docs</a>'), h);
});
test("Thai text, Thai in table cells, mixed Thai / English", () => {
  const h = R("## สรุป\nเส้นนี้คือ **ผิวดิน** (surface)\n\n| จุด | ระดับ |\n|---|--:|\n| P1 ด้านซ้าย | 1.50 |");
  ok(h.includes('<h2 class="md-h">สรุป</h2>') && h.includes("<strong>ผิวดิน</strong>") && h.includes(">P1 ด้านซ้าย</td>"), h);
  safe(h, "thai");
});
test("very long line, empty text, whitespace only", () => {
  const long = "x".repeat(50000);
  ok(R(long) === `<p>${long}</p>`, "long line");
  ok(R("") === "" && R("   \n ") === "" && R(null) === "", "empty");
});
test("not supported stays text: raw HTML, footnotes, math, task boxes", () => {
  const h = R("<b>x</b> [^1] $a^2$ \n\n- [ ] task\n\n[^1]: note");
  ok(h.includes("&lt;b&gt;x&lt;/b&gt;") && h.includes("[ ] task") && h.includes("$a^2$"), h);
  safe(h, "unsupported");
});

console.log("\nstreaming prefixes");
test("every prefix of a reply (table, fence, bold, link) renders, never throws, never lets text become markup", () => {
  const sample = "## Tabs\n\nHere is **the list**:\n\n| id | file | points |\n|:--|---|--:|\n| T1 | `a.cs` | 12 |\n| T2 | b.cs | 3 |\n\n"
               + "```cs\nvar x = \"<b>\";\n```\n\nSee [docs](https://example.com) <script>x</script> and ~~old~~ *end*";
  for (let i = 0; i <= sample.length; i++) safe(R(sample.slice(0, i)), "prefix " + i);
});
test("incomplete constructs: no separator = no table, open fence = code block, open ** = literal", () => {
  ok(!R("| a | b |\n| x").includes("<table"), "table waits for the separator line");
  ok(R("| a | b |\n|---|---|").includes("<table"), "separator arrived");
  const f = R("text\n```cs\nvar a = 1;");
  ok(f.includes("<pre><code>var a = 1;</code></pre>"), f);
  ok(R("a **bold") === "<p>a **bold</p>", R("a **bold"));
});

console.log("\nattack list");
const ATTACKS = {
  script: "<script>alert(1)</script>",
  imgOnerror: '<img src=x onerror="alert(1)">',
  iframe: '<iframe src="https://evil"></iframe>',
  svgOnload: "<svg onload=alert(1)>",
  jsLink: "[x](javascript:alert(1))",
  jsLinkMixed: "[x](JaVaScRiPt:alert(1))",
  jsEntity: "[x](&#106;avascript:alert(1))",
  jsTab: "[x](java\tscript:alert(1))",
  dataLink: "[x](data:text/html,<script>alert(1)</script>)",
  dataB64: "[x](data:text/html;base64,PHNjcmlwdD4=)",
  fileLink: "[x](file:///C:/Windows/win.ini)",
  vbs: "[x](vbscript:msgbox(1))",
  protoRel: "[x](//evil.example/a)",
  relative: "[x](/api/settings)",
  autolinkJs: "<javascript:alert(1)>",
  image: "![x](https://evil.example/track.png)",
  imageJs: "![x](javascript:alert(1))",
  linkTextHtml: "[<img src=x onerror=alert(1)>](https://example.com)",
  titleQuotes: '[x](https://example.com "a\\" onmouseover=\\"alert(1)")',
  hrefQuotes: '[x](https://example.com/"onmouseover="alert(1))',
  styleAttr: '<p style="position:fixed">x</p>',
  cellAnchor: '| a |\n|---|\n| <a href="javascript:alert(1)">x</a> |',
  refLink: "[x][r]\n\n[r]: javascript:alert(1)",
  entities: "&lt;script&gt; &#60;script&#62; &amp;lt;",
  emphasisBomb: "*".repeat(5000) + "a" + "_".repeat(5000),
  nestingBomb: ">".repeat(2000) + " deep",
  listBomb: Array.from({ length: 300 }, (_, i) => " ".repeat(i * 2) + "- x").join("\n"),
  bracketBomb: "[".repeat(20000) + "x" + "](".repeat(5000)
};
for (const [name, s] of Object.entries(ATTACKS)) test("attack: " + name, () => {
  const h = R(s);
  safe(h, name);
  if (/^(image|imageJs)$/.test(name)) ok(!/src=/.test(h), "image source");
});
test("attack: image renders alt text + a normal link, never an image", () => {
  const h = R("![plan](https://example.com/p.png)");
  ok(h === '<p>plan (<a href="https://example.com/p.png" title="https://example.com/p.png" rel="noopener noreferrer" target="_blank" data-md="link">https://example.com/p.png</a>)</p>', h);
});
test("attack: a bad link shows its text only", () => {
  ok(R("[click](javascript:alert(1))") === "<p>[click](javascript:alert(1))</p>", R("[click](javascript:alert(1))"));
});
test("attack: 1 MB single line = plain text note, fast", () => {
  const t0 = Date.now(), h = R("<script>" + "a".repeat(1 << 20));
  ok(h.startsWith('<p class="md-note">') && h.includes('<pre class="md-raw">&lt;script&gt;'), h.slice(0, 200));
  ok(Date.now() - t0 < 2000, "took " + (Date.now() - t0) + " ms");
  safe(h.slice(0, 1000), "1 MB");
});
test("attack: 500-row table is cut at 200 rows with Show raw text", () => {
  const s = "| a | b |\n|---|---|\n" + Array.from({ length: 500 }, (_, i) => `| r${i} | <x> |`).join("\n");
  const h = R(s);
  ok((h.match(/<tr>/g) || []).length === 201, "rows " + (h.match(/<tr>/g) || []).length);
  ok(h.includes(">r199<") && !h.includes(">r200<") && h.includes('data-md="raw"'), "cut");
  safe(h, "500 rows");
});
test("limits: over 200 KB = plain text; 40 columns cut to 30", () => {
  const big = "word ".repeat(41000);
  ok(big.length > MdRender.LIMITS.maxChars && R(big).startsWith('<p class="md-note">'), "200 KB");
  ok(!R("word ".repeat(39000)).startsWith('<p class="md-note">'), "under the limit");
  const cols = 40, row = c => "|" + Array.from({ length: cols }, (_, i) => ` ${c}${i} `).join("|") + "|";
  const h = R([row("h"), "|" + "---|".repeat(cols), row("c")].join("\n"));
  ok(h.includes(">h29<") && !h.includes(">h30<") && h.includes(">c29<") && !h.includes(">c30<") && h.includes('data-md="raw"'), "cols");
});

console.log("\nhelpers");
test("safeUrl: http(s) with a host only", () => {
  for (const u of ["https://a.b/c", "http://localhost:5051/x", "HTTPS://A.B"]) ok(MdRender.safeUrl(u) === u.trim(), u);
  for (const u of ["javascript:x", "data:x", "file:///c", "//a.b", "/x", "mailto:a@b", "https:/x", "https://a b", 'https://a"b', "", null])
    ok(MdRender.safeUrl(u) === null, String(u));
});
test("tableTsv: tabs and line breaks inside cells become spaces; CRLF rows", () => {
  ok(MdRender.tableTsv([["a", "b\tc"], ["ผิว\nดิน", 1.5]]) === "a\tb c\r\nผิว ดิน\t1.5", MdRender.tableTsv([["a", "b\tc"], ["ผิว\nดิน", 1.5]]));
});
test("every chat.md.* key used by the renderer is in both tables", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "../../SA.Server/wwwroot/js/mdrender.js"), "utf8");
  const keys = [...src.matchAll(/tr\("(chat\.md\.[\w.]+)"/g)].map(m => m[1]);
  ok(keys.length >= 5, "keys found " + keys.length);
  for (const k of keys) ok(I18N.EN[k] && I18N.TH[k], k);
});

console.log(`\n${passed} ผ่าน, ${failed} ไม่ผ่าน`);   // summary line read by test-all.js
process.exitCode = failed ? 1 : 0;

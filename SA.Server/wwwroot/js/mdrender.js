// Markdown of the AI chat's replies (round 16b, docs/ai-chat.md "Markdown", docs/security.md "Chat output").
//   The model's text is untrusted data. markdown-it (lib/markdown, html: false) only parses it; the HTML is built
//   here from the tokens with an allow-list: fixed tags, our own classes, every text escaped, links http(s) only,
//   no images, no style / id / event attributes. Pure: no DOM, testable in node (SA.Tests/js/mdrender.test.js).
//   UI text (button labels, notes) comes from opts.tr (the page's t()), so this file has no strings of its own.
"use strict";

const MdRender = (() => {
  const LIMITS = { maxChars: 200000, maxRows: 200, maxCols: 30, langChars: 20, nesting: 40 };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  let parser = null;
  function lib(){
    if (parser) return parser;
    const make = typeof markdownit === "function" ? markdownit
      : typeof require === "function" ? require("../lib/markdown/markdown-it.min.js") : null;
    if (!make) return null;
    parser = make({ html: false, linkify: false, typographer: false, breaks: true, maxNesting: LIMITS.nesting });
    return parser;
  }

  // http: / https: with a host, nothing else (javascript:, data:, file:, vbscript:, mailto:, relative, //host)
  function safeUrl(u){
    u = String(u == null ? "" : u).trim();
    if (u.length > 2048 || /[\s\u0000-\u001f\u007f"'<>`\\]/.test(u)) return null;
    return /^https?:\/\/[^/?#]/i.test(u) ? u : null;
  }
  const link = (url, inner) => `<a href="${esc(url)}" title="${esc(url)}" rel="noopener noreferrer" target="_blank" data-md="link">${inner}</a>`;

  // inline tokens -> HTML (text always escaped; unknown tokens = their text)
  function inline(toks, linkDepth = 0){
    let out = "";
    const open = [];                                         // per link_open: rendered as <a>?
    for (const t of toks || []){
      switch (t.type){
        case "text": case "text_special": out += esc(t.content); break;
        case "softbreak": case "hardbreak": out += "<br>"; break;
        case "code_inline": out += `<code>${esc(t.content)}</code>`; break;
        case "strong_open": out += "<strong>"; break;
        case "strong_close": out += "</strong>"; break;
        case "em_open": out += "<em>"; break;
        case "em_close": out += "</em>"; break;
        case "s_open": out += "<del>"; break;
        case "s_close": out += "</del>"; break;
        case "link_open": {
          const url = linkDepth + open.filter(Boolean).length === 0 ? safeUrl(t.attrGet ? t.attrGet("href") : null) : null;
          open.push(!!url);
          if (url) out += `<a href="${esc(url)}" title="${esc(url)}" rel="noopener noreferrer" target="_blank" data-md="link">`;
          break;
        }
        case "link_close": if (open.pop()) out += "</a>"; break;
        case "image": {                                      // never loaded: alt text + the address as a normal link
          const alt = plain(t.children) || t.content || "";
          const url = linkDepth + open.filter(Boolean).length === 0 ? safeUrl(t.attrGet ? t.attrGet("src") : null) : null;
          out += esc(alt) + (url ? ` (${link(url, esc(url))})` : "");
          break;
        }
        default: if (t.content) out += esc(t.content);       // html_inline (cannot happen with html: false) and anything new
      }
    }
    while (open.length) if (open.pop()) out += "</a>";       // never leave an <a> open
    return out;
  }
  // inline tokens -> plain text (image alt, table copy)
  function plain(toks){
    let s = "";
    for (const t of toks || []){
      if (t.type === "softbreak" || t.type === "hardbreak") s += " ";
      else if (t.type === "image") s += plain(t.children) || t.content || "";
      else if (t.content) s += t.content;
    }
    return s;
  }

  const ALIGN = { left: "md-l", center: "md-c", right: "md-r" };
  const alignOf = t => {
    const m = /text-align:\s*(left|center|right)/.exec((t.attrGet && t.attrGet("style")) || "");
    return m ? ` class="${ALIGN[m[1]]}"` : "";
  };
  const H = n => "h" + Math.min(4, Math.max(1, n));

  function codeBlock(content, info, tr){
    const lang = String(info || "").trim().split(/\s+/)[0].slice(0, LIMITS.langChars);
    const body = String(content).replace(/\n$/, "");
    return `<div class="md-code"><div class="md-code-head"><span class="md-lang">${esc(lang)}</span>`
         + `<button type="button" class="ghost md-btn" data-md="copy-code">${esc(tr("chat.md.copy"))}</button></div>`
         + `<pre><code>${esc(body)}</code></pre></div>`;
  }

  // the whole text as it is (too long, "Show raw text")
  const raw = (text, note) => (note ? `<p class="md-note">${esc(note)}</p>` : "") + `<pre class="md-raw">${esc(text)}</pre>`;

  // text -> HTML string. opts.tr = t() of the page (key -> text)
  function render(text, opts = {}){
    const tr = opts.tr || (k => k);
    text = String(text == null ? "" : text);
    if (!text.trim()) return "";
    if (text.length > LIMITS.maxChars) return raw(text, tr("chat.md.tooLong"));
    const md = lib();
    if (!md) return raw(text);
    let toks;
    try{ toks = md.parse(text, {}); }catch{ return raw(text); }

    let out = "";
    // table state: body rows / columns beyond the limits are skipped, with a note after the table
    let tb = null, skipRow = false, skipCell = false;
    for (const t of toks){
      if (tb){
        if (t.type === "tr_open"){
          tb.col = 0;
          if (tb.inBody && ++tb.rows > LIMITS.maxRows){ tb.cut = true; skipRow = true; continue; }
        }
        if (skipRow){ if (t.type === "tr_close") skipRow = false; continue; }
        if (t.type === "th_open" || t.type === "td_open"){
          if (++tb.col > LIMITS.maxCols){ tb.cut = true; skipCell = true; continue; }
        }
        if (skipCell){ if (t.type === "th_close" || t.type === "td_close") skipCell = false; continue; }
      }
      switch (t.type){
        case "paragraph_open": if (!t.hidden) out += "<p>"; break;
        case "paragraph_close": if (!t.hidden) out += "</p>"; break;
        case "heading_open": out += `<${H(+t.tag.slice(1))} class="md-h">`; break;
        case "heading_close": out += `</${H(+t.tag.slice(1))}>`; break;
        case "bullet_list_open": out += "<ul>"; break;
        case "bullet_list_close": out += "</ul>"; break;
        case "ordered_list_open": {
          const s = parseInt(t.attrGet && t.attrGet("start"), 10);
          out += Number.isFinite(s) && s !== 1 && s >= 0 && s < 1e9 ? `<ol start="${s}">` : "<ol>";
          break;
        }
        case "ordered_list_close": out += "</ol>"; break;
        case "list_item_open": out += "<li>"; break;
        case "list_item_close": out += "</li>"; break;
        case "blockquote_open": out += "<blockquote>"; break;
        case "blockquote_close": out += "</blockquote>"; break;
        case "hr": out += "<hr>"; break;
        case "fence": case "code_block": out += codeBlock(t.content, t.type === "fence" ? t.info : "", tr); break;
        case "table_open":
          tb = { rows: 0, col: 0, inBody: false, cut: false };
          out += `<div class="md-table"><div class="md-table-head"><button type="button" class="ghost md-btn" data-md="copy-table">${esc(tr("chat.md.copyTable"))}</button></div>`
               + `<div class="md-scroll"><table>`;
          break;
        case "table_close":
          out += "</table></div>";
          if (tb && tb.cut) out += `<p class="md-note">${esc(tr("chat.md.tableCut", { rows: LIMITS.maxRows, cols: LIMITS.maxCols }))} `
                                 + `<button type="button" class="ghost md-btn" data-md="raw">${esc(tr("chat.md.showRaw"))}</button></p>`;
          out += "</div>";
          tb = null;
          break;
        case "thead_open": out += "<thead>"; break;
        case "thead_close": out += "</thead>"; break;
        case "tbody_open": if (tb) tb.inBody = true; out += "<tbody>"; break;
        case "tbody_close": out += "</tbody>"; break;
        case "tr_open": out += "<tr>"; break;
        case "tr_close": out += "</tr>"; break;
        case "th_open": out += `<th${alignOf(t)}>`; break;
        case "th_close": out += "</th>"; break;
        case "td_open": out += `<td${alignOf(t)}>`; break;
        case "td_close": out += "</td>"; break;
        case "inline": out += inline(t.children); break;
        case "html_block": out += `<p>${esc(t.content)}</p>`; break;   // cannot happen with html: false
        default: if (t.content) out += `<p>${esc(t.content)}</p>`;      // a token type we do not know: its text only
      }
    }
    return out;
  }

  // Copy table: rows of cell texts -> tab-separated text (pastes into Excel as cells)
  const tableTsv = rows => rows.map(r => r.map(c => String(c == null ? "" : c).replace(/[\t\r\n]+/g, " ").trim()).join("\t")).join("\r\n");

  return { render, raw, safeUrl, tableTsv, esc, LIMITS };
})();
if (typeof module !== "undefined") module.exports = MdRender;

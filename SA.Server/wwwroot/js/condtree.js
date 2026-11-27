// ต้นไม้ Conditions ในแถบซ้าย (รอบ 5 M2) — โครง if / elif / switch ของส่วนที่วาด ใต้ subassembly (แทน flowchart ไปก่อน)
//   ◇ decision (ชื่อ / นิพจน์ / ชิปค่าสด) → กิ่ง (จำนวน object, ⚠ ยังไม่มี scenario) → object ในกิ่ง + decision ที่ซ้อน (elif)
//   object แสดง 2 ที่: ใต้กิ่ง และใน Points / Links / Shapes (ป้ายกิ่งสีกิ่ง) — คลิกที่ไหนก็เลือกตัวเดียวกัน
//   แก้ทุกอย่างผ่าน Logic API (logicops.js) + specEdit (Undo 1 ครั้งต่อการกระทำ) · ลาก object ไปวางที่กิ่ง / Points-Links-Shapes (= เกิดเสมอ) = Logic.setBranch
"use strict";

// ชิปค่าสด: if = ● จริง / ○ เท็จ / ? ไม่รู้ · switch = ค่า · กิ่ง = ✓ เกิด
function condChipHtml(v, kind){
  // undefined = ไม่ได้คำนวณ (กิ่งแม่ไม่เกิด) · null = คำนวณแล้วแต่ไม่รู้ค่า (หาจุดที่อ้างไม่ได้)
  if (v === undefined) return tx("condtree.text");
  if (kind === "switch") return v === null || v === undefined ? tx("condtree.unknown") : `<span class="lg-val t">= ${esc(Expr.num(v))}</span>`;
  return v === null || v === undefined ? tx("condtree.unknown") : v ? tx("condtree.true") : tx("condtree.false");
}
const caseText = (d, b) => d.kind === "switch" ? (b.case === "else" ? tx("logic.else") : `= ${b.case}`) : (b.case === true || b.case === "true" ? tx("logic.yes") : tx("logic.no"));
const lgOpts = it => ({ codeParams: codeParamsOf(it) });

// เรียกจาก treeItem — node = ตัวสร้างแถวของ renderTree · leaf(kind, obj, depth) = แถว object แบบเดียวกับใน Points / Links / Shapes
function treeConditions(node, h, it, ik, depth, leaf){
  const sp = it.spec, lg = sp.logic || {}, decs = lg.decisions || [], brs = lg.branches || [], conds = lg.conditions || [];
  const dr = drawRes[it.id], L = dr && dr.logic, ed_ = state.editing === it.id;
  const key = ik + ":cond";
  const btns = ed_ ? tx("condtree.condition", { v1: esc(it.id) })
                   + tx("condtree.switch", { v1: esc(it.id) }) : "";
  // ปุ่มอยู่บรรทัดของตัวเองใต้หัว (แถบซ้ายแคบ 280 px ก็เห็นครบ)
  node({ key, depth, cls: "lg-root", s: { type: "lg", item: it.id, k: "root" }, ctx: { kind: "lg", id: it.id, k: "root" },
         name: `Conditions <small>(${decs.length})</small>`, after: btns ? `<div class="lg-acts" style="padding-left:${6 + depth * 14 + 18}px">${btns}</div>` : "" });
  if (!isOpen(key)) return;
  if (!decs.length){ h.push(tx("condtree.noneYet", { v1: 6 + (depth + 1) * 14 + 18, v2: ed_ ? tx("condtree.pressConditionSwitch") : tx("condtree.enterEditToAdd") })); return; }
  const cov = projScenarios().length ? logicCoverage(it) : null;
  const walk = (parent, dep) => {
    for (const d of decs.filter(x => (x.parent || null) === parent)){
      const dk = ik + ":d:" + d.id, sw = d.kind === "switch";
      const c = !sw && conds.find(x => x.name === d.test);
      const name = `${sw ? '<small class="kw">switch</small> ' : ""}<b>${esc(d.test)}</b>${c ? `<small>${esc(c.expr)}</small>` : ""}${d.label && d.label !== d.test ? `<small class="lbl">${esc(d.label)}</small>` : ""}`;
      node({ key: dk, depth: dep, cls: "lg-dec", icon: '<span class="ic dec">◇</span>', s: { type: "lg", item: it.id, k: "dec", id: d.id },
             ctx: { kind: "lg", id: it.id, k: "dec", d: d.id }, name, title: (c && c.note) || tx("condtree.doubleClickEditThe", { id: d.id, v2: d.label ? " " + d.label : "" }),
             metaHtml: `<span data-tdec="${esc(d.id)}" data-it="${esc(it.id)}" data-sw="${sw ? 1 : ""}">${condChipHtml(L ? L.decisions[d.id] : undefined, sw ? "switch" : "")}</span>`,
             attrs: ` data-dec-edit="${esc(d.id)}"` });
      if (!isOpen(dk)) continue;
      for (const b of brs.filter(x => x.decision === d.id)){
        const bk = ik + ":b:" + b.id, objs = Spec.branchObjects(sp, b.id), on = !!(L && L.branches[b.id]);
        const miss = cov && !(cov.by[b.id] || []).length;
        node({ key: bk, depth: dep + 1, cls: "lg-br" + (on ? " on" : ""), s: { type: "lg", item: it.id, k: "br", id: b.id },
               ctx: { kind: "lg", id: it.id, k: "br", b: b.id },
               icon: `<span class="ic"><i class="brdot" style="background:${branchColor(sp, b.id)}"></i></span>`,
               name: `<span class="case">${esc(caseText(d, b))}</span> ${esc(b.label || b.id)} <small>${esc(b.id)}</small>`,
               title: (objs.length ? tx("condtree.clickSelect") + objs.map(o => o.id).join(", ") : tx("condtree.noObjectsInThis")) + (ed_ ? tx("condtree.dropObjectsHereMove") : ""),
               metaHtml: `${miss ? tx("condtree.text2") : ""}<span class="cnt">${objs.length}</span>`
                         + `<span class="tick" data-tbr="${esc(b.id)}" data-it="${esc(it.id)}">${on ? "✓" : ""}</span>`,
               attrs: ed_ ? ` data-drop="${esc(b.id)}" data-it="${esc(it.id)}"` : "" });
        if (!isOpen(bk)) continue;
        for (const o of objs) leaf(o.kind, Spec.byId(o.kind === "dpt" ? sp.points : o.kind === "dlink" ? sp.links : sp.shapes, o.id), dep + 2);
        walk(b.id, dep + 2);
      }
    }
  };
  walk(null, depth + 1);
}

// ---------------- Variables (รอบ 5 M3) ----------------
// variable (ตัวเลข) + เงื่อนไขที่ไม่มี decision ใช้ (bool — คำตอบ M0 ข้อ 3) · ชิป = ค่าตอนนี้ (ชนิดค่าแบบ parameter)
function varChipHtml(v, unit, bool){
  if (v === null || v === undefined) return tx("condtree.unknown");
  if (bool) return v ? tx("condtree.true") : tx("condtree.false");
  return `<span class="lg-val t">${esc(Spec.fmtUnit(unit || "number", Expr.num(v)))}</span>`;
}
function treeVariables(node, h, it, ik, depth){
  const sp = it.spec, lg = sp.logic || {}, vars = lg.variables || [], ed_ = state.editing === it.id, L = (drawRes[it.id] || {}).logic;
  const loneConds = (lg.conditions || []).filter(c => !(lg.decisions || []).some(d => d.test === c.name));
  const key = ik + ":vars";
  const btns = ed_ ? tx("condtree.variable", { v1: esc(it.id) }) : "";
  node({ key, depth, cls: "lg-root", s: { type: "lg", item: it.id, k: "vars" }, ctx: { kind: "lg", id: it.id, k: "vars" },
         name: `Variables <small>(${vars.length + loneConds.length})</small>`, after: btns ? `<div class="lg-acts" style="padding-left:${6 + depth * 14 + 18}px">${btns}</div>` : "" });
  if (!isOpen(key)) return;
  if (!vars.length && !loneConds.length){ h.push(tx("condtree.noneYet", { v1: 6 + (depth + 1) * 14 + 18, v2: ed_ ? tx("condtree.pressVariable") : "" })); return; }
  for (const v of vars){
    const n = (v.rules || []).length;
    node({ depth: depth + 1, cls: "lg-var", icon: '<span class="ic dec">𝑥</span>', s: { type: "lg", item: it.id, k: "var", id: v.name },
           ctx: { kind: "lg", id: it.id, k: "var", v: v.name },
           name: `<b>${esc(v.name)}</b><small>= ${esc(v.expr)}${n ? tx("condtree.ifRules", { n }) : ""}</small>`, title: (v.note ? v.note + " · " : "") + (ed_ ? tx("condtree.doubleClickEdit") : ""),
           metaHtml: `<span data-tvar="${esc(v.name)}" data-it="${esc(it.id)}" data-unit="${esc(v.unit || "")}">${varChipHtml(L && L.vars ? L.vars[v.name] : undefined, v.unit)}</span>`,
           attrs: ` data-var-edit="${esc(v.name)}"` });
  }
  for (const c of loneConds)
    node({ depth: depth + 1, cls: "lg-var", icon: '<span class="ic dec">◇</span>', s: { type: "lg", item: it.id, k: "cond", id: c.name },
           ctx: { kind: "lg", id: it.id, k: "cond", c: c.name },
           name: `<b>${esc(c.name)}</b><small class="kw">bool</small><small>${esc(c.expr)}</small>`, title: c.note || tx("condtree.conditionsNotUsedBy"),
           metaHtml: `<span data-tcond="${esc(c.name)}" data-it="${esc(it.id)}">${varChipHtml(L ? L.conds[c.name] : undefined, "", true)}</span>` });
}

// ---------------- Arrays (รอบ 5b M3) ----------------
// Array แต่ละตัว: N (นิพจน์ / คงที่) · สูงสุด · ชิป ×N ตอนนี้ · ℹ / ⚠ จาก Messages · ⚠ ยังไม่มี scenario ที่ N = 1 / สูงสุด
//   ใต้ Array: ชุด 1 (ต้นฉบับ), ชุด 2, … ✓ = เกิดตอนนี้ (จาง = ไม่เกิด) · คลิก Array = เลือกทั้ง Array · คลิกชุด = เลือกชุดนั้น
// Array ไม่เกิดทั้งก้อน (ชุดต้นฉบับอยู่ในกิ่งที่ไม่เกิด — ดู link ของชุด ไม่มี link = ดูจุด) → ชิป / ป้าย = – แทน ×N
const arrOff = (r, g) => { if (!r) return false; const ids = g.source.links.length ? g.source.links.map(id => r.links[id]) : g.source.points.map(id => r.pts[id]); return ids.every(q => q && q.off && !String(q.off).includes("#")); };
const arrNow = (r, g) => arrOff(r, g) ? "off" : !g.loop ? g.n : r && r.logic && r.logic.loops ? r.logic.loops[g.id] : undefined;
function arrIconHtml(r, id){
  const ms = r ? (r.issues || []).filter(x => x.msg.startsWith(`Array ${id}:`)) : [];
  const w = ms.filter(x => x.level !== "i"), i = ms.filter(x => x.level === "i");
  return (w.length ? `<span class="lg-ic w" title="${esc(w.map(x => x.msg).join("\n"))}">⚠</span> ` : "") + (i.length ? `<span class="lg-ic i" title="${esc(i.map(x => x.msg).join("\n"))}">ℹ</span> ` : "");
}
const arrChipHtml = (r, g) => { const n = arrNow(r, g); return n === "off" ? tx("condtree.text3") : n == null ? '<span class="lg-val u">?</span>' : `<span class="lg-val t">×${n}</span>`; };
function arrSetObjs(g, k){ const m = k === 0 ? g.source : g.members[k - 1]; return m ? [...m.points.map(id => ["dpt", id]), ...m.links.map(id => ["dlink", id]), ...m.shapes.map(id => ["dshape", id])] : []; }
function treeArrays(node, h, it, ik, depth){
  const sp = it.spec, arrs = sp.arrays || []; if (!arrs.length) return;
  const r = drawRes[it.id], key = ik + ":arrs", cov = projScenarios().length ? logicCoverage(it) : null;
  node({ key, depth, cls: "lg-root", s: { type: "lg", item: it.id, k: "arrs" }, name: `Arrays <small>(${arrs.length})</small>` });
  if (!isOpen(key)) return;
  for (const g of arrs){
    const gk = ik + ":a:" + g.id, miss = cov && cov.loops[g.id] && cov.loopMiss.includes(g.id);
    const sub = g.loop ? tx("condtree.nMax", { n: g.loop.n, nMax: g.loop.nMax }) : tx("condtree.setsFixed", { n: g.n });
    node({ key: gk, depth: depth + 1, cls: "lg-dec", icon: '<span class="ic dec">⋯</span>', s: { type: "lg", item: it.id, k: "arr", id: g.id },
           name: `<b>${esc(g.id)}</b>${g.loop ? ' <small class="kw">Loop</small>' : ""}<small>${esc(sub)}</small>`,
           title: tx("condtree.clickSelectTheWhole") + g.id + "\"" + (miss ? tx("condtree.noScenarioAtYet", { v1: loopMissText(cov, g.id) }) : ""),
           metaHtml: (miss ? tx("condtree.text4", { v1: esc(loopMissText(cov, g.id)) }) : "")
                     + `<span data-tarr="${esc(g.id)}" data-it="${esc(it.id)}">${arrIconHtml(r, g.id)}${arrChipHtml(r, g)}</span>` });
    if (!isOpen(gk)) continue;
    const n = arrNow(r, g);
    for (let k = 0; k < g.n; k++){
      const objs = arrSetObjs(g, k), on = n !== "off" && (n == null || k < n);
      node({ depth: depth + 2, cls: "lg-br lg-set" + (on ? " on" : " off"), s: { type: "lg", item: it.id, k: "aset", id: g.id, n: k },
             name: tx("condtree.set", { v1: k + 1, v2: k === 0 ? tx("condtree.original") : "", v3: esc(objs.map(o => o[1]).join(", ")) }),
             title: tx("condtree.clickSelectThisSet") + (g.loop && !on ? tx("condtree.notMadeNowK") : ""),
             metaHtml: `<span class="tick" data-tset="${k}" data-arr="${esc(g.id)}" data-it="${esc(it.id)}">${on ? "✓" : "–"}</span>` });
    }
  }
}

// หน้าต่าง + Variable / แก้ variable — ถามเป็นประโยค: ชื่อ = [ค่าปกติ] · ถ้า [เงื่อนไข] → [ค่า] ☐ เตือน [ข้อความ] [CorridorError] · + ถ้า อีกข้อ (elif)
function varDialog(it, name){
  const sp = it.spec, opts = lgOpts(it), old = name ? ((sp.logic || {}).variables || []).find(v => v.name === name) : null;
  const o = old ? JSON.parse(JSON.stringify(old)) : { name: freeVarName(sp, opts), unit: "", expr: "", rules: [], note: "" };
  o.unit = o.unit || ""; o.rules = (o.rules || []).map(r => ({ ...r, on: !!r.warn }));
  const names = () => specNames(it).concat(o.name && !old ? [o.name] : []), xo = Spec.exprOpts(sp);
  const chk = (v, want) => { if (!String(v || "").trim()) return tx("condtree.empty"); const r = Expr.check(v, names(), { ...xo, want }); return r.ok ? "" : r.error; };
  openDialog(old ? tx("condtree.editVariable", { name: old.name }) : "+ Variable", b => {
    const err = div("expr-err", "", null);
    const inp = (val, ph, cls, on, check) => {
      const i = document.createElement("input"); i.type = "text"; i.value = val ?? ""; i.placeholder = ph || ""; i.className = "expr " + (cls || "");
      const run = () => { on(i.value.trim()); const m = check ? check(i.value.trim()) : ""; i.classList.toggle("bad", !!m); i.title = m || ""; };
      i.addEventListener("input", run); run(); return i;
    };
    // บรรทัดหัว: ชื่อ = ค่าปกติ · ชนิดค่า
    const head = div("var-line", "", b);
    head.append(inp(o.name, tx("host.name"), "var-name", v => { o.name = v; }, v => v === (old && old.name) ? "" : Logic.nameError(sp, v, opts) || ""),
                Object.assign(document.createElement("span"), { textContent: "=" }),
                inp(o.expr, tx("condtree.normalValueEG"), "var-expr", v => { o.expr = v; }, v => chk(v, "num")));
    const ul = div("var-line", tx("condtree.valueType"), b), us = document.createElement("select");
    us.innerHTML = Object.entries(Spec.UNITS).map(([k, t]) => `<option value="${k === "number" ? "" : k}">${esc(t)}</option>`).join(""); us.value = o.unit;
    us.onchange = () => { o.unit = us.value; }; ul.appendChild(us);
    const rulesBox = div("var-rules", "", b);
    const drawRules = () => {
      rulesBox.innerHTML = "";
      o.rules.forEach((r, i) => {
        const row = div("var-rule", `<span class="kw">${i ? tx("condtree.elseIf") : tx("condtree.if")}</span>`, rulesBox);
        row.append(inp(r.when, tx("condtree.conditionEGDepth"), "var-when", v => { r.when = v; }, v => chk(v, "bool")),
                   Object.assign(document.createElement("span"), { textContent: "→", className: "kw" }),
                   inp(r.value, tx("condtree.value"), "var-val", v => { r.value = v; }, v => chk(v, "num")),
                   btn("×", () => { o.rules.splice(i, 1); drawRules(); }, false, tx("condtree.deleteThisRule")));
        const w = div("var-warn", "", rulesBox), cb = document.createElement("label"); cb.className = "check";
        cb.innerHTML = tx("condtree.warnWhenThisValue", { v1: r.on ? " checked" : "" });
        const ws = document.createElement("select"); ws.innerHTML = Logic.VAR_ERRORS.map(e => `<option>${e}</option>`).join("");
        ws.value = r.error || Logic.guessError(r.when); ws.onchange = () => { r.error = ws.value; r.errTouched = true; };
        const wt = inp(r.warn || "", tx("condtree.textItsValue"), "var-wtext", v => { if (r.on) r.warn = v; }, null);
        // ข้อความ / CorridorError เริ่มต้น เดาตอนติ๊ก (ตอนนั้นมีเงื่อนไข / ค่าแล้ว) เช่น Depth < 2 → "Depth = {Depth} < 2 ใช้ 2 แทน" · ValueTooSmall
        const guessText = () => { const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*([<>]=?)\s*(.+)$/.exec(r.when || ""); return m ? tx("condtree.usedInstead", { v1: m[1], v2: m[1], v3: m[2], v4: m[3].trim(), v5: r.value || "…" }) : `${o.name} = {${o.name}}`; };
        const sync = first => {
          r.on = cb.querySelector("input").checked; wt.disabled = ws.disabled = !r.on;
          if (r.on){ if (!first && !wt.value.trim()) wt.value = guessText(); if (!first && !r.errTouched) ws.value = Logic.guessError(r.when); r.warn = wt.value.trim(); r.error = ws.value; }
          else { delete r.warn; delete r.error; }
        };
        cb.querySelector("input").onchange = () => sync(false); sync(true);
        w.append(cb, wt, ws);
      });
      div("btns", null, rulesBox).append(btn(o.rules.length ? tx("condtree.anotherIfElif") : tx("condtree.ifUse"), () => { o.rules.push({ when: "", value: "", on: false }); drawRules(); }));
    };
    drawRules();
    const nl = div("var-line", tx("condtree.note"), b); nl.append(inp(o.note, tx("condtree.eGMinimumDepth"), "var-note", v => { o.note = v; }, null));
    b.appendChild(err);
    div("hint", tx("condtree.theFirstTrueRule"), b);
    div("btns", null, b).append(btn(old ? tx("common.save") : tx("fd.create"), () => {
      const rules = o.rules.map(r => ({ when: r.when, value: r.value, ...(r.on && r.warn ? { warn: r.warn, error: r.error || Logic.guessError(r.when) } : {}) }));
      const body = { expr: o.expr, rules, unit: o.unit || "number", note: o.note };
      const go = s => {
        if (!old) return Logic.addVariable(s, { name: o.name, ...body }, opts);
        if (o.name !== old.name){ const r = Logic.renameVariable(s, old.name, o.name, opts); if (!r.ok) return r; }
        return Logic.editVariable(s, o.name, body, opts);
      };
      const test = go(JSON.parse(JSON.stringify(sp)));
      if (!test.ok){ err.textContent = test.error; return; }
      closeDialog();
      const r = specEdit(go, it, old ? tx("condtree.editVariable", { name: o.name }) : tx("condtree.addVariable", { name: o.name }));
      if (r && r.ok){ state.open[`i:${it.id}:vars`] = true; persist(); renderTree(); }
    }), btn(tx("common.cancel"), cancelDialog));
  });
}
function freeVarName(sp, opts){ for (let i = 1; ; i++){ const n = "Var" + i; if (!Logic.nameError(sp, n, opts)) return n; } }

// ค่าสดในต้นไม้ (เรียกจาก render ทุกครั้ง — ไม่สร้างแถวใหม่)
function updateTreeLive(){
  const box = $("tree");
  for (const e of box.querySelectorAll("[data-tvar]")){
    const r = drawRes[e.dataset.it]; if (!r || !r.logic || !r.logic.vars) continue;
    e.innerHTML = varChipHtml(r.logic.vars[e.dataset.tvar], e.dataset.unit);
  }
  for (const e of box.querySelectorAll("[data-tcond]")){
    const r = drawRes[e.dataset.it]; if (!r || !r.logic) continue;
    e.innerHTML = varChipHtml(r.logic.conds[e.dataset.tcond], "", true);
  }
  for (const e of box.querySelectorAll("[data-tdec]")){
    const r = drawRes[e.dataset.it]; if (!r || !r.logic) continue;
    e.innerHTML = condChipHtml(r.logic.decisions[e.dataset.tdec], e.dataset.sw ? "switch" : "");
  }
  for (const e of box.querySelectorAll("[data-tarr]")){
    const r = drawRes[e.dataset.it], it = itemById(e.dataset.it), g = it && it.spec && Spec.byId(it.spec.arrays || [], e.dataset.tarr); if (!r || !g) continue;
    e.innerHTML = arrIconHtml(r, g.id) + arrChipHtml(r, g);
  }
  for (const e of box.querySelectorAll("[data-tset]")){
    const r = drawRes[e.dataset.it], it = itemById(e.dataset.it), g = it && it.spec && Spec.byId(it.spec.arrays || [], e.dataset.arr); if (!r || !g) continue;
    const n = arrNow(r, g), on = n !== "off" && (n == null || +e.dataset.tset < n);
    e.textContent = on ? "✓" : "–"; const row = e.closest(".tn"); if (row){ row.classList.toggle("on", on); row.classList.toggle("off", !on); }
  }
  for (const e of box.querySelectorAll("[data-tbr]")){
    const r = drawRes[e.dataset.it]; if (!r || !r.logic) continue;
    const on = !!r.logic.branches[e.dataset.tbr];
    e.textContent = on ? "✓" : ""; const row = e.closest(".tn"); if (row) row.classList.toggle("on", on);
  }
}

// ---------------- หน้าต่าง + Condition / + Switch ----------------
// parent = กิ่งที่จะซ้อนลงไป (null = ระดับบนสุด) · กิ่ง "ไม่ใช่" = elif
function condDialog(it, parent, kind){
  const sp = it.spec, opts = lgOpts(it), sw = kind === "switch";
  const pb = parent && Spec.byId((sp.logic || {}).branches || [], parent), pd = pb && Spec.byId(sp.logic.decisions, pb.decision);
  const elif = pb && pd && pd.kind !== "switch" && (pb.case === false || pb.case === "false");
  const title = sw ? "+ Switch" : elif ? tx("condtree.elifConditionInBranch", { label: pb.label }) : "+ Condition";
  const p0 = sp.points.find(p => p.def.type !== "origin");
  const longP = sp.params.find(p => p.kind === "long" && !(sp.side && sp.side.param === p.name));
  const o = sw ? { test: longP ? longP.name : "", cases: "1, 2", label: "" }
               : { name: Logic.freeCondName(sp, opts), expr: p0 ? `ground(${p0.id}) > ${p0.id}.y` : "true", label: "" };
  openDialog(title + (pb ? tx("condtree.underBranch", { v1: branchPath(sp, parent) }) : ""), b => {
    const row = (label, small, key, check) => {
      const r = div("row", `<label>${esc(label)}${small ? `<small>${esc(small)}</small>` : ""}</label>`, b);
      const inp = document.createElement("input"); inp.type = "text"; inp.value = o[key]; inp.dataset.k = key; inp.className = "expr";
      const e = div("expr-err", "", b); r.appendChild(inp); r.after(e);
      const run = () => { o[key] = inp.value.trim(); const m = check ? check(o[key]) : ""; e.textContent = m || ""; inp.classList.toggle("bad", !!m); };
      inp.addEventListener("input", run); run();
      return inp;
    };
    const names = specNames(it), xo = Spec.exprOpts(sp);
    const exprErr = want => v => { const r = Expr.check(v || "", names, { ...xo, want }); return r.ok ? "" : r.error; };
    if (sw){
      row(tx("condtree.numberExpression"), tx("condtree.eGParameterProtectiontype"), "test", exprErr("num")).focus();
      row(tx("condtree.caseValues"), tx("condtree.separatedByEG"), "cases", v => v.split(",").map(x => x.trim()).filter(Boolean).every(x => isFinite(+x)) ? "" : tx("condtree.theyMustBeNumbers"));
      row(tx("condtree.label"), tx("condtree.emptyUseTheExpression"), "label");
    } else {
      row(tx("condtree.conditionName"), tx("condtree.usedAsAVariable"), "name", v => Logic.nameError(sp, v, opts) || "");
      row(tx("condtree.expressionTrueFalse"), tx("condtree.eGGroundP2"), "expr", exprErr("bool")).focus();
      row(tx("condtree.label"), tx("condtree.emptyUseTheName"), "label");
    }
    const err = div("expr-err", "", b);
    div("hint", sw ? tx("condtree.makesOneBranchPer")
                   : tx("condtree.makesAnIfDecision"), b);
    div("btns", null, b).append(btn(tx("fd.create"), () => {
      const go = sp2 => sw
        ? Logic.addDecision(sp2, { kind: "switch", test: o.test, parentBranch: parent || null, label: o.label || undefined,
                                    cases: o.cases.split(",").map(x => x.trim()).filter(Boolean).map(v => ({ value: v })) }, opts)
        : Logic.addCondition(sp2, { name: o.name, expr: o.expr, parentBranch: parent || null, label: o.label || undefined }, opts);
      const test = go(JSON.parse(JSON.stringify(sp)));
      if (!test.ok){ err.textContent = test.error; return; }
      closeDialog();
      const r = specEdit(go, it, sw ? tx("condtree.addSwitch", { test: o.test }) : tx("condtree.addCondition", { name: o.name }));
      if (r && r.ok){
        const id = r.decision; state.open[`i:${it.id}:cond`] = true; state.open[`i:${it.id}:d:${id}`] = true;
        if (parent) state.open[`i:${it.id}:b:${parent}`] = true;
        persist(); renderTree();
        flashBanner(sw ? tx("condtree.switchBranchesDropObjects", { test: o.test, n: r.branches.length }) : tx("condtree.branchesYesNoDrop", { name: o.name, yes: r.yes, no: r.no }));
      }
    }), btn(tx("common.cancel"), cancelDialog));
  });
}

// ถามว่า object ในกิ่งที่จะหาย (ลบ case) ไปไว้ไหน
function askHow(it, title, objs, toText, go){
  if (!objs.length) return go("parent");
  openDialog(title, b => {
    kv(b, [[tx("condtree.objectsInTheBranches"), objs.join(", ")]]);
    div("btns", null, b).append(btn(tx("condtree.moveTheObjectsTo", { toText }), () => { closeDialog(); go("parent"); }),
                                btn(tx("condtree.deleteTheObjectsIn"), () => { closeDialog(); go("remove"); }), btn(tx("common.cancel"), cancelDialog));
    div("hint", tx("condtree.ctrlZUndoesIt"), b);
  });
}
// ย้าย decision ไปกิ่งอื่น: รายการกิ่ง (ไม่รวมกิ่งของตัวเอง / ที่ซ้อนข้างใน) + ระดับบนสุด
function moveDecisionDialog(it, did){
  const sp = it.spec, lg = sp.logic || {}, d = Spec.byId(lg.decisions, did), inside = new Set(Spec.decisionTree(sp, did).branches);
  openDialog(tx("condtree.moveIntoABranch", { v1: d.label || d.id }), b => {
    const list = div("flist", null, b);
    const go = to => { closeDialog(); const r = specEdit(s => Logic.moveDecision(s, did, to), it, tx("condtree.move", { v1: d.label || d.id })); if (r && r.ok){ if (to) state.open[`i:${it.id}:b:${to}`] = true; persist(); renderTree(); if (r.warnings.length) flashBanner(tx("condtree.objectsMayNotFind", { n: r.warnings.length })); } };
    const add = (label, to, cur) => { const x = btn("", () => go(to)); x.innerHTML = `${label}${cur ? tx("condtree.here") : ""}`; x.disabled = cur; list.appendChild(x); };
    add(tx("condtree.topLevelNotNested"), null, !d.parent);
    for (const br of lg.branches || []) if (!inside.has(br.id)) add(`<i class="brdot" style="background:${branchColor(sp, br.id)}"></i>${esc(branchPath(sp, br.id))} <small>${esc(br.id)}</small>`, br.id, d.parent === br.id);
    div("hint", tx("condtree.nestedInANo"), b);
  });
}
// แก้นิพจน์ของ decision ในบรรทัด (ดับเบิลคลิก) — if ที่ test เป็นชื่อเงื่อนไข = แก้นิพจน์ของเงื่อนไขนั้น
function editDecisionInline(it, did, row){
  const sp = it.spec, lg = sp.logic || {}, d = Spec.byId(lg.decisions, did); if (!d) return;
  const c = d.kind !== "switch" && (lg.conditions || []).find(x => x.name === d.test);
  const nm = row.querySelector(".nm"); if (!nm) return;
  const inp = document.createElement("input"); inp.type = "text"; inp.className = "expr tn-edit"; inp.value = c ? c.expr : d.test;
  inp.title = c ? tx("condtree.expressionOfConditionTrue", { name: c.name }) : tx("condtree.expressionOfEnterOk", { v1: d.kind === "switch" ? tx("condtree.switchNumber") : tx("condtree.ifTrueFalse") });
  nm.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = ok => {
    if (done) return; done = true;
    if (ok && inp.value.trim() !== (c ? c.expr : d.test))
      specEdit(s => c ? Logic.editCondition(s, c.name, { expr: inp.value.trim() }, lgOpts(it)) : Logic.editDecision(s, did, { test: inp.value.trim() }, lgOpts(it)), it, tx("condtree.editExpression", { v1: c ? c.name : d.label || did }));
    renderTree();
  };
  inp.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter"){ e.preventDefault(); finish(true); } else if (e.key === "Escape"){ e.preventDefault(); finish(false); } });
  inp.addEventListener("blur", () => finish(true));
  inp.addEventListener("click", e => e.stopPropagation());
  inp.addEventListener("dblclick", e => e.stopPropagation());
}

// ---------------- คลิกขวาในต้นไม้ Conditions ----------------
function condCtxItems(itemId, x){
  const it = itemById(itemId), sp = it && it.spec; if (!sp) return [];
  const lg = sp.logic || {}, can = state.editing === itemId, note = can ? "" : tx("condtree.enterEditFirst"), opts = lgOpts(it);
  const E = (label, cmd, extra) => ({ label, cmd, disabled: !can, note, ...(extra || {}) });
  if (x.k === "root") return [{ h: `${itemLabel(it)} · Conditions` }, E("+ Condition", () => condDialog(it, null, "if")), E("+ Switch", () => condDialog(it, null, "switch"))];
  if (x.k === "vars") return [{ h: `${itemLabel(it)} · Variables` }, E("+ Variable", () => varDialog(it, null))];
  if (x.k === "var"){
    const list = lg.variables || [], i = list.findIndex(v => v.name === x.v); if (i < 0) return [];
    const v = list[i], rr = asmRes[it.id], Ls = rr && rr.ok && rr.drawnLines && rr.drawnLines[v.id];
    return [
      { h: `𝑥 ${v.name} (${v.id})` },
      E(tx("condtree.editDoubleClick"), () => varDialog(it, v.name)),
      E(tx("condtree.moveUp"), () => specEdit(s => Logic.moveVariable(s, v.name, i - 1), it, tx("condtree.move2", { name: v.name })), { disabled: !can || i <= 0 }),
      E(tx("condtree.moveDown"), () => specEdit(s => Logic.moveVariable(s, v.name, i + 1), it, tx("condtree.move2", { name: v.name })), { disabled: !can || i >= list.length - 1 }),
      { sep: true },
      { label: tx("codelink.go"), cmd: () => gotoCode(it, Ls, rr.linesFor), disabled: !(Ls && Ls.length), note: Ls && Ls.length ? "" : tx("condtree.lineNotKnownYet") },
      E(tx("sc.delete"), () => { const u = Logic.variableUses(sp, v.name); if (u.length) return alert(tx("condtree.cannotBeDeletedIt", { name: v.name, v2: u.join(", ") })); if (confirm(tx("condtree.deleteVariable", { name: v.name }))) specEdit(s => Logic.removeVariable(s, v.name), it, tx("condtree.delete", { name: v.name })); })
    ];
  }
  if (x.k === "cond"){
    const c = (lg.conditions || []).find(o => o.name === x.c); if (!c) return [];
    return [
      { h: `◇ ${c.name} (bool)` },
      E(tx("condtree.editExpression2"), () => { const v = (prompt(tx("condtree.expressionTrueFalseOf", { name: c.name }), c.expr) || "").trim(); if (v && v !== c.expr) specEdit(s => Logic.editCondition(s, c.name, { expr: v }, opts), it, tx("condtree.edit", { name: c.name })); }),
      E(tx("condtree.rename"), () => renameCondition(it, c)),
      E(tx("condtree.ifDecisionUsingThis"), () => specEdit(s => Logic.addDecision(s, { kind: "if", test: c.name }, opts), it, `if ${c.name}`)),
      E(tx("sc.delete"), () => deleteCondition(it, c))
    ];
  }
  if (x.k === "dec"){
    const d = Spec.byId(lg.decisions, x.d); if (!d) return [];
    const rr = asmRes[it.id], Ls = rr && rr.ok && rr.drawnLines && rr.drawnLines[d.id];
    const sw = d.kind === "switch";
    return [
      { h: `◇ ${d.label || d.test} (${d.id})` },
      E(tx("condtree.editExpressionDoubleClick"), () => { const row = $("tree").querySelector(`[data-dec-edit="${d.id}"]`); if (row) editDecisionInline(it, d.id, row); }),
      E(tx("condtree.changeLabel"), () => { const v = (prompt(tx("condtree.labelOf", { id: d.id }), d.label || "") || "").trim(); if (v) specEdit(s => Logic.editDecision(s, d.id, { label: v }, opts), it, tx("condtree.label2", { id: d.id })); }),
      ...(sw ? [E("+ case…", () => { const v = (prompt(tx("condtree.newCaseValueNumber"), "") || "").trim(); if (v){ const l = (prompt(tx("condtree.branchName"), `= ${v}`) || "").trim(); specEdit(s => Logic.addCase(s, d.id, { value: v, label: l || undefined }), it, tx("condtree.addCase", { v })); } })] : []),
      E(tx("condtree.moveIntoABranch2"), () => moveDecisionDialog(it, d.id)),
      E(sw ? tx("condtree.changeToIf") : tx("condtree.changeToSwitch"), () => {
        const v = (prompt(sw ? tx("condtree.expressionTrueFalseOf2") : tx("condtree.numberExpressionOfThe"), "") || "").trim();
        if (v) specEdit(s => Logic.editDecision(s, d.id, { kind: sw ? "if" : "switch", test: v }, opts), it, tx("condtree.becomes", { id: d.id, v2: sw ? "if" : "switch" }));
      }),
      { sep: true },
      { label: tx("codelink.go"), cmd: () => gotoCode(it, Ls, rr.linesFor), disabled: !(Ls && Ls.length), note: Ls && Ls.length ? "" : tx("condtree.lineNotKnownYet") },
      E(tx("condtree.delete2"), () => removeDecisionsDialog(it, [d], tx("condtree.deleteDecision", { v1: d.label || d.id })))
    ];
  }
  if (x.k === "br"){
    const b = Spec.byId(lg.branches, x.b); if (!b) return [];
    const d = Spec.byId(lg.decisions, b.decision), sw = d && d.kind === "switch", no = d && !sw && (b.case === false || b.case === "false");
    const cases = sw ? lg.branches.filter(o => o.decision === d.id && o.case !== "else") : [], i = cases.indexOf(b);
    const objs = Spec.branchObjects(sp, b.id).map(o => o.id);
    return [
      { h: `${b.label || b.id} (${b.id})` },
      E(tx("condtree.drawIntoThisBranch"), () => { draw.branch = b.id; showBanner(drawBanner()); renderEditBar(); flashBanner(tx("condtree.drawingIntoBranchObjects", { v1: branchPath(sp, b.id) })); }),
      E(no ? tx("condtree.elifConditionInThis") : tx("condtree.conditionInThisBranch"), () => condDialog(it, b.id, "if")),
      E(tx("condtree.switchInThisBranch"), () => condDialog(it, b.id, "switch")),
      E(tx("condtree.renameBranch"), () => { const v = (prompt(tx("condtree.branchName2", { id: b.id }), b.label || "") || "").trim(); if (v && v !== b.label) specEdit(s => Logic.renameBranch(s, b.id, v), it, tx("condtree.renameBranch2", { id: b.id })); }),
      ...(sw && b.case !== "else" ? [
        E(tx("condtree.editCaseValue"), () => { const v = (prompt(tx("condtree.caseValueOf", { label: b.label }), String(b.case)) || "").trim(); if (v) specEdit(s => Logic.editCase(s, b.id, { value: v }), it, tx("condtree.editCase", { id: b.id })); }),
        E(tx("condtree.moveUp"), () => specEdit(s => Logic.moveCase(s, b.id, i - 1), it, tx("condtree.move3", { id: b.id })), { disabled: !can || i <= 0 }),
        E(tx("condtree.moveDown"), () => specEdit(s => Logic.moveCase(s, b.id, i + 1), it, tx("condtree.move3", { id: b.id })), { disabled: !can || i >= cases.length - 1 }),
        E(tx("condtree.deleteCase"), () => askHow(it, tx("condtree.deleteCase2", { label: b.label }), objs, d.parent ? tx("condtree.branch", { v1: branchPath(sp, d.parent) }) : tx("condtree.alwaysMade"),
                                   how => { const r = specEdit(s => Logic.removeCase(s, b.id, { how }), it, tx("condtree.deleteCase3", { id: b.id })); if (r && r.ok && r.warnings) flashBanner(r.warnings.join(" · ")); }))
      ] : []),
      { sep: true },
      { label: objs.length ? tx("condtree.selectTheObjectsIn", { n: objs.length }) : tx("condtree.noObjectsYet"), cmd: () => setSelList(objs.map(id => ({ type: id[0] === "P" ? "dpt" : id[0] === "L" ? "dlink" : "dshape", item: it.id, id }))), disabled: !objs.length }
    ];
  }
  return [];
}

// ---------------- คลิก / ดับเบิลคลิก / ลาก ในต้นไม้ ----------------
// ปุ่มในแถว (+ Condition / + Switch) และแถวของต้นไม้ Conditions — คืน true = จัดการแล้ว (renderTree ไม่ต้อง setSel)
function condTreeClick(e){
  const a = e.target.closest("[data-act]");
  if (a){
    e.stopPropagation();
    const it = itemById(a.dataset.it); if (!it || state.editing !== it.id) return true;
    if (a.dataset.act === "add-if") condDialog(it, null, "if");
    if (a.dataset.act === "add-sw") condDialog(it, null, "switch");
    if (a.dataset.act === "add-var") varDialog(it, null);
    return true;
  }
  const n = e.target.closest(".tn"); if (!n || !n.dataset.sel) return false;
  const s = JSON.parse(n.dataset.sel);
  if (s.type !== "lg") return false;
  if (state.editing && s.item !== state.editing) return true;
  if (s.k === "arr" || s.k === "aset"){
    const it = itemById(s.item), g = it && it.spec && Spec.byId(it.spec.arrays || [], s.id);
    if (g && s.k === "arr") selectArray(it, g);
    else if (g) setSelList(arrSetObjs(g, s.n).map(([type, id]) => ({ type, item: s.item, id })));
    return true;
  }
  if (s.k === "br"){
    const it = itemById(s.item), objs = it && it.spec ? Spec.branchObjects(it.spec, s.id) : [];
    if (objs.length) setSelList(objs.map(o => ({ type: o.kind, item: s.item, id: o.id })));
    else flashBanner(tx("condtree.noObjectsInThis2"));
  }
  return true;
}
function condTreeDblClick(e){
  const vr = e.target.closest("[data-var-edit]");
  if (vr && !e.target.closest("[data-tog]")){ const s = JSON.parse(vr.dataset.sel), it = itemById(s.item); if (it && state.editing === it.id){ varDialog(it, vr.dataset.varEdit); return true; } }
  const row = e.target.closest("[data-dec-edit]"); if (!row || e.target.closest("[data-tog]")) return false;
  const s = JSON.parse(row.dataset.sel), it = itemById(s.item);
  if (!it || state.editing !== it.id) return false;
  editDecisionInline(it, row.dataset.decEdit, row);
  return true;
}
// ลาก object (แถว drawn ของตัวที่แก้อยู่) → วางบนกิ่ง / หัว Points-Links-Shapes (= เกิดเสมอ) · ลากตัวที่อยู่ในชุดที่เลือก = ย้ายทั้งชุด
(() => {
  const tree = $("tree");
  let drag = null;
  tree.addEventListener("dragstart", e => {
    const n = e.target.closest("[data-drag]"); if (!n) return;
    const s = JSON.parse(n.dataset.sel), sel = selList().filter(o => o.item === s.item && ["dpt", "dlink", "dshape"].includes(o.type));
    const ids = sel.some(o => o.id === s.id) ? sel.map(o => o.id) : [s.id];
    drag = { item: s.item, ids };
    e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", ids.join(","));
  });
  tree.addEventListener("dragend", () => { drag = null; tree.querySelectorAll(".drop-over").forEach(x => x.classList.remove("drop-over")); });
  const target = e => { const t = e.target.closest("[data-drop]"); return t && drag && t.dataset.it === drag.item ? t : null; };
  tree.addEventListener("dragover", e => {
    const t = target(e); tree.querySelectorAll(".drop-over").forEach(x => { if (x !== t) x.classList.remove("drop-over"); });
    if (!t) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; t.classList.add("drop-over");
  });
  tree.addEventListener("drop", e => {
    const t = target(e); if (!t) return;
    e.preventDefault(); t.classList.remove("drop-over");
    const it = itemById(drag.item), to = t.dataset.drop || null, ids = drag.ids; drag = null;
    const r = specEdit(s => Logic.setBranch(s, ids, to), it, `${ids.join(", ")} → ${to ? tx("condtree.branch2") + Spec.branchLabel(it.spec, to) : tx("condtree.alwaysMade")}`);
    if (r && r.ok){
      if (to) state.open[`i:${it.id}:b:${to}`] = true; persist(); renderTree();
      flashBanner(`${r.moved.join(", ")} → ${to ? tx("condtree.branch2") + branchPath(it.spec, to) : tx("condtree.alwaysMade")}` + (r.warnings.length ? tx("condtree.refersToPointsMade", { v1: r.warnings.map(w => w.id).join(", ") }) : ""));
    }
  });
})();

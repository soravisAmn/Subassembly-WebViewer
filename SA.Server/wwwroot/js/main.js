// ติดตามไฟล์ในโฟลเดอร์, คีย์ลัด, เริ่มต้นหน้าเว็บ
"use strict";

// ติดตามไฟล์: โฟลเดอร์ (ผ่าน server ทุก 1 วินาที) และไฟล์ที่เปิดจากเครื่อง (ผ่าน file handle)
let lastMtime = {};
function poll(){
  const p = fetch("/api/files").then(r => r.json()).then(info => {
    $("folder").textContent = info.folder;
    $("welcome-folder").textContent = info.folder;
    projFiles = info.assemblies || [];
    const prev = lastMtime;
    files = info.files;
    lastMtime = Object.fromEntries(files.map(f => [f.name, f.mtime]));
    // ไฟล์ของตัวไหนถูกแก้จากโปรแกรมอื่น -> คำนวณใหม่ (ไฟล์ที่เปิดในแถบแก้: checkExternal จัดการเอง)
    if (allItems().some(it => it.file && prev[it.file] && prev[it.file] !== lastMtime[it.file] && !(editorActive() && ed.name === it.file))) flashReload();
    if (editorActive()) checkExternal();
    if (allItems().length && !Object.keys(asmRes).length && !inFlight) run();
  }).catch(() => setStatus("off", NO_SERVER));

  if (opened && opened.handle && !(editorActive() && state.file === OPENED)){
    opened.handle.getFile().then(f => {
      if (f.lastModified === opened.lastModified) return;
      opened.lastModified = f.lastModified;
      return f.text().then(t => {
        opened.text = t;
        for (const it of allItems()) if (!it.file && it.sourceName === opened.name) it.source = t;
        flashReload();
      });
    }).catch(() => {});
  }
  return p;
}
function flashReload(){
  run();
  const c = $("srv"); c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 1200);
}

// keys → commands of the registry (js/commands.js); the order of the checks is kept from before round 9:
// in-command options (Arc T / E, Intersect T / N, Polygon C, Rotate C / R, Tab / digits / Enter) beat general shortcuts
document.addEventListener("keydown", e => {
  const mod = e.ctrlKey || e.metaKey;
  const kc = Commands.forKey(Commands.keyOf(e)), is = id => !!kc && kc.id === id;
  if (is("code.edit")){ e.preventDefault(); kc.run(); return; }
  // round 13: Ctrl+N = new window of the desktop shell (hidden elsewhere), also while typing in a field
  if (is("file.newWindow")){ e.preventDefault(); kc.run(); return; }
  // round 16b: Ctrl+Shift+S = Save project as… (also while typing in a field, like Ctrl+S)
  if (is("proj.saveAs")){ e.preventDefault(); kc.run(); return; }
  // Ctrl+S = save what is modified (js/savekey.js): the drawing's .cs in Edit mode / the selected unsaved (●) item /
  // the code panel, exactly as before round 16b, then the project file when it shows * (round 16b)
  if (mod && !e.shiftKey && !e.altKey && (e.key === "s" || e.key === "S")){
    e.preventDefault();
    saveKeyRun(e.target);
    return;
  }
  if (e.key === "Escape" && (!$("modal").hidden || !$("ctx").hidden || !$("dd-file").hidden || !$("osmenu").hidden)){ cancelDialog(); closeMenus(); return; }
  // F11 = Object snap tracking (แบบ AutoCAD) — กันเบราว์เซอร์เข้าเต็มจอ (ถ้าเบราว์เซอร์ยอม)
  if (is("bar.track") && !e.target.closest("#ed")){ e.preventDefault(); kc.run(); return; }
  if (["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName) || e.target.closest("#ed") || !$("modal").hidden) return;
  // round 16: Reference commands (Calibrate picking, Move / Scale / Rotate image) take Esc / Tab / digits first (js/underlaypal.js)
  if (typeof Underlay !== "undefined" && Underlay && Underlay.key(e)) return;
  // round 17b: Esc while dragging a grip = cancel the drag (js/gripsui.js)
  if (e.key === "Escape" && gripDrag){ gripCancel(); return; }
  // round 17b: Tab / a digit while dragging an Offset Edges end grip = type its Start ± / End ±
  if (gripDrag && gripDrag.g.kind === "oeEnd" && (e.key === "Tab" || (!e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9.\-]$/.test(e.key)))){
    e.preventDefault(); gripTyping(e.key === "Tab" ? "" : e.key); return;
  }
  const k = e.key.toLowerCase(), editing = !!state.editing;
  // Space ค้าง + ลากปุ่มซ้าย = pan (กันหน้าเลื่อน / กดปุ่มที่ focus อยู่)
  if (e.key === " "){ e.preventDefault(); if (!e.repeat) setSpace(true); return; }
  // Annotate (Dimension / Slope label): Esc = cancel · Tab / digit while placing = type the distance
  if (annKey(e)) return;
  // Ctrl+A = เลือกทั้งหมด (Edit mode: ส่วนที่วาดของตัวที่แก้ · นอก Edit: ทุก subassembly)
  if (is("sel.all")){ e.preventDefault(); kc.run(); return; }
  // Undo / Redo ทุกการกระทำ: Ctrl+Z · Ctrl+Y / Ctrl+Shift+Z (ในช่องพิมพ์ / แถบโค้ด = undo ของช่องนั้นเอง)
  if (is("undo") || is("redo")){ e.preventDefault(); kc.run(); return; }
  // คลิปบอร์ด (ในช่องพิมพ์ / แถบโค้ด = copy ข้อความปกติ เพราะ return ไปก่อนแล้ว)
  // round 16: drawing clipboard empty = leave Ctrl+V to the browser, so its paste event can bring an image (js/underlaypal.js)
  if (is("clip.paste") && !clip && !cmd.name && Edition.on("underlay")) return;
  if (is("clip.copy") || is("clip.cut") || is("clip.paste")){ e.preventDefault(); kc.run(); return; }
  // Move / Copy / Paste: Tab = snap ตัวถัดไป / พิมพ์ระยะ · พิมพ์ตัวเลข = พิมพ์ระยะ · Enter = จบการเลือก / จบ Copy
  if (cmdPlacing() && e.key === "Tab"){ e.preventDefault(); if (!cycleSnap()) openCmdTyping(); return; }
  if (cmd.stage === "dest" && !mod && !e.altKey && /^[0-9.\-]$/.test(e.key)){ e.preventDefault(); openCmdTyping(e.key); return; }
  if (cmd.name && e.key === "Enter"){ e.preventDefault(); cmdEnter(); return; }
  // Rotate ระหว่างระบุมุม: C = หมุนสำเนา · R = Reference (ตัวเลือกใน banner แบบ AutoCAD)
  if (cmd.name === "rotate" && cmd.stage === "dest" && !mod && !e.altKey && (k === "c" || k === "r")){ e.preventDefault(); rotOption(k); return; }
  // Esc ตอนมีจุดที่จับไว้ (Tracking) = ล้างจุดเหล่านั้นก่อน (กดอีกครั้ง = ยกเลิกแบบเดิม)
  if (e.key === "Escape" && trk.list.length){ trackClear(); flashBanner(tx("main.trackingAcquiredPointsCleared")); refreshSnap(); render(); return; }
  if (cmd.name && e.key === "Escape"){ endCmd(); return; }
  if (is("help.keys")){ e.preventDefault(); kc.run(); return; }
  // Tab: มี snap ให้เลือกหลายตัว = วนเลือก (แบบ AutoCAD) ไม่งั้น = พิมพ์ค่า · พิมพ์ตัวเลข = เปิดช่องพิมพ์ค่าเลย
  if (editing && draw.tool && e.key === "Tab"){ e.preventDefault(); if (!cycleSnap()) openTyping(); return; }
  if (editing && draw.tool && !mod && !e.altKey && /^[0-9.\-]$/.test(e.key)){ e.preventDefault(); openTyping(e.key); return; }
  if (editing && draw.tool && e.key === "Enter"){ e.preventDefault(); finishChain(); return; }
  if (is("bar.osnap") || is("bar.ortho") || is("bar.snap")){ e.preventDefault(); kc.run(); }
  else if (e.key === "Escape"){
    // round 17b: the order is Grips.escStep (js/grips.js, tested): … → draw tool ends = back to Select → clear the selection
    const step = Grips.escStep({ ix: !!draw.ix, oeSide: draw.tool === "oedges" && OE.stage === "side", chain: !!(draw.tool && draw.chain.length),
                                 tool: !!draw.tool, addMode, box: !!(drag && drag.type === "box"), picked: true });
    if (step === "intersect") intersectCancel();
    else if (step === "oedges") oeEscape();                                // round 17: side stage → back to choosing edges
    else if (step === "chain"){ draw.chain = []; showBanner(drawBanner()); render(); }
    else if (step === "tool"){ setTool(null); updateRibbon(); }
    else if (step === "addMode") setAddMode(false);
    else if (step === "box"){ drag = null; render(); }
    else { gripUl = null; setSelList([]); }                 // ยกเลิกการเลือก (round 17b: also a picked image underlay)
  }
  else if (mod || e.altKey) return;
  // Intersect ที่รอเลือก: T = ตัด / ยืด · N = ไม่ตัด (ตัวเลือกระหว่างคำสั่งชนะ shortcut ทั่วไป)
  else if (editing && draw.ix && (k === "t" || k === "n")) intersectCommit(k === "t");
  // Arc: T = 3 จุด · E = เริ่ม-ปลาย-รัศมี (สลับระหว่างวาดได้ แบบตัวเลือกใน banner ของ AutoCAD)
  else if (editing && draw.tool === "arc" && (k === "t" || k === "e")) setArcMode(k === "t" ? "3p" : "ser");
  // Offset Edges (round 17): M = corners Miter / None · K = link / point codes (options of the command beat Move)
  else if (editing && draw.tool === "oedges" && (k === "m" || k === "k")) oeKey(k);
  // C ระหว่างวาด Polygon อิสระ = ปิดรูป (แบบ Close ของ AutoCAD) · นอกนั้น C = Copy
  else if (k === "c" && editing && draw.tool === "polygon" && draw.chain.length){ if (draw.chain.length >= 3) closePolygon(); else flashBanner(tx("main.aPolygonNeedsAt")); }
  // single keys: P L S I O (draw, Edit only), M C R, X B (Edit only, not during Move / Copy / Rotate), A, F, Z, Delete
  else if (kc && Commands.keyAllowed(kc, { editing, cmdRunning: !!cmd.name })) (kc.keyRun || kc.run)();
});

document.addEventListener("keyup", e => { if (e.key === " " && spaceDown){ setSpace(false); if (!["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)) e.preventDefault(); } });
window.addEventListener("blur", () => setSpace(false));

// ---------------- start ----------------
if (state.file === OPENED) state.file = null;   // ไฟล์ที่เปิดจากเครื่องไม่ถูกจำข้ามการรีเฟรช (subassembly ใช้โค้ดที่เก็บไว้แทน)
allItems().forEach(normItem);   // spec รุ่นก่อน (construction) -> auxiliary
renderBar(); renderScenarios(); renderEditorBar();
// round 8: requests wait until this tab has its project (Proj.opening); renderAll may already ask the server
Proj.start().then(() => {
  History.reset();          // Undo เริ่มจากสภาพตอนเปิดหน้า / โปรเจกต์ที่เปิดตอนเริ่ม (ไม่ข้ามการรีเฟรช)
  if (!allItems().length) setStatus("ok", tx("ws.empty"));
});
renderAll();
new ResizeObserver(() => render()).observe(main);
poll(); setInterval(poll, 1000);
if (state.editorOpen) openEditor();

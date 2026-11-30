// Command registry (round 9): one place for each command's name, icon, shortcut, Thai tip, enable rule and handler.
// The ribbon, the ไฟล์ menu, Quick Access and the keyboard read from here (js/ribbon.js, main.js).
//   enabled(c) / active(c) take a plain context object c (built by ctxNow in ribbon.js) so node tests can check the rules
//   (SA.Tests/js/commands.test.js). run() calls the existing handlers; it only runs in the browser.
//   edit: true = contextual command (Draw / Modify / Logic / Finish): disabled outside Edit, keyboard ignores it outside Edit.
//   keys = normalised keyboard keys ("p", "ctrl+z", "delete", "f3"); shortcut = how the key is shown to the user.
//   keyIdle: true = the key is ignored while a Move / Copy / Rotate command runs (as before round 9).
//   keyRun = what the key does when it differs from the button (draw tools: key starts the tool, button toggles it).
"use strict";
const Commands = (() => {
  // round 11: new commands have English tips through t() (js/i18n.js; loaded before this file, required in node tests); en: true marks them
  const tr = typeof t === "function" ? t : require("./i18n.js").t;
  // round 12: needs = "build" | "ai" | "mcp" → the command is hidden everywhere when the edition has the feature off (js/edition.js)
  //   round 13: needs = "host" → only inside the desktop shell (window.saHost)
  const Ed = typeof Edition !== "undefined" ? Edition : require("./edition.js");
  const NEED_EDIT = tr("cmd.why.needEdit");
  // Draw tab icons: the Drawer SVGs (viewBox 0 0 28 22, classes styled in css/app.css) — drawn for these tools, Tabler has nothing as clear
  const TOOL_SVG = {
    // round 17b: Select = an arrow cursor
    select: "<path d=\"M9 2V18L13 14.2L15.8 20.5L18.6 19.3L15.8 13.2H21Z\" class=\"tint\"/>",
    point: "<circle cx=\"14\" cy=\"11\" r=\"3\" class=\"fill\"/><path d=\"M14 3v4M14 15v4M6 11h4M18 11h4\"/>",
    link: "<path d=\"M5 17L23 5\"/><circle cx=\"5\" cy=\"17\" r=\"2.2\" class=\"hollow\"/><circle cx=\"23\" cy=\"5\" r=\"2.2\" class=\"hollow\"/>",
    shape: "<path d=\"M4 6H24L20 17H8Z\" class=\"tint\"/>",
    polygon: "<path d=\"M5 17L4 7L13 3L24 8L20 18Z\" class=\"tint\"/><circle cx=\"5\" cy=\"17\" r=\"1.6\" class=\"hollow\"/><circle cx=\"4\" cy=\"7\" r=\"1.6\" class=\"hollow\"/><circle cx=\"13\" cy=\"3\" r=\"1.6\" class=\"hollow\"/><circle cx=\"24\" cy=\"8\" r=\"1.6\" class=\"hollow\"/><circle cx=\"20\" cy=\"18\" r=\"1.6\" class=\"hollow\"/>",
    ngon: "<path d=\"M14 2L23 8.5L19.6 19H8.4L5 8.5Z\" class=\"tint\"/><path d=\"M12.5 11H15.5M14 9.5V12.5\"/>",
    arc: "<path d=\"M4 18C6 8 22 8 24 18\"/><circle cx=\"4\" cy=\"18\" r=\"1.8\" class=\"hollow\"/><circle cx=\"14\" cy=\"10.5\" r=\"1.6\" class=\"hollow\"/><circle cx=\"24\" cy=\"18\" r=\"1.8\" class=\"hollow\"/>",
    fillet: "<path d=\"M4 4V12\" /><path d=\"M12 19H24\"/><path d=\"M4 12C4 16 8 19 12 19\" class=\"warm\"/><path d=\"M4 12V19H12\" stroke-dasharray=\"2 2\"/>",
    intersect: "<path d=\"M4 18L16 6\"/><path d=\"M4 6L14 12\" /><path d=\"M14 12L24 18\" stroke-dasharray=\"2 2\"/><circle cx=\"12.3\" cy=\"10.8\" r=\"2.4\" class=\"good\"/>",
    offset: "<path d=\"M4 17L22 5\"/><path d=\"M7 21L25 9\" class=\"warm\"/><path d=\"M13 11L15.5 14.5\" stroke-dasharray=\"1.5 1.5\"/>",
    // round 17: Offset Edges = an outline with dashed lines inside along two of its edges
    oedges: "<path d=\"M6 2H22V20H6Z\"/><path d=\"M9 4.5V17.5M19 4.5V17.5\" class=\"warm\" stroke-dasharray=\"2.2 1.6\"/>",
    array: "<path d=\"M3 4H8V8\"/><path d=\"M8 8H13V12\" class=\"warm\"/><path d=\"M13 12H18V16\" class=\"warm\"/><path d=\"M18 16H23V20\" class=\"warm\"/>",
    daylight: "<path d=\"M2 18H26\" class=\"ground\"/><path d=\"M5 4L17 18\" stroke-dasharray=\"3 2\"/><circle cx=\"5\" cy=\"4\" r=\"2\" class=\"hollow\"/><circle cx=\"17\" cy=\"18\" r=\"2.4\" class=\"good\"/>",
    follow: "<path d=\"M2 12L8 15L14 10L20 16L26 13\" class=\"ground\"/><path d=\"M8 15L14 10L20 16\" class=\"goodline\"/>",
    extend: "<path d=\"M2 18L10 15L18 17L26 14\" class=\"ground\"/><path d=\"M6 3L13 10\"/><path d=\"M13 10L18 16\" stroke-dasharray=\"2 2\" class=\"goodline\"/><circle cx=\"13\" cy=\"10\" r=\"1.8\" class=\"hollow\"/><circle cx=\"18\" cy=\"16.5\" r=\"2\" class=\"good\"/>",
    clip: "<path d=\"M2 8L9 17L16 9L26 14\" class=\"ground\"/><path d=\"M2 12H26\" stroke-dasharray=\"2 2\"/><path d=\"M4 10.5L5.3 12H12.5L16 9L20 11L22.6 12\" class=\"goodline\"/>",
    cutfill: "<path d=\"M14 2L24 11L14 20L4 11Z\"/><text x=\"14\" y=\"14\" text-anchor=\"middle\">?</text>",
    // Annotate tab (round 10 M2)
    dimH: "<path d=\"M5 4V18M23 4V18M5 13H23\"/><path d=\"M5 13L9 11V15ZM23 13L19 11V15Z\" class=\"fill\"/>",
    dimV: "<path d=\"M6 3H20M6 19H20M14 3V19\"/><path d=\"M14 3L12 7H16ZM14 19L12 15H16Z\" class=\"fill\"/>",
    dimA: "<path d=\"M3 14L7 19M19 3L23 8M7 19L23 8\"/><path d=\"M7 19L9.3 15.6L11 18.1ZM23 8L20.7 11.4L19 8.9Z\" class=\"fill\"/>",
    slope: "<path d=\"M3 18L25 6\"/><path d=\"M15 18.5H25V12\" stroke-dasharray=\"2 2\"/><circle cx=\"10\" cy=\"9\" r=\"2\" class=\"fill\"/>",
    // round 10 M3: note (text lines), note with leader (arrow to a point), point names (P1 beside a point)
    note: "<path d=\"M6 6H22M6 11H22M6 16H16\"/>",
    noteL: "<path d=\"M12 6H25M12 11H22\"/><path d=\"M11 9L4 18\"/><path d=\"M4 18L5 13.8L7.6 15.8Z\" class=\"fill\"/>",
    // round 18b: Angle (two arms + arc), Radius (arc + radius line), Level (triangle on a line + text bar)
    angle: "<path d=\"M4 18H24M4 18L18 5\"/><path d=\"M13 18A9 9 0 0 0 10.6 11.8\" class=\"warm\"/>",
    radius: "<path d=\"M4 19A15 15 0 0 1 19 4\"/><path d=\"M19 19L8.4 8.4\" class=\"warm\"/><path d=\"M8.4 8.4L12.5 9.6L9.6 12.5Z\" class=\"fill\"/><path d=\"M17 19H21M19 17V21\"/>",
    level: "<path d=\"M3 17H25\"/><path d=\"M9 17L5 11H13Z\" class=\"fill\"/><path d=\"M14 8H24\" class=\"warm\"/>",
    ptnames: "<path d=\"M3 13H8V18H3Z\" class=\"fill\"/><text x=\"10\" y=\"11\">P1</text>",
    // Reference tab (round 16): image underlays
    refAttach: "<path d=\"M4 4H20V18H4Z\" class=\"tint\"/><path d=\"M4 15L9 10L13 14L16 11L20 15\"/><circle cx=\"15\" cy=\"7.5\" r=\"1.5\" class=\"fill\"/><path d=\"M23 8V16M19 12H27\" class=\"warm\"/>",
    refCal: "<path d=\"M3 3H25V19H3Z\" class=\"tint\"/><path d=\"M6 15H10M8 13V17M18 5H22M20 3V7\" class=\"warm\"/><path d=\"M8 15L20 5\" stroke-dasharray=\"2 2\"/>",
    refScale: "<path d=\"M3 9H13V19H3Z\"/><path d=\"M3 3H25V19\" stroke-dasharray=\"2 2\"/><path d=\"M13 9L22 4M22 4H18M22 4V8\" class=\"warm\"/>",
    refRot90cw: "<path d=\"M6 6H14V18H6Z\" class=\"tint\"/><path d=\"M17 6A8 8 0 0 1 24 13M24 13L21 12M24 13L25 10\" class=\"warm\"/><text x=\"16\" y=\"21\">90</text>",
    refRot90ccw: "<path d=\"M14 6H22V18H14Z\" class=\"tint\"/><path d=\"M11 6A8 8 0 0 0 4 13M4 13L7 12M4 13L3 10\" class=\"warm\"/><text x=\"2\" y=\"21\">90</text>",
    refRot180: "<path d=\"M9 5H19V17H9Z\" class=\"tint\"/><path d=\"M5 9A9 9 0 0 1 23 9M23 9L20 8M23 9L24 6\" class=\"warm\"/><text x=\"8\" y=\"15\">180</text>",
    refShow: "<path d=\"M2 11C6 4 22 4 26 11C22 18 6 18 2 11Z\"/><circle cx=\"14\" cy=\"11\" r=\"3\" class=\"fill\"/>",
    refLock: "<path d=\"M8 10H20V20H8Z\" class=\"tint\"/><path d=\"M10 10V7A4 4 0 0 1 18 7V10\"/>",
    refWhite: "<path d=\"M4 4H24V18H4Z\" stroke-dasharray=\"2 2\"/><path d=\"M7 15L12 8L16 13L21 6\" class=\"warm\"/>",
    refLocate: "<path d=\"M3 4H15V17H3Z\" stroke-dasharray=\"2 2\"/><circle cx=\"18\" cy=\"11\" r=\"4.5\"/><path d=\"M21.5 14.5L25 18\"/>"
  };
  const IN_EDIT = tr("cmd.why.leaveEdit");

  const LIST = [
    // ---------- project / file ----------
    { id: "proj.new", icon: "folder-plus",
      run: () => newProject() },
    { id: "proj.open", icon: "folder-open",
      run: () => openProject() },
    // round 16b: Ctrl+S is handled in main.js (js/savekey.js: the .cs / code panel first, then the project), so no keys here
    { id: "proj.save", icon: "device-floppy", shortcut: "Ctrl+S",
      enabled: c => c.readOnly ? tr("cmd.why.readOnly") : true,
      run: () => saveProject() },
    { id: "proj.saveAs", icon: "file-arrow-right", shortcut: "Ctrl+Shift+S", keys: ["ctrl+shift+s"],
      run: () => saveProjectAs() },
    { id: "proj.pack", icon: "file-zip",
      run: () => openPack() },
    { id: "cs.import", icon: "file-import",
      run: () => openImport() },
    { id: "cs.new", icon: "file-code",
      run: () => newCs() },
    // round 13: desktop shell only (needs "host" = window.saHost, js/host.js)
    { id: "file.newWindow", icon: "square-plus", needs: "host", shortcut: "Ctrl+N", keys: ["ctrl+n"],
      run: () => SaHost.newWindow() },
    { id: "setup.check", icon: "adjustments-horizontal", needs: "build", run: () => SetupUI.open(false) },
    { id: "help.diagnostics", icon: "clipboard", needs: "host", run: () => SetupUI.copyDiagnostics() },
    { id: "settings", icon: "settings",
      run: () => openSettings() },
    { id: "undo", icon: "arrow-back-up", shortcut: "Ctrl+Z", keys: ["ctrl+z"],
      enabled: c => c.undo ? true : tr("cmd.why.nothingToUndo"),
      run: () => { if (!drag){ if (cmd.name) endCmd(); undoRedo(false); } } },
    { id: "redo", icon: "arrow-forward-up", shortcut: "Ctrl+Y / Ctrl+Shift+Z", keys: ["ctrl+y", "ctrl+shift+z", "ctrl+shift+y"],
      enabled: c => c.redo ? true : tr("cmd.why.nothingToRedo"),
      run: () => { if (!drag){ if (cmd.name) endCmd(); undoRedo(true); } } },

    // ---------- Home ----------
    { id: "asm.new", icon: "stack-2",
      enabled: c => c.editing ? IN_EDIT : true,
      run: () => addAsm() },
    { id: "asm.add", icon: "square-plus",
      enabled: c => c.editing ? IN_EDIT : c.asm ? true : tr("cmd.why.pickAssembly"),
      run: () => addDrawn(ribbonAsm()) },
    { id: "edit.enter", icon: "pencil",
      enabled: c => c.editing ? tr("cmd.why.inEdit") : c.item ? true : tr("cmd.why.pickItem"),
      run: () => enterEdit(selItemId()) },
    { id: "item.mirror", icon: "flip-vertical",
      enabled: c => c.editing ? IN_EDIT : c.item ? true : tr("cmd.why.pickItem"),
      run: () => mirrorItem(selItemId()) },
    { id: "surf.add", icon: "map-pin-plus", shortcut: "A", keys: ["a"],
      active: c => c.addMode,
      run: () => setAddMode(!addMode) },
    { id: "surf.reset", icon: "restore",
      run: () => resetSurface() },
    { id: "clip.cut", icon: "cut", shortcut: "Ctrl+X", keys: ["ctrl+x"],
      enabled: c => c.picked ? true : tr("cmd.why.nothingSelected"),
      run: () => { if (cmd.name) endCmd(); copyClip(true); } },
    { id: "clip.copy", icon: "copy", shortcut: "Ctrl+C", keys: ["ctrl+c"],
      enabled: c => c.picked ? true : tr("cmd.why.nothingSelected"),
      run: () => { if (cmd.name) endCmd(); copyClip(false); } },
    { id: "clip.paste", icon: "clipboard", shortcut: "Ctrl+V", keys: ["ctrl+v"],
      enabled: c => c.clip ? true : tr("cmd.why.clipEmpty"),
      run: () => { if (cmd.name) endCmd(); startCmd("paste"); } },
    // round 17b: Select = the state with no tool / command running (AutoCAD-like); V or the button ends what runs, keeps the selection
    //   active rule = Grips.isSelectState (js/grips.js), written here too because node tests load this file alone
    { id: "sel.tool", svg: TOOL_SVG.select, shortcut: "V", keys: ["v"], keyIdle: true,
      active: c => !c.tool && !c.cmdRunning && !c.annTool && !c.ulTool && !c.ulCal && !c.addMode,
      run: () => selectTool() },
    { id: "sel.delete", icon: "trash", shortcut: "Delete", keys: ["delete", "backspace"],
      enabled: c => c.deletable ? true : tr("cmd.why.nothingSelected"),
      run: () => deleteSelection() },
    { id: "sel.all", icon: "select-all", shortcut: "Ctrl+A", keys: ["ctrl+a"],
      run: () => selectAll() },

    // ---------- View ----------
    { id: "view.fit", icon: "maximize", shortcut: "F", keys: ["f"],
      run: () => fit() },
    { id: "view.zoomSel", icon: "zoom-in-area", shortcut: "Z", keys: ["z"],
      run: () => zoomSel() },
    { id: "view.design", icon: "vector",
      active: c => !c.bar.c3d,
      run: () => { if (state.bar.c3d) barClick("c3d"); } },
    { id: "view.c3d", icon: "road",
      active: c => !!c.bar.c3d,
      run: () => { if (!state.bar.c3d) barClick("c3d"); } },
    { id: "view.aux", icon: "line-dashed",
      active: c => !!c.bar.aux,
      run: () => barClick("aux") },
    { id: "view.codes", icon: "tag",
      active: c => !!c.showCodes,
      run: () => barClick("codes") },
    { id: "view.style", icon: "palette",
      active: c => c.bar.style !== false,
      run: () => barClick("style") },
    { id: "view.annot", svg: TOOL_SVG.dimH,
      active: c => c.bar.annot !== false,
      run: () => barClick("annot") },
    { id: "view.ptnames", svg: TOOL_SVG.ptnames,
      active: c => !!c.bar.ptnames,
      run: () => barClick("ptnames") },
    { id: "view.grid", icon: "grid-dots",
      active: c => !!c.bar.grid,
      run: () => barClick("grid") },
    ...[1, 2, 5].map(n => ({ id: "view.ve" + n,
      active: c => c.ve === n,
      run: () => setVe(n) })),

    // ---------- Annotate (round 10 M2 / M3, reworked in round 18): always visible, works outside Edit; no single-letter keys ----------
    //   round 18: Dimension (free: aligned, Shift = h / v), Text, Leader, Slope label. The round 10 ids stay as aliases (scripts / AI /
    //   Quick Access): annot.note = Text, annot.noteL = Leader, annot.dimH / dimV / dimA = Dimension locked to that kind.
    ...[["dim", "dim", "dimA"],
        ["text", "text", "note"],
        ["leader", "leader", "noteL"],
        ["slope", "slope", "slope"],
        ["angle", "angle", "angle"],
        ["radius", "radius", "radius"],
        ["level", "level", "level"],
        ["text", "note", "note"],
        ["leader", "noteL", "noteL"],
        ["h", "dimH", "dimH"],
        ["v", "dimV", "dimV"],
        ["aligned", "dimA", "dimA"]]
      .map(([t, k, ico]) => ({ id: "annot." + k, svg: TOOL_SVG[ico],
        active: c => c.annTool === t,
        run: () => { if (ann.tool === t) annEnd(); else annStart(t); } })),
    { id: "annot.deleteAll", icon: "trash",
      run: () => annDeleteAll() },
    { id: "style.fromColours", icon: "palette",
      run: () => { Dock.show("style"); styleFromColours(); } },
    { id: "style.open", icon: "folder-open",
      run: () => openStyleFile() },

    // ---------- Output ----------
    { id: "build", icon: "hammer", needs: "build",
      run: () => openBuild() },
    { id: "code.edit", icon: "code", shortcut: "Ctrl+E", keys: ["ctrl+e"],
      active: c => c.edOpen,
      run: () => toggleEditor() },
    { id: "code.generated", icon: "file-code-2",
      enabled: c => c.item && c.itemGenerated ? true : tr("cmd.why.pickGenerated"),
      run: () => { setSel({ type: "item", item: selItemId() }); if (!ed.open) openEditor(); } },
    { id: "sc.export", icon: "table-export",
      run: () => exportScenarios() },
    { id: "sc.import", icon: "table-import",
      run: () => $("f-import").click() },

    // ---------- AI ----------
    // proposals come from Claude through MCP (in-app chat included) → needs mcp; the chat runs Claude Code → needs ai
    { id: "ai.open", icon: "sparkles", needs: "mcp",
      run: () => { aiFocus(); renderDock(); renderAi(); } },
    { id: "ai.chat", icon: "message-chatbot", needs: "ai",
      run: () => Chat.focus() },
    // ---------- Browser (round 15, js/browser.js; feature "browser" — on in both editions) ----------
    { id: "browser.open", icon: "books", needs: "browser",
      active: c => (c.pals || []).includes("browser"),
      run: () => Dock.toggle("browser") },
    { id: "browser.addRoot", icon: "folder-plus", needs: "browser",
      run: () => Browser.addRoot() },
    { id: "browser.removeRoot", icon: "folder-minus", needs: "browser",
      enabled: c => c.brRoot ? true : tr("cmd.why.pickBrowserRoot"),
      run: () => Browser.removeSelectedRoot() },
    { id: "browser.refresh", icon: "refresh", needs: "browser",
      run: () => Browser.refresh() },
    { id: "browser.saveTo", icon: "upload", needs: "browser",
      enabled: c => c.editing ? IN_EDIT : c.itemFile ? true : tr("cmd.why.pickItemFile"),
      run: () => { const it = selItem(); if (it) Browser.saveTo(it.id); } },
    { id: "browser.update", icon: "download", needs: "browser",
      enabled: c => c.editing ? IN_EDIT : c.originCount ? true : tr("cmd.why.noOrigin"),
      run: () => { const it = selItem(); Browser.update(it && it.origin ? [it.id] : null); } },
    // ---------- Reference (round 16, js/underlaypal.js; feature "underlay" — on in both editions) ----------
    //   c.ulSel = the image selected in the Underlays list (null = none) · c.ulLocked / c.ulVisible / c.ulWhite of that image
    ...(() => {
      const NEED = c => c.ulSel ? true : tr("cmd.why.pickImage");
      const GEO = c => !c.ulSel ? tr("cmd.why.pickImage") : c.ulLocked ? tr("cmd.why.imageLocked") : true;
      const RO = c => c.readOnly ? tr("cmd.why.readOnly") : true;
      return [
        { id: "ref.attach", svg: TOOL_SVG.refAttach, enabled: RO, run: () => Underlay.attach() },
        { id: "ref.paste", icon: "clipboard", enabled: RO, run: () => Underlay.pasteButton() },
        { id: "ref.calibrate", svg: TOOL_SVG.refCal, enabled: GEO, active: c => !!c.ulCal, run: () => Underlay.calibrate() },
        { id: "ref.move", icon: "arrows-move", enabled: GEO, active: c => c.ulTool === "move", run: () => Underlay.startTool("move") },
        { id: "ref.scale", svg: TOOL_SVG.refScale, enabled: GEO, active: c => c.ulTool === "scale", run: () => Underlay.startTool("scale") },
        { id: "ref.rotate", icon: "rotate-clockwise", enabled: GEO, active: c => c.ulTool === "rotate", run: () => Underlay.startTool("rotate") },
        { id: "ref.rot90cw", svg: TOOL_SVG.refRot90cw, enabled: GEO, run: () => Underlay.rotateQuarter(-90) },
        { id: "ref.rot90ccw", svg: TOOL_SVG.refRot90ccw, enabled: GEO, run: () => Underlay.rotateQuarter(90) },
        { id: "ref.rot180", svg: TOOL_SVG.refRot180, enabled: GEO, run: () => Underlay.rotateQuarter(180) },
        { id: "ref.show", svg: TOOL_SVG.refShow, enabled: NEED, active: c => !!c.ulSel && c.ulVisible, run: () => Underlay.setVisible() },
        { id: "ref.lock", svg: TOOL_SVG.refLock, enabled: NEED, active: c => !!c.ulLocked, run: () => Underlay.setLocked() },
        { id: "ref.white", svg: TOOL_SVG.refWhite, enabled: NEED, active: c => !!c.ulWhite, run: () => Underlay.setWhite() },
        { id: "ref.zoom", icon: "zoom-in-area", enabled: NEED, run: () => Underlay.zoomTo() },
        { id: "ref.locate", svg: TOOL_SVG.refLocate, enabled: c => c.readOnly ? tr("cmd.why.readOnly") : NEED(c), run: () => Underlay.locate() },
        { id: "ref.remove", icon: "trash", enabled: NEED, run: () => Underlay.remove() }
      ].map(x => ({ ...x, needs: "underlay" }));
    })(),
    // View › Palettes: one toggle per palette (js/dock.js) + Reset layout
    ...[["tree"], ["scenarios"], ["props"], ["style"], ["code"], ["msg"], ["log"],
        ["pts"], ["logic"], ["ai", "mcp"], ["chat", "ai"], ["browser", "browser"], ["underlay", "underlay"]].map(([p, needs]) => ({ id: "pal." + p,
      ...(needs ? { needs } : {}),
      active: c => (c.pals || []).includes(p),
      run: () => Dock.toggle(p) })),
    { id: "pal.reset", icon: "restore",
      run: () => Dock.reset() },
    { id: "ai.connect", icon: "plug-connected", needs: "mcp",
      run: () => showConnectClaude() },

    // ---------- status bar (keys only; the buttons stay in the status bar) ----------
    { id: "bar.osnap", shortcut: "F3", keys: ["f3"], run: () => toggleBar("osOn") },
    { id: "bar.ortho", shortcut: "F8", keys: ["f8"], run: () => toggleBar("ortho") },
    { id: "bar.snap", shortcut: "F9", keys: ["f9"], run: () => toggleBar("snap") },
    { id: "bar.track", shortcut: "F11", keys: ["f11"], run: () => toggleBar("track") },
    { id: "help.keys", shortcut: "? / F1", keys: ["?", "f1"], run: () => showShortcuts() },

    // ---------- contextual: Draw (ribbon in M2; keys work now) ----------
    ...[["point", "P"], ["link", "L"], ["shape", "S"],
        ["polygon", null],
        ["ngon", null],
        ["arc", null],
        ["daylight", null],
        ["follow", null],
        ["extend", null],
        ["clip", null],
        ["cutfill", null],
        ["intersect", "I"],
        ["offset", "O"],
        ["fillet", null],
        ["array", null]]
      .map(([t, key]) => ({ id: "draw." + t, edit: true, tool: t, svg: TOOL_SVG[t],
        // button = toggle the tool (as the Drawer) · key = start the tool (pressing P again restarts it, as before)
        ...(key ? { shortcut: key, keys: [key.toLowerCase()], keyRun: () => setTool(t) } : {}),
        active: c => c.tool === t,
        run: () => pickTool(t) })),
    // round 17: Offset Edges (no default key) — select edges, Enter, click the side; the lines follow the edges and the distance
    { id: "offset.edges", edit: true, tool: "oedges", svg: TOOL_SVG.oedges, active: c => c.tool === "oedges", run: () => pickTool("oedges") },
    { id: "draw.aux", icon: "line-dashed", edit: true, shortcut: "X", keys: ["x"], keyIdle: true,
      run: () => { if (draw.tool) toggleDrawAux(); else toggleAuxSel(); } },

    // ---------- contextual: Modify (Move / Copy also work outside Edit on subassemblies) ----------
    { id: "mod.move", icon: "arrows-move", shortcut: "M", keys: ["m"],
      run: () => startCmd("move") },
    { id: "mod.copy", icon: "copy", shortcut: "C", keys: ["c"],
      run: () => startCmd("copy") },
    { id: "mod.rotate", icon: "rotate-clockwise", shortcut: "R", keys: ["r"],
      enabled: c => c.editing ? true : NEED_EDIT,
      run: () => startCmd("rotate") },

    // ---------- contextual: Logic ----------
    { id: "logic.params", icon: "adjustments-horizontal", edit: true,
      run: () => { const e = editItem(); state.open["i:" + e.id] = true; setSel({ type: "params", item: e.id }); } },
    { id: "logic.vars", icon: "variable", edit: true,
      run: () => showVariables() },
    { id: "logic.conds", icon: "git-branch", edit: true,
      run: () => { Dock.show("logic"); } },
    { id: "logic.branch", icon: "git-fork", edit: true, shortcut: "B", keys: ["b"], keyIdle: true,
      run: () => chooseDrawBranch() },

    // ---------- contextual: Finish ----------
    { id: "finish.save", icon: "device-floppy", edit: true, shortcut: "Ctrl+S",
      enabled: c => !c.editing ? NEED_EDIT : c.canSaveDrawing ? true : c.saveReason || tr("cmd.why.nothingToSave"),
      run: () => saveDrawing(editItem()) },
    { id: "finish.exit", icon: "door-exit", edit: true,
      run: () => exitEdit() }
  ];
  // round 14: the text of every command comes from the string table by id (js/i18n.js, docs/i18n.md):
  //   cmd.<id> = label, cmd.<id>.tip = tooltip; the language is fixed per page load (Settings › Language reloads)
  for (const c of LIST){ c.label = tr("cmd." + c.id); c.tip = tr("cmd." + c.id + ".tip"); }

  const BY_ID = Object.fromEntries(LIST.map(c => [c.id, c]));
  const BY_KEY = {};
  for (const c of LIST) for (const k of c.keys || []) BY_KEY[k] = c;

  // ---------- where commands appear ----------
  // ribbon item: "id" (large) | ["id", "s"] (small) | ["id", size, label shown here] | { widget }
  const RIBBON = [
    { id: "home", label: "Home", panels: [
      { title: "Select", items: ["sel.tool"] },
      { title: "Project", items: ["proj.new", "proj.open", "proj.save", ["proj.saveAs", "s"], ["proj.pack", "s"]] },
      { title: "Import", items: ["cs.import", ["cs.new", "s"]] },
      { title: "Assembly", items: ["edit.enter", ["asm.new", "s"], ["asm.add", "s"], ["item.mirror", "s"]] },
      { title: "Surface", items: [["surf.add", "s"], ["surf.reset", "s"]] },
      { title: "Clipboard", items: [["clip.cut", "s"], ["clip.copy", "s"], ["clip.paste", "s"], ["sel.delete", "s"], ["sel.all", "s"]] }] },
    { id: "view", label: "View", panels: [
      { title: "Navigate", items: ["view.fit", ["view.zoomSel", "s"]] },
      { title: "Mode", items: ["view.design", "view.c3d"] },
      { title: "Show", items: [["view.style", "s"], ["view.annot", "s"], ["view.aux", "s"], ["view.codes", "s"], ["view.ptnames", "s"], ["view.grid", "s"]] },
      { title: "VE", items: [["view.ve1", "s"], ["view.ve2", "s"], ["view.ve5", "s"]] },
      { title: "Scenario", items: [{ widget: "scenario" }] },
      { title: "Palettes", items: [["pal.tree", "s"], ["pal.scenarios", "s"], ["pal.props", "s"], ["pal.style", "s"], ["pal.code", "s"], ["pal.msg", "s"], ["pal.log", "s"],
                                   ["pal.pts", "s"], ["pal.logic", "s"], ["pal.ai", "s"], ["pal.chat", "s"], ["pal.browser", "s"], ["pal.underlay", "s"], ["pal.reset", "s"]] }] },
    // round 18: one Annotation panel + Format (defaults in the style file) + Show (docs/prompts/prompt-18-design.md §4)
    { id: "annotate", label: "Annotate", panels: [
      { title: "Annotation", items: ["sel.tool", "annot.dim", "annot.text", "annot.leader", "annot.slope",
                                       ["annot.angle", "s"], ["annot.radius", "s"], ["annot.level", "s"]] },
      { title: "Format", items: [{ widget: "annfmt" }] },
      { title: "Show", items: [["view.annot", "s"], ["annot.deleteAll", "s"], ["pal.style", "s", tr("cmd.pal.style.short")], ["style.fromColours", "s"], ["style.open", "s"]] }] },
    // round 16: Reference tab (image underlays; ids ref.* so a command can move to another tab by editing this table)
    { id: "reference", label: "Reference", panels: [
      { title: "Add", items: ["ref.attach", ["ref.paste", "s"], ["pal.underlay", "s"]] },
      { title: "Pin", items: ["ref.calibrate"] },
      { title: "Adjust", items: [["ref.move", "s"], ["ref.scale", "s"], ["ref.rotate", "s"], ["ref.rot90cw", "s"], ["ref.rot90ccw", "s"], ["ref.rot180", "s"]] },
      { title: "Display", items: [["ref.show", "s"], ["ref.lock", "s"], ["ref.white", "s"], { widget: "refopacity", needs: "underlay" }, ["ref.zoom", "s"]] },
      { title: "Manage", items: [["ref.locate", "s"], ["ref.remove", "s"]] }] },
    { id: "output", label: "Output", panels: [
      { title: "Build", items: ["build"] },
      { title: "Code", items: ["code.edit", ["code.generated", "s"]] },
      { title: "Scenarios", items: [["sc.export", "s"], ["sc.import", "s"]] }] },
    // round 15: Browser tab (IDEA#1 item 2: the tab and the palette share the name)
    { id: "browser", label: "Browser", panels: [
      { title: "Palette", items: ["browser.open"] },
      { title: "Folders", items: [["browser.addRoot", "s"], ["browser.removeRoot", "s"], ["browser.refresh", "s"]] },
      { title: "Library", items: ["browser.saveTo", ["browser.update", "s"]] }] },
    { id: "ai", label: "AI", panels: [
      { title: "Chat", items: ["ai.chat"] },
      { title: "Proposals", items: ["ai.open"] },
      { title: "Claude", items: ["ai.connect", { widget: "aistatus", needs: "mcp" }] }] },
    // contextual (Edit only, teal, as in Civil 3D); every one ends with the Finish panel (FINISH)
    { id: "draw", label: "Draw", contextual: true, panels: [
      { title: "Draw", items: ["sel.tool", "draw.point", "draw.link", "draw.shape", ["draw.polygon", "s"], ["draw.ngon", "s"], ["draw.arc", "s"]] },
      { title: "Surface", items: [["draw.daylight", "s"], ["draw.follow", "s"], ["draw.extend", "s"], ["draw.clip", "s"], ["draw.cutfill", "s"]] },
      { title: "Construct", items: [["draw.intersect", "s"], ["draw.offset", "s"], ["offset.edges", "s"], ["draw.fillet", "s"], ["draw.array", "s"], ["draw.aux", "s"]] }] },
    { id: "modify", label: "Modify", contextual: true, panels: [
      { title: "Modify", items: ["mod.move", "mod.copy", "mod.rotate", "sel.delete"] }] },
    { id: "logic", label: "Logic", contextual: true, panels: [
      { title: "Logic", items: ["logic.params", "logic.vars", "logic.conds", ["logic.branch", "s"], ["draw.cutfill", "s", tr("cmd.draw.cutfill.short")]] }] }
  ];
  const FINISH = { title: "Finish", items: ["finish.save", "finish.exit"] };
  // ไฟล์ application menu (same order as the old ไฟล์ ▾); "recent" = Recent projects submenu
  const FILE_MENU = ["file.newWindow", "-", "cs.import", "cs.new", "-", "proj.open", "proj.save", "proj.saveAs", "proj.new", "proj.pack", "recent", "-",
                     "build", "-", "sc.export", "sc.import", "-", "settings", "-", "setup.check", "help.diagnostics"];
  const QUICK = ["proj.save", "undo", "redo"];
  // labels in the ไฟล์ menu (longer than the ribbon labels, as before round 9)
  const MENU_LABEL = Object.fromEntries([
    ["cs.import", tr("cmd.cs.import.menu")], ["cs.new", tr("cmd.cs.new.menu")], ["proj.open", tr("cmd.proj.open.menu")],
    ["proj.save", tr("cmd.proj.save.menu")], ["proj.saveAs", tr("cmd.proj.saveAs.menu")], ["proj.new", tr("cmd.proj.new.menu")], ["proj.pack", tr("cmd.proj.pack.menu")],
    ["build", tr("cmd.build.menu")], ["sc.export", tr("cmd.sc.export.menu")], ["sc.import", tr("cmd.sc.import.menu")], ["settings", tr("cmd.settings.menu")],
    ["setup.check", tr("cmd.setup.check.menu")]]);

  // ---------- inventory (round 9 M0, docs/prompts/prompt-9-design.md §1): old entry point → command id ----------
  const OLD = {
    "data-cmd": { "import": "cs.import", "new-cs": "cs.new", "open-proj": "proj.open", "save-proj": "proj.save", "save-proj-as": "proj.saveAs",
                  "new-proj": "proj.new", "pack": "proj.pack", "build": "build", "sc-export": "sc.export", "sc-import": "sc.import", "settings": "settings" },
    "data-tool": { point: "draw.point", link: "draw.link", shape: "draw.shape", polygon: "draw.polygon", ngon: "draw.ngon", arc: "draw.arc",
                   fillet: "draw.fillet", intersect: "draw.intersect", offset: "draw.offset", array: "draw.array", daylight: "draw.daylight",
                   follow: "draw.follow", extend: "draw.extend", clip: "draw.clip", cutfill: "draw.cutfill" },
    "data-tab": { msg: "pal.msg", log: "pal.log", pts: "pal.pts", logic: "pal.logic", ai: "pal.ai" },
    "id": { "b-build": "build", "b-edit": "code.edit", "edit-save": "finish.save", "edit-exit": "finish.exit", "b-fit": "view.fit",
            "b-aux": "view.aux", "b-c3d": "view.c3d" }
  };
  const REMOVED = {
    "data-cmd:export": "Save / Export .cs… never worked (Save (.cs) is in Finish)",
    "data-tool:marked": "Marked point never worked",
    "data-tool:level": "Cut at Level never worked",
    "my-shapes": "My Shapes never worked; the Browser comes in a later round",
    "id:dock-toggle": "fold the bottom dock: resize / close a palette instead",
    "id:ed-close": "× of the code panel: the × of the Code palette / Ctrl+E",
    "id:ed-resize": "drag the code panel width: dockview resizes instead",
    "id:lw-resize": "drag the left panel width: dockview resizes instead",
    "id:rw-resize": "drag the right panel width: dockview resizes instead",
    "id:split-left": "Workspace / Scenarios divider: dockview resizes instead",
    "fold:sc": "fold / unfold Scenarios: close / open the palette instead",
    "id:drawer-hint": "hint under the Drawer header: the tooltip says it instead"
  };

  // ---------- ? / F1 shortcut table: command rows take their key from the command, Thai text as before round 9 ----------
  // row: "id" | { ids: [...], text } (keys joined with " / ") | { id, text } | [key, text] (mouse / typing, not a command)
  const HELP = [
    [tr("help.g.general"), [{ id: "undo", text: "Undo" }, { id: "redo", text: "Redo" }, { id: "finish.save", text: tr("help.saveCs") }, { id: "proj.saveAs", text: tr("help.saveAs") },
                { id: "code.edit", text: tr("help.codeEdit") }, { id: "view.fit", text: tr("help.fit") }, { id: "surf.add", text: tr("help.surfAdd") },
                { id: "file.newWindow", text: tr("help.newWindow") }, { id: "help.keys", text: tr("help.thisTable") }, ["Esc", tr("help.esc")]]],
    [tr("help.g.select"), [[tr("help.k.click"), tr("help.click")], [tr("help.k.dragRight"), tr("help.dragRight")], [tr("help.k.dragLeft"), tr("help.dragLeft")],
               [tr("help.k.shiftClick"), tr("help.shiftClick")], [tr("help.k.ctrlClick"), tr("help.ctrlClick")], { id: "sel.all", text: tr("help.selAll") }, { id: "sel.delete", text: tr("help.delete") },
               { id: "sel.tool", text: tr("help.selTool") }, [tr("help.k.grip"), tr("help.grip")]]],
    [tr("help.g.modify"), [{ id: "mod.move", text: "Move" }, { id: "mod.copy", text: tr("help.copy") },
               { id: "mod.rotate", text: tr("help.rotate") },
               { id: "draw.aux", text: tr("help.aux") },
               { ids: ["clip.copy", "clip.cut", "clip.paste"], text: tr("help.clipboard") },
               [tr("help.k.enterRight"), tr("help.enterSelect")]]],
    [tr("help.g.draw"), [{ ids: ["draw.point", "draw.link", "draw.shape"], text: "Point / Link / Shape" },
               { id: "draw.intersect", text: tr("help.intersect") },
               { id: "draw.offset", text: tr("help.offset") },
               [tr("help.k.oedges"), tr("help.oedges")],
               ["Tab", tr("help.tab")], [tr("help.k.typeNumber"), tr("help.typeNumber")],
               [tr("help.k.enterRight"), tr("help.enterDraw")], [tr("help.k.polygonC"), tr("help.polygonC")],
               ["Tab (Regular Polygon)", tr("help.ngonTab")],
               [tr("help.k.arcTE"), tr("help.arcTE")],
               [tr("help.k.filletTab"), tr("help.filletTab")],
               { id: "logic.branch", text: tr("help.branch") }]],
    [tr("help.g.bar"), [{ id: "bar.osnap", text: tr("help.osnap") }, [tr("help.k.osnapMenu"), tr("help.osnapMenu")], { id: "bar.ortho", text: "Ortho" },
               { id: "bar.snap", text: tr("help.gridSnap") },
               { id: "bar.track", text: tr("help.track") },
               [tr("help.k.auxBtn"), tr("help.auxBtn")], [tr("help.k.c3dBtn"), tr("help.c3dBtn")]]],
    [tr("help.g.typing"), [[tr("help.k.number"), tr("help.number")], [tr("help.k.dimTab"), tr("help.dimTab")], [tr("help.k.polar"), tr("help.polar")]]],
    [tr("help.g.view"), [[tr("help.k.pan"), "Pan"], [tr("help.k.wheel"), "Zoom"], [tr("help.k.shiftWheel"), tr("help.zoomFine")],
               { id: "view.zoomSel", text: tr("help.zoomSel") }]],
    ["Ribbon / palette", [[tr("help.k.ribbonTab"), tr("help.ribbonTab")],
               [tr("help.k.palTab"), tr("help.palTab")], ["View › Palettes", tr("help.palettes")]]]
  ];
  // round 12: a command whose feature is off in this edition is shown nowhere (ribbon, ไฟล์ menu, Quick Access, keys, ? table)
  const shown = id => { const x = BY_ID[id]; return !!x && Ed.on(x.needs); };
  // the ribbon / menus of this edition: hidden items dropped, then empty panels, then empty tabs
  const ribbon = () => RIBBON.map(tb => ({ ...tb, panels: tb.panels
      .map(p => ({ ...p, items: p.items.filter(it => it.widget ? Ed.on(it.needs) : shown(Array.isArray(it) ? it[0] : it)) }))
      .filter(p => p.items.length) }))
    .filter(tb => tb.panels.length);
  // separators never doubled, first or last
  const fileMenu = () => FILE_MENU.filter(id => id === "-" || id === "recent" || shown(id))
    .filter((id, i, a) => id !== "-" || (i > 0 && i < a.length - 1 && a[i - 1] !== "-"));
  const quick = () => QUICK.filter(shown);
  // → [[group, [[key, text], …]], …]
  const helpRows = () => HELP.map(([g, rows]) => [g, rows.filter(r => Array.isArray(r) || (typeof r === "string" ? shown(r) : (r.ids || [r.id]).every(shown))).map(r => {
    if (Array.isArray(r)) return r;
    if (typeof r === "string") r = { id: r };
    const ids = r.ids || [r.id];
    return [ids.map(id => BY_ID[id].shortcut).join(" / "), r.text || BY_ID[ids[0]].label];
  })]).filter(([, rows]) => rows.length);
  const get = id => BY_ID[id];
  const enabled = (id, c) => {
    const x = BY_ID[id]; if (!x) return tr("cmd.why.noCommand");
    if (!Ed.on(x.needs)) return tr("cmd.why.notInEdition");
    if (x.edit && !c.editing) return NEED_EDIT;
    return x.enabled ? x.enabled(c) : true;
  };
  const active = (id, c) => { const x = BY_ID[id]; return !!(x && x.active && x.active(c)); };
  // keyboard event → normalised key ("ctrl+shift+z", "p", "f3", "delete")
  //   Shift counts only with Ctrl (Shift+P = P, Shift+/ = ?, as before round 9)
  const keyOf = e => {
    const mod = e.ctrlKey || e.metaKey;
    return (mod ? "ctrl+" : "") + (mod && e.shiftKey ? "shift+" : "") + (e.altKey ? "alt+" : "") + e.key.toLowerCase();
  };
  const forKey = k => (BY_KEY[k] && shown(BY_KEY[k].id) ? BY_KEY[k] : null);
  // the keyboard runs a command unless it is contextual outside Edit, or keyIdle while a Move / Copy / Rotate runs
  const keyAllowed = (x, c) => !(x.edit && !c.editing) && !(x.keyIdle && c.cmdRunning);
  // tooltip: name (shortcut) + Thai line + why it is disabled
  const tooltip = (id, c) => {
    const x = BY_ID[id], e = c ? enabled(id, c) : true;
    return `${x.label}${x.shortcut ? ` (${x.shortcut})` : ""}\n${x.tip}${e === true ? "" : "\n" + tr("cmd.unavailable", { why: e })}`;
  };
  return { LIST, RIBBON, FINISH, HELP, helpRows, FILE_MENU, QUICK, MENU_LABEL, OLD, REMOVED, get, enabled, active, keyOf, forKey, keyAllowed, tooltip,
           shown, ribbon, fileMenu, quick };
})();
if (typeof module !== "undefined") module.exports = Commands;

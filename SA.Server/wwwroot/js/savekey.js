// Ctrl+S = save what is modified (round 16b, docs/screen.md "Shortcut keys", docs/projects.md "Save").
//   Pure part (node: SA.Tests/js/savekey.test.js): which saves one Ctrl+S runs, in order.
//   1-3 are the rules from before round 16b, unchanged; the project step is new and is decided AFTER the first step has
//   finished, because saving a new .cs changes the project content (main.js reads the page state again in between).
"use strict";

const SaveKey = (() => {
  // s = { editing, inEd (focus in the code panel), edKind, edOpen, selDirty, selCanSave }
  // -> "drawing-edit" | "drawing-selected" | "code" | null
  function fileStep(s){
    // 1. Edit mode, the focus is not in a hand-written code editor -> the drawing of the edited item
    if (s.editing && !(s.inEd && s.edKind !== "generated")) return "drawing-edit";
    // 2. outside Edit (round 10): the selected drawn item's .cs when it is unsaved (●) and no code editor has focus
    if (!s.editing && !s.inEd && s.selDirty && s.selCanSave) return "drawing-selected";
    // 3. the code panel
    if (s.edOpen) return "code";
    return null;
  }
  // s = { projectDirty (the header's * rule), readOnly, hasFile } -> "project" | "scratch" | "readOnly" | null
  //   scratch = no project file yet: no Save-as dialog from Ctrl+S, a notice instead (M0 question 5)
  function projectStep(s){
    if (!s.projectDirty) return null;
    if (s.readOnly) return "readOnly";
    if (!s.hasFile) return "scratch";
    return "project";
  }
  // both, for the tests (the page calls them one after the other, with fresh state in between)
  const plan = (s, after) => [fileStep(s), projectStep(after || s)].filter(Boolean);

  // one banner line for the user: what was saved + a notice; null steps -> "Nothing to save"
  //   saved = names really written; notice = "scratch" | "readOnly" | null; ran = a save step ran (even if it failed)
  function message(tr, saved, notice, ran){
    const parts = [];
    if (saved.length) parts.push(tr("save.done", { files: saved.join(", ") }));
    if (notice === "scratch") parts.push(tr("save.scratch"));
    if (notice === "readOnly") parts.push(tr("save.readOnly"));
    if (!parts.length && !ran) parts.push(tr("save.nothing"));
    return parts.join("  ·  ");
  }
  return { fileStep, projectStep, plan, message };
})();
if (typeof module !== "undefined") module.exports = SaveKey;

// ---------- browser part: the Ctrl+S handler (called from main.js) ----------
let saveKeyBusy = false;
async function saveKeyRun(target){
  if (saveKeyBusy) return;                                   // a held key / a dialog of the first save: one run at a time
  saveKeyBusy = true;
  const saved = [], baseOf = f => String(f || "").split(/[\\/]/).pop();
  let ran = false;
  try{
    const inEd = !!(ed.open && target && target.closest && target.closest("#ed")), sel = selItem();
    const step = SaveKey.fileStep({ editing: !!state.editing, inEd, edKind: ed.kind, edOpen: !!ed.open,
                                    selDirty: !!sel && drawingDirty(sel), selCanSave: !!sel && canSaveDrawing(sel) });
    if (step === "drawing-edit" || step === "drawing-selected"){
      const it = step === "drawing-edit" ? editItem() : sel;
      ran = true;
      await saveDrawing(it);
      if (it && it.file && !drawingDirty(it)) saved.push(baseOf(it.file));
    } else if (step === "code"){
      const name = ed.name, kind = ed.kind, file = kind === "folder" || kind === "handle";
      ran = !file || !!ed.dirty;                             // an unchanged code panel writes nothing
      await saveNow();
      if (file && ran && !ed.dirty && !ed.conflict && !ed.error) saved.push(baseOf(name));
    }
    // project: read again now (a new .cs changes it); the header's * rule
    const dirty = (allItems().length > 0 || !!WS().path) && projDirty();
    const p = SaveKey.projectStep({ projectDirty: dirty, readOnly: !!Proj.readOnly, hasFile: !!WS().path });
    if (p === "project"){
      ran = true;
      await saveProject();
      if (!projDirty()) saved.push(baseOf(WS().name || WS().path));
    }
    flashBanner(SaveKey.message(tx, saved, p === "scratch" || p === "readOnly" ? p : null, ran));
  }finally{
    saveKeyBusy = false;
  }
}

# Round 16b manual checklist: Markdown in the AI chat + Ctrl+S saves the project (about 10 min)

Everything automatic passed (`test-all.bat`). This list is what only a person can judge: real Claude answers, Excel, the look in your themes, the desktop app. Work on **copies** only (never `D:\test_cad\SA-Projects\` itself). Note problems in the table at the end (or tell Claude Code in chat). Design: `docs/prompts/prompt-16b-design.md`, docs `docs/ai-chat.md` "Markdown in the answers", `docs/screen.md` "Shortcut keys".

## 0. Before you start

1. Close the viewer, run `test-all.bat` once (expected: `PASSED`).
2. Start `run-viewer.bat` (C# changed this round: the chat system prompt; restart it, Ctrl+F5 is not enough).
3. Copy a project (e.g. `SR03`) to `D:\test_cad\round16b-test\SR03\` and open the copy.

## 1. Markdown in the chat

1. AI › Chat: ask *"list the open items and their point / link / shape counts in a table"*. A real table appears (header row, numbers right-aligned), not `| a | b |` lines.
2. Make the Chat palette narrow: the table scrolls sideways inside its own box; the palette does not widen. Scroll it sideways while a new answer streams: it stays where you put it.
3. Switch to the dark theme (and the alt theme if you use it): table, code block and links are readable.
4. Ask a question in Thai that gets a Thai table (*"สรุปจุดทั้งหมดเป็นตาราง"*): Thai wraps correctly in the cells and the text.
5. Ask for a long answer (*"explain every parameter of this subassembly with an example"*): while it streams nothing jumps or flickers badly; at the end the formatting is complete.
6. **Copy** on a code block → paste in Notepad: the code only. **Copy table** → paste in Excel: one value per cell.
7. **⋯ › Copy text** on an answer → paste in Notepad: the raw Markdown.
8. Click a link in an answer: it opens in your default browser; the app does not move away.
9. Ask: *"answer with this exact text: `<b>bold</b> <img src=x onerror=alert(1)> [x](javascript:alert(1))`"* — you see it as plain text; no picture, no popup, the link is not clickable.
10. Close and reopen the project: the old chat history is formatted the same way.
11. Your own messages keep their line breaks (send one with Shift+Enter lines).

## 2. Ctrl+S

1. Edit a drawn item, move a point, press `Ctrl+S`: the banner says *Saved: <file>.cs* (and the project file name too if the project showed `*`). The `*` in the title is gone.
2. Outside Edit, change something of the project only (e.g. the surface on/off or a scenario value): `Ctrl+S` → *Saved: SR03.assembly.json*, the `*` is gone.
3. Nothing changed: `Ctrl+S` → *Nothing to save*.
4. Type in the chat input box, then `Ctrl+S` with a project change: the project is saved (the browser's "Save page" dialog does not open).
5. Scratch project (a tab with no project open, import a `.cs`): `Ctrl+S` → *Project not saved yet: use File › Save project as… (Ctrl+Shift+S)*; no dialog.
6. Open the same project in a second tab (read-only): change something, `Ctrl+S` → *This tab is read-only: the project file was not saved*; no alert box.
7. `Ctrl+Shift+S` → the Save project as dialog. The `?` table shows `Ctrl+Shift+S` and the new `Ctrl+S` text; the Save button tip shows `(Ctrl+S)`.

## 3. Desktop app (Subassembly Drawer)

1. Close the app, run `build-desktop.bat`, then `run-drawer.bat` (not the exe in `publish\`: that copy is older).
2. Repeat 1.1, 1.8 (the link opens in the default browser) and 2.1-2.3 and 2.7.
3. If `Ctrl+S` still seems to do nothing: click once inside the page, press `F12`, in the console type `document.addEventListener("keydown", e => console.log(e.key, e.ctrlKey))`, press `Ctrl+S` and look whether `s true` is printed. Tell Claude Code the result (M0 finding: the shell does not block the key).

## Problems found

| # | Step | What happened |
|---|---|---|
| | | |

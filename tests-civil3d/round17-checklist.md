# Round 17 test: Offset Edges lines in Civil 3D

Round 17 adds Offset Edges sets. Their lines are ordinary points / links (`Offset`, `Intersect` and the new `AlongLine` helper), so a project with a set must build, load and draw them like any other links. The web side matches the generated C# on the simulator for Right and Left (automatic tests); this list checks the real Civil 3D. Details: `docs/drawing-tools.md` "Offset Edges (round 17)", `docs/code-generation.md`.

Claude Code does not open or drive Civil 3D. Every step is yours. Work on copies (never `D:\test_cad\SA-Projects\`).

## 0. Before you start

1. **Close Civil 3D** (a running Civil 3D locks the DLL and will not load a second DLL with the same assembly name).
2. Restart `run-viewer.bat`, Ctrl+F5.

## 1. The project in the web

1. New project `D:\test_cad\round17-test\r17\`. Subassembly `PileRebar`: parameters `W` 0.6, `H` 3, `Cover` 0.05; a pile rectangle drawn with Polygon, shape code `Pile`.
2. Offset Edges on the two long sides, Inside, distance `Cover`, link code `Rebar` (set O1). Edit Offset Set… → one edge End ± `0.1` (an extension: makes an `AlongLine` point).
3. A second subassembly `PileNoCode`: the same pile with an Offset Edges set and **no** code.
4. Round 17b: a third subassembly `PileFree`: a closed pile rectangle, Offset Edges on **all four** edges, Inside, Miter, code `Rebar`; Edit Offset Set… → click `joined ⇄` on one corner → End ± `-0.10` on the line before it; and one point "On the line between 2 points" with **Mode Distance dl** = `0.5` from the top-left to the bottom-left corner (code `Dl`).
5. Save project.

## 2. Build

1. File › Build… → Civil 3D 2027, Copy to off. Expected: build succeeded, no warnings; `.dll`, `.atc`, `_tools.atc`, `_palette.atc`, `icons\`.

## 3. Civil 3D

1. CONTENTBROWSER → Add Catalog → the `.atc` of the build folder; drag the palette into Tool Palettes.
2. Insert `PileRebar` into an assembly (`test_corridor.dwg` or any), Side Right; build a short corridor.
3. Check:
   - Two lines inside the pile at 0.05 from the long sides (measure in a section view); one is 0.1 longer at its end.
   - Their link code is `Rebar` (Subassembly Properties / Code Set Style list).
   - Code Set Style: give link code `Rebar` a style with a **dashed linetype** → the two lines are dashed in the section view.
   - Change `Cover` to 0.1 in Subassembly Properties → the lines move to 0.1.
4. Insert `PileNoCode`: it builds and loads; note what Civil 3D shows for links without a code (drawn with the default style? hidden?).
5. Side Left for `PileRebar`: the lines mirror with the pile.
6. Round 17b: insert `PileFree`: a set with one free corner and a shortened end builds and draws like the web (the ring is open at that corner, one line 0.10 shorter); the `Dl` point sits 0.5 below the top-left corner. Side Left mirrors the same way.
7. Event Viewer: no warnings for any of the subassemblies.
8. Close Civil 3D.

## Results

| # | Check | Result | Notes |
|---|---|---|---|
| 2 | Build | | |
| 3 | Lines at the cover, one extended | | |
| 3 | Code Rebar, dashed by Code Set Style | | |
| 3 | Follows Cover | | |
| 4 | No-code set loads; what it shows | | |
| 5 | Side Left | | |
| 6 | 17b: free corner + shortened end + between dl like the web (Right / Left) | | |
| 7 | Event Viewer clean | | |

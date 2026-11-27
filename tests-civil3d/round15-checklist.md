# Round 15 test: a project with an object from the Browser (`lib\`) in Civil 3D

Round 15 copies library objects into `<project>\lib\` and adds them like Import .cs. Build compiles every referenced `.cs`, so a `lib\` file must build and draw like any other. The tool icon is the picture **Build draws** from the simulator (`IconRenderer`); a `.png` beside the `.cs` is only the Browser thumbnail and is **not** used as the tool icon (checked in round 15 M0; the prompt assumed otherwise). Details: `docs/browser.md`.

Claude Code does not open or drive Civil 3D. Every step is yours. Work on copies (never `D:\test_cad\SA-Projects\`).

## Steps

1. **Close Civil 3D.** Restart `run-viewer.bat`.
2. Library: `D:\test_cad\round15-test\SA-Library\Fence\Fence.cs` = a copy of `SA.Tests\fixtures\base_rock-pitching-web.cs`, with any small `Fence.png` beside it.
3. File › New project `D:\test_cad\round15-test\r15\`; Browser tab › Add folder… the library; drag `Fence.cs` into the assembly; Save project. Check that `r15\lib\Fence.cs` and `r15\lib\Fence.png` exist.
4. Build → Civil 3D 2027, Copy to off. Expected: build succeeded, no warning about `lib\`.
5. Civil 3D: CONTENTBROWSER → Add Catalog → the `.atc` of the build folder; insert the tool into an assembly, build a short corridor.
6. Check:
   - The DLL loads and the subassembly draws the same shape and codes as the same `.cs` imported directly (round 14 build).
   - The tool icon in the catalog is the drawn picture of the subassembly (not `Fence.png`).
   - `r15\lib\.backup\` (after one Update from library) is not part of the build: only `lib\Fence.cs` is compiled.
7. Close Civil 3D.

## Results

| Step | OK / problem | Note |
|---|---|---|
| 4 Build | | |
| 6 Draws | | |
| 6 Icon | | |
| 6 Backup not built | | |

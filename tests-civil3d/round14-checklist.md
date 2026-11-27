# Round 14 test: English generated text in Civil 3D

Round 14 makes everything the generator writes English: the SA-DRAWING begin line, comments, the runtime warnings Civil 3D shows in the Event Viewer, and the parameter description suffix (`, min N` / `, max N`, shown in Civil 3D's parameter grid). The code itself does not change. Details: `docs/code-generation.md` "Generated text and old files".

Claude Code does not open or drive Civil 3D. Every step is yours. Work on a copy (never `D:\test_cad\SA-Projects\`).

## Steps

1. **Close Civil 3D.** Restart `run-viewer.bat`.
2. Copy `SA.Tests\fixtures\body_rock-pitching-web.cs` into a new scratch project `D:\test_cad\round14-test\r14\` (File › New project, then Import .cs, then Save project).
3. Give one parameter a min or max in the Parameter table (e.g. `MinSoilThickness` min 1), Save (.cs).
4. Build → Civil 3D 2027, Copy to off. Expected: build succeeded, report in English.
5. Civil 3D: CONTENTBROWSER → Add Catalog → the `.atc` of the build folder; insert the tool in an assembly, build a short corridor through cut and fill.
6. Check:
   - Subassembly Properties: the parameter description ends with `, min 1` and reads naturally in the grid.
   - Event Viewer: with a value below the min (e.g. `MinSoilThickness = 0.5`) the warning is English (`… < 1 m; 1 m is used instead`).
   - The corridor shape and codes are the same as with the round 13 build (same section, same codes).
7. Close Civil 3D.

## Results

| Check | OK? | Notes |
|---|---|---|
| Build + DLL loads | | |
| Parameter description `, min N` | | |
| English warning in Event Viewer | | |
| Same shape / codes as before | | |

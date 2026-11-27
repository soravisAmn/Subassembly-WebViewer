# SA Drawing Studio (Subassembly Viewer)

A localhost web app (ASP.NET + JS) for Civil 3D 2027 subassemblies. It compiles a real `.cs` subassembly with Roslyn, runs it against a Civil 3D API simulator and draws the result, and it can also draw a subassembly CAD-style and generate the `.cs` file.

## Run

Double-click `run-viewer.bat`, then open http://localhost:5050. Run all tests with `test-all.bat` (close the viewer first).

## Documentation

| File | Contents |
|---|---|
| [docs/overview.md](docs/overview.md) | What the app does, features by round, opening the web, how a .cs file is run, simulated coordinates, caveats |
| [docs/architecture.md](docs/architecture.md) | Projects (SA.Engine / SA.Server / SA.Web), writing a host, UI files, editions (desktop / web) and feature flags (round 12) |
| [docs/screen.md](docs/screen.md) | Screen layout, selection, shortcut table, zoom, undo / delete, differences from AutoCAD |
| [docs/drawing-tools.md](docs/drawing-tools.md) | Drawing tools, OSNAP, tracking, Polygon, Arc / Fillet, Intersect / Offset, Extend to Surface, Clipped Surface Link, point types, Auxiliary, Move / Copy / Paste, Rotate |
| [docs/array-loop.md](docs/array-loop.md) | Array and Loop (N computed at run time, `i`, `lastOf`, `count()`) |
| [docs/logic.md](docs/logic.md) | Expressions, conditions, branches, Conditions tree, Variables, Logic tab, Daylight Cut/Fill |
| [docs/logic-api.md](docs/logic-api.md) | Logic API reference (`js/logicops.js`) |
| [docs/parameters.md](docs/parameters.md) | Parameter table, value types, slope fields |
| [docs/code-generation.md](docs/code-generation.md) | Save (.cs), generated code layout, object → code line, rock-pitching files from the web |
| [docs/viewer.md](docs/viewer.md) | Import, editing code, hung code, assemblies, surface line, API simulator |
| [docs/projects.md](docs/projects.md) | Project folders, Open / Save / New / Pack, app settings, tabs, old files, missing files, scenarios (round 8) |
| [docs/display.md](docs/display.md) | Web display (round 10): style by code (`.style.json`), per-object override, Style palette, dimensions, slope labels, notes, cross-item dimensions, point names, View › Show, Civil 3D preview |
| [docs/ai-chat.md](docs/ai-chat.md) | In-app AI chat (round 11): Chat palette, the user's own Claude Code, status, limits, what it may touch |
| [docs/underlay.md](docs/underlay.md) | Reference tab (round 16): image underlays behind the drawing, Calibrate with known points, Move / Scale / Rotate, Make white transparent |
| [docs/browser.md](docs/browser.md) | Browser palette (round 15): library folders, drag into `lib\`, Save to library, Update from library (diff, backup) |
| [docs/security.md](docs/security.md) | Local server security (round 11): Host / Origin check, `X-SA-Token` on `/api`, stale tab after a restart |
| [docs/i18n.md](docs/i18n.md) | UI language (round 14): EN / TH string tables, `t()`, `uiLang` setting, how to add a string, glossary |
| [docs/connect-claude.md](docs/connect-claude.md) | Connect Claude (MCP): setup, tools, what the AI cannot do |
| [docs/build.md](docs/build.md) | Build for Civil 3D: build engine, output folder, endpoints (round 7) |
| Desktop app | **Subassembly Drawer** (round 13) is a separate repo `..\Subassembly-Drawer` (WebView2 shell around this server): [docs/architecture.md](docs/architecture.md) "Desktop app" |
| [docs/third-party.md](docs/third-party.md) | Vendored libraries in `wwwroot/lib` (dockview, Tabler Icons, markdown-it): versions and licences |
| [docs/testing.md](docs/testing.md) | Test commands and what each suite covers |
| [docs/civil3d-testing.md](docs/civil3d-testing.md) | Test sets for real Civil 3D, differences from the real rock-pitching files |
| [docs/prompts/](docs/prompts/) | Finished round prompts and design docs |

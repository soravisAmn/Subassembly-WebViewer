# Third-party code

Libraries shipped inside the app (`SA.Server/wwwroot/lib/`). All are vendored files: no CDN, the app works offline (desktop app). Each folder keeps the library's licence file next to the code. NuGet packages of the C# projects are listed in their `.csproj` files and are not repeated here.

| Library | Version | Folder | Licence | Used for |
|---|---|---|---|---|
| dockview-core | 8.9.0 | `lib/dockview/` | MIT (`LICENCE.md`, © 2021 mathuo) | dockable palettes (`js/dock.js`, round 9) |
| Tabler Icons | (SVG files, no version recorded) | `lib/tabler/` | MIT (`LICENSE`, © 2020-2026 Paweł Kuna) | ribbon and menu icons |
| markdown-it | 15.0.3 | `lib/markdown/` | MIT (`LICENSE`, © 2014 Vitaly Puzrin, Alex Kocharin) | parsing the AI chat's Markdown (`js/mdrender.js`, round 16b) |

markdown-it's browser bundle (`dist/browser/markdown-it.umd.min.js` of the npm package, saved as `markdown-it.min.js`) also contains its dependencies: mdurl (MIT), uc.micro (MIT), linkify-it (MIT, not used: `linkify: false`), punycode.js (MIT) and entities (BSD-2-Clause). `lib/markdown/VERSION` records the version and the SHA-256 of the file.

To update a library: replace the file, keep the licence file, update this table and the `VERSION` file (if any), run `test-all.bat`.

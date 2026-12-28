---
"@mcansh/vite-plugin-svg-sprite": minor
"@mcansh/svg-sprite-assembler": minor
---

Inject the SVG symbols each route imports into one hidden inline sprite. In inline mode, SVG modules default-export `href` and also export `symbolId`. `renderInlineSprite` renders the symbols for the module ids you pass, and client navigations insert only ids that are not already in the sprite. Add `@mcansh/vite-plugin-svg-sprite/inline/client` for those types. `@mcansh/vite-plugin-svg-sprite/client` stays the sheet URL. The index walk finds a module script even when an earlier title grows under Unicode lowercasing.

`renderSprite` accepts `isolateLocalIds` so generated local ids stay unique when a symbol is inserted beside symbols from another render.

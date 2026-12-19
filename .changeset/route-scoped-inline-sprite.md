---
"@mcansh/vite-plugin-svg-sprite": minor
"@mcansh/svg-sprite-assembler": minor
---

Inject the SVG symbols each route imports into one hidden inline sprite. In inline mode, SVG modules default-export `href` and also export `symbolId`. `renderInlineSprite` renders the symbols for the module ids you pass, and client navigations insert only ids that are not already in the sprite.

`renderSprite` accepts `isolateLocalIds` so generated local ids stay unique when a symbol is inserted beside symbols from another render.

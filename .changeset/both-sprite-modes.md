---
"@mcansh/svg-sprite-assembler": minor
"@mcansh/vite-plugin-inline-svg-sprite": minor
---

`svgSprite({ mode })` serves a shared sprite sheet by default and an inline document sprite when `mode` is `"inline"`. Inline mode fills Vite `index.html`, and `injectInlineSprite` or `inlineSvgSpriteMiddleware()` fills HTML responses. `renderSymbolMarkup` prepares one symbol.

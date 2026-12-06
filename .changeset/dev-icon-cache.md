---
"@mcansh/svg-sprite-assembler": patch
"@mcansh/vite-plugin-svg-sprite": patch
---

Reuse each icon's prepared symbol in the dev server. A one-icon edit prepares that icon again, then the sprite is assembled as before. The dev ETag is still the quoted SHA-256 of the sprite body.

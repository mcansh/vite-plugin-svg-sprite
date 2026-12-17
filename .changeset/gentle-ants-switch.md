---
"@mcansh/vite-plugin-inline-svg-sprite": patch
---

Fix packed SSR rendering, keep lazy symbols out of initial client chunks, and include eager glob imports in dev SSR. Preserve Vite asset query behavior and complete symbol markup, and reuse unchanged dev symbols.

Route lookup matches root-relative IDs exactly, and dev updates replace only symbols already present in the page. Use `symbolAttrs` for presentation attributes and `symbolId` for custom IDs. The plugin rejects shared `svgAttrs` overrides and `symbolAttrs.id` overrides.

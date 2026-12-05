---
"@mcansh/svg-sprite-assembler": minor
"@mcansh/vite-plugin-svg-sprite": patch
---

fix: prefix each icon's local ids and class names with its symbol id and point `href`, `url()`, ARIA id lists, SMIL sync bases, and id or class selectors at those names. `renameDefs: false` still keeps the original names.

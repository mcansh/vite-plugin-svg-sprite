---
"@mcansh/svg-sprite-assembler": patch
"@mcansh/vite-plugin-svg-sprite": patch
---

Eliminate top-level side effects in the built bundles so partial imports tree-shake cleanly, and drop the unused `valibot` runtime dependency from `@mcansh/svg-sprite-assembler`.

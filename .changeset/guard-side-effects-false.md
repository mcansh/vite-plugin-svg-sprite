---
"@mcansh/svg-sprite-assembler": patch
"@mcansh/vite-plugin-svg-sprite": patch
---

Eliminate top-level side effects in the built bundles and drop the unused `valibot` runtime dependency from `@mcansh/svg-sprite-assembler`. Importing only `DEFAULT_COPY_ATTRS` in a Vite 8 client build now leaves the sprite plugin and its Node.js dependencies out of the bundle.

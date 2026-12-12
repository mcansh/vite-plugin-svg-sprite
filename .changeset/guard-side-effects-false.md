---
"@mcansh/svg-sprite-assembler": patch
"@mcansh/vite-plugin-svg-sprite": patch
---

Eliminate top-level side effects in the built bundles. Valibot still validates literal sprite attributes and `output.assetFileNames`, and those schemas are created inside the functions that use them so a partial import does not retain valibot. Importing only `DEFAULT_COPY_ATTRS` in a Vite 8 client build now leaves the sprite plugin and its Node.js dependencies out of the bundle.

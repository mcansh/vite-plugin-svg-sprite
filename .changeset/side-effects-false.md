---
"@mcansh/vite-plugin-svg-sprite": patch
---

Mark the package as side-effect free so bundlers can tree-shake unused exports. Importing it only defines the plugin; sprite files are written from Vite hooks.

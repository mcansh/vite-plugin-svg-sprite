---
id: 01M9GKKV6KH3F1KNE59ZHT7AM6
anchor: '@file'
created: 2026-12-10T18:31:55Z
norm: '1'
---

Preserve the dependency-free DEFAULT_COPY_ATTRS module and its separate root re-export in dist. If the build folds it into the plugin implementation, importing only the constant in Vite 8 can bring the Node-side dependency graph into a browser bundle.

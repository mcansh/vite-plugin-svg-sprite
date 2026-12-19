---
id: 01MA5VZVJAW0JJ7W70MMFKS563
anchor: function ssrModule
created: 2026-12-19T00:42:21Z
norm: '1'
---

Dev SSR reads the manifest from the Vite cache file. The renderer can run outside the Vite process, so a globalThis registry is not visible there.

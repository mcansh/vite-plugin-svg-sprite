---
id: 01MA24Z8QWKNVVH74KGTT099CY
anchor: function ssrModule
created: 2026-12-17T14:02:21Z
norm: '1'
---

Only Vite server consumers need a sprite manifest. A shared layout can call the helper during hydration, so a client consumer must return the empty string without reading or bundling the manifest.

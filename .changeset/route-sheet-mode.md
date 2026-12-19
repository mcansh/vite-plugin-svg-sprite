---
"@mcansh/vite-plugin-svg-sprite": minor
---

`svgSprite({ mode: "route-sheet" })` emits a content-hashed external SVG sprite for each route. The file contains the icons that route uses, and identical sheets share one URL. A standalone server build copies those sheets into the client output directory recorded by the client build.

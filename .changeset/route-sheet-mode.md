---
"@mcansh/vite-plugin-svg-sprite": minor
---

`svgSprite({ mode: "route-sheet" })` emits a content-hashed external SVG sprite for each route. The file contains the icons that route uses, and identical sheets share one URL. A standalone server build copies those sheets into the client output directory recorded by the client build. A client build with a relative base writes sheet URLs relative to the importing chunk, and that build does not warn about the placeholder URL. In dev, a browser helper that loaded before a route returns that route's sheet as soon as the lazy import resolves. A lazy import of another icon module leaves the eager route sheets separate. A lazy route keeps its private component icons on that route's sheet.

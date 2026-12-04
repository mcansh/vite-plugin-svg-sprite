---
"@mcansh/vite-plugin-svg-sprite": minor
---

Isolate styles and SVG fragment references for each icon in dev and production sprites. Icons can reuse gradient IDs and CSS classes while keeping their own colors, masks, and filters.

SVG imports still point to the same public symbol IDs. The sprite now keeps `<defs>` inside each symbol and rewrites internal IDs by default. Update CSS selectors, DOM queries, or direct fragment references that depend on the old markup. Set `svgstoreOptions.renameDefs` to `false` to preserve source IDs inside icons.

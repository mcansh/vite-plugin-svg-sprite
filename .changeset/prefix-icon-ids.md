---
"@mcansh/vite-plugin-svg-sprite": patch
---

fix: prefix every id and class name in an icon with its symbol id, so `stroke`, `clip-path`, `mask`, `filter` and `style` references keep working and icons no longer share ids or `<style>` classes. svgstore's `renameDefs` is now always turned off.

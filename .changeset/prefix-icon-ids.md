---
"@mcansh/vite-plugin-svg-sprite": patch
---

fix: rename every id and class name in an icon to `<symbol id>__<name>` and update the references to them, so `stroke`, `clip-path`, `mask`, `filter`, `style` and `aria-labelledby` references and `<style>` selectors keep working, and icons no longer share ids or `<style>` classes. svgstore's `renameDefs` is now always turned off.

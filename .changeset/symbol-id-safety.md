---
"@mcansh/vite-plugin-svg-sprite": patch
---

Escape generated icon modules so file names can contain quotes, copy `[name]` literally so `$` patterns stay, and warn when two files share a symbol id.

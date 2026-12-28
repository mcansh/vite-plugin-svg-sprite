---
"@mcansh/vite-plugin-svg-sprite": patch
---

Streamed inline sprite injection finds </body> in the original HTML, so a character such as İ before that tag does not move the insertion.

---
"@mcansh/vite-plugin-svg-sprite": patch
---

fix: reuse a client sprite only when its symbol elements contain the recorded ids, and replace a hashed sprite whose bytes no longer match

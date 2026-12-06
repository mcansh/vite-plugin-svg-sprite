---
"@mcansh/vite-plugin-svg-sprite": patch
---

Speed up dev icon registration and keep older overlapping reads from overwriting the sprite. Reuse the dev sprite response when a retransform leaves its inputs unchanged. Reject client sprite records that assign one symbol ID to multiple paths.

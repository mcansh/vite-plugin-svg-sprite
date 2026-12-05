---
"@mcansh/vite-plugin-svg-sprite": patch
---

Include the final sprite URL in production JavaScript chunk hashes so cached chunks do not point to an old sprite after a rebuild.

Escape quoted sprite asset paths in production builds and preserve the original sprite asset when Vite filters SSR output.

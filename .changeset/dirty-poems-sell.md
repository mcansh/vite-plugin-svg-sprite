---
"@mcansh/vite-plugin-svg-sprite": patch
---

Fix SVG imports through Vite's `import.meta.glob`. Eager imports return sprite symbol URLs, and lazy loaders resolve to them. Include the generated sprite in the build manifest when `build.manifest` is enabled.

---
"@mcansh/vite-plugin-svg-sprite": patch
---

Cache the dev sprite until an icon is added, edited, or deleted. The response sends an ETag, and a matching If-None-Match returns 304. Deleting an icon removes it from the dev sprite.

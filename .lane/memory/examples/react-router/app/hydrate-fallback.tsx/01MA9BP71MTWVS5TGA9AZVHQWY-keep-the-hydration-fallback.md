---
id: 01MA9BP71MTWVS5TGA9AZVHQWY
anchor: '@file'
created: 2026-12-20T09:14:25Z
norm: '1'
---

Keep the hydration fallback in a separate module: inline JSX shared with the route component prevents React Router from splitting HydrateFallback in dev when splitRouteModules is enforce.

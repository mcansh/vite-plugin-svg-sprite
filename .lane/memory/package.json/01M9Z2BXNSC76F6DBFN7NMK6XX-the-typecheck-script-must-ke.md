---
id: 01M9Z2BXNSC76F6DBFN7NMK6XX
anchor: '@file'
created: 2026-12-16T09:19:06Z
norm: '1'
---

The typecheck script must keep tsc -p scripts/tsconfig.json. scripts/ is not a workspace package, so pnpm -r run typecheck never runs it.

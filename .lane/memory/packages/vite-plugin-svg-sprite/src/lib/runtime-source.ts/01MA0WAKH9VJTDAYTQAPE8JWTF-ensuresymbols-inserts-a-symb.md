---
id: 01MA0WAKH9VJTDAYTQAPE8JWTF
anchor: const runtimeSource
created: 2026-12-17T02:12:01Z
norm: '1'
---

ensureSymbols inserts a symbol only when that id is not already inside the sprite. HMR updates go through replaceSymbol so a later ensureSymbols does not clobber them.

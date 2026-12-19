---
id: 01MA0WACKJGWPFYXYBX8NHXSZS
anchor: function installManifestReader
created: 2026-12-17T02:11:54Z
norm: '1'
---

Key the dev manifest reader by Vite root. One process-global function is overwritten when tests run Vite servers in parallel. Do not gate the dev reader on import.meta.env.DEV, because a production NODE_ENV in the same process makes that flag false.

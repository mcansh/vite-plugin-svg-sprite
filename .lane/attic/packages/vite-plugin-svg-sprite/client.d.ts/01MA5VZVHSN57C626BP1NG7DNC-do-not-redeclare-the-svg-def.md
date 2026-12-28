---
id: 01MA5VZVHSN57C626BP1NG7DNC
anchor: export let symbolId
created: 2026-12-19T00:42:21Z
norm: '1'
---

Do not redeclare the SVG default export. vite/client already declares it, and a second default fails typecheck when skipLibCheck is false. The runtime default export stays href.

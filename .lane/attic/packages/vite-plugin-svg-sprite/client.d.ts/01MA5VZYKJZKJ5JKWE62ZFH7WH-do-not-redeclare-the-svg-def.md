---
id: 01MA5VZYKJZKJ5JKWE62ZFH7WH
anchor: let symbolId
created: 2026-12-19T00:42:24Z
norm: '1'
---

Do not redeclare the SVG default export. vite/client already declares it, and a second default fails typecheck when skipLibCheck is false. The runtime default export stays href.

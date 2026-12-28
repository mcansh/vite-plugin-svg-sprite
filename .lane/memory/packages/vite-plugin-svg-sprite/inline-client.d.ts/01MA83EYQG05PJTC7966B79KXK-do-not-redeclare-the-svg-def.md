---
id: 01MA83EYQG05PJTC7966B79KXK
anchor: let symbolId
created: 2026-12-19T21:31:24Z
norm: '1'
---

Do not redeclare the SVG default export. vite/client already declares it, and a second default fails typecheck when skipLibCheck is false. The runtime default export stays href.

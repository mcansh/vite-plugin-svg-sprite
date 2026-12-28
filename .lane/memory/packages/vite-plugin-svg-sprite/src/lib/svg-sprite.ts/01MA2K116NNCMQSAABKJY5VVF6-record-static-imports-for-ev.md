---
id: 01MA2K116NNCMQSAABKJY5VVF6
anchor: function rememberStaticImports
created: 2026-12-17T18:07:59Z
norm: '1'
supersedes: 01MA24Z8RAADKS9C2RTT89QGH9
---

Record static imports for every dev consumer after Vite expands import.meta.glob. index.html inlines the client graph. Eager glob edges are static imports; lazy glob edges stay out of the parent closure.

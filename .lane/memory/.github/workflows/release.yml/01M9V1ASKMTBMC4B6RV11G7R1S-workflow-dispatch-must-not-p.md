---
id: 01M9V1ASKMTBMC4B6RV11G7R1S
anchor: '@file'
created: 2026-12-14T19:44:03Z
norm: '1'
---

workflow_dispatch must not publish to npm. The release job and the push comment job run only on push, and the comment job still requires a successful release job whose published output is true.

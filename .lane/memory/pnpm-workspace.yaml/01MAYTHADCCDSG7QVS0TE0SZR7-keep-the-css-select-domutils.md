---
id: 01MAYTHADCCDSG7QVS0TE0SZR7
anchor: '@file'
created: 2026-12-28T17:17:57Z
norm: '1'
---

Keep the css-select>domutils override at ^4.1.0 until css-select 6 or svgo 4.1.0 declares a patched domutils. css-select 6 still loads with domutils 4 because this workspace loads svgo through its import entry, and svgo passes its own css-select adapter. Do not replace this override by bumping css-select to 7.

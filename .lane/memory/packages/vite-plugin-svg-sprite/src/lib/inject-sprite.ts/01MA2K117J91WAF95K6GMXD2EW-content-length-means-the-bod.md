---
id: 01MA2K117J91WAF95K6GMXD2EW
anchor: function injectInlineSpriteResponse
created: 2026-12-17T18:07:59Z
norm: '1'
---

content-length means the body is complete, so inject after the opening body tag. Without it, flush complete chunks and write the sprite immediately before the closing body tag. Drop content-length when the body changes.

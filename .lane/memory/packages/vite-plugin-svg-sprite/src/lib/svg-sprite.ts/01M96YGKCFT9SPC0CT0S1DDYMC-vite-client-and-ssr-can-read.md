---
id: 01M96YGKCFT9SPC0CT0S1DDYMC
anchor: function readDevIcon
created: 2026-12-07T00:29:59Z
norm: '1'
sig: da3484ed0c93c330
body_hash: a45eacac05d372b8
raw_hash: b6534c4662c2bd91
vouched: 2026-12-17T14:02:12Z
lines: 338-375
supersedes: 01M95W2V51NG1NQ7WXGDGDBYKS
---

Vite client and SSR can read the same icon concurrently. Advance the published sequence on success so an unfinished or failed newer read cannot hide an available icon. Unlink invalidates the entire read generation.

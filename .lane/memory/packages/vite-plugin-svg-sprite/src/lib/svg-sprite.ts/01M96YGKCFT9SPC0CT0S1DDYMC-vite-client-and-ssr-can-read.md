---
id: 01M96YGKCFT9SPC0CT0S1DDYMC
anchor: function readDevIcon
created: 2026-12-07T00:29:59Z
norm: '1'
sig: da3484ed0c93c330
body_hash: 52781fb7f7917a19
raw_hash: 127fd0c193c749eb
lines: 338-375
supersedes: 01M95W2V51NG1NQ7WXGDGDBYKS
---

Vite client and SSR can read the same icon concurrently. Advance the published sequence on success so an unfinished or failed newer read cannot hide an available icon. Unlink invalidates the entire read generation.

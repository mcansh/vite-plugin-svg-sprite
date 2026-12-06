---
id: 01M95W2V51NG1NQ7WXGDGDBYKS
anchor: function readDevIcon
created: 2026-12-06T14:28:17Z
norm: '1'
supersedes: 01M94EN49NZD6J7REKECARCQCY
---

Vite client and SSR can read the same icon concurrently. Advance the published sequence on success so an unfinished or failed newer read cannot hide an available icon. Unlink invalidates the entire read generation.

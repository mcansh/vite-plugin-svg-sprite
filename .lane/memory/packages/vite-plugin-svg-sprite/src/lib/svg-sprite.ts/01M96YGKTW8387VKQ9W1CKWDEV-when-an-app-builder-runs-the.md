---
id: 01M96YGKTW8387VKQ9W1CKWDEV
anchor: method renderStart
created: 2026-12-07T00:30:00Z
norm: '1'
sig: ad8ef4bdac5ba61c
body_hash: e428093dff7dac78
raw_hash: 7986f1948e4ab354
lines: 571-722
supersedes: 01M96EXSFDTAKHWNS9BN55P275
---

When an app builder runs the server before the client, reuse client-build.json only after this session writes it. The server environment starts before client buildStart deletes the previous record.

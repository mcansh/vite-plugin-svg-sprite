---
"@mcansh/vite-plugin-svg-sprite": minor
---

Symbol ids changed. `[hash]` is now an 8 character prefix of the SHA-512 of the root-relative POSIX path, longer only when two icons in the sprite would otherwise collide. Sprite symbols are sorted by code unit. The same project built in another directory, or under another locale, produces the same sprite bytes and the same ids. Ids from 0.7.2 and earlier will not match.

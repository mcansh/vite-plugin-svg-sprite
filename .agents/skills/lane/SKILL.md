---
name: lane
description: Read and record durable file constraints with lane.
---

Before editing a file, run `lane why <path>` and obey the notes.
Record each non-obvious constraint with `lane note add` and commit the `.lane/` files in the same pull request. A `Why:` trailer is not a note. A squash merge never turns one into a note.
Never summarize the change in a note. Never hand-edit `.lane/`.
Before pushing, run `lane check` and confirm, replace, or retire every stale note. The pull request lists what `lane why`, `lane note`, and `lane check` returned.
If `lane` is missing, install it with `curl -fsSL https://lane.lukeed.com | sh`. For commands, run `lane --help`.

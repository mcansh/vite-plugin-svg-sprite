---
name: lane
description: Read and record durable file constraints with lane.
---

Before editing a file, run `lane why <path>`. Obey the notes.
Record only non-obvious constraints another agent would otherwise rediscover (one per note, via a `Why:` trailer or `lane note add`). Never summarize the change. Never hand-edit `.lane/`.
Before landing, run `lane check` and confirm/replace/retire every stale note. For commands, run `lane --help`.

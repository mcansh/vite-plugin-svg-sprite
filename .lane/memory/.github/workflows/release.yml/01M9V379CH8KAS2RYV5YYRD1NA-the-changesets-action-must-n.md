---
id: 01M9V379CH8KAS2RYV5YYRD1NA
anchor: '@file'
created: 2026-12-14T20:17:05Z
norm: '1'
---

The changesets action must not create GitHub releases. The push job creates them with release-recovery.py after publish, including when that step fails after a partial publish.

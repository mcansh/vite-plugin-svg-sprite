---
"@mcansh/vite-plugin-svg-sprite": patch
---

Ignore a client sprite record from an earlier build when an app builder runs the server environment before the client. A rebuild then points server sprite URLs at the sprite file the client build emits. React Router builds the client environment first inside the app builder and still reuses the record written in that process.

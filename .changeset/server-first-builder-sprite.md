---
"@mcansh/vite-plugin-svg-sprite": patch
---

Ignore client sprite records from earlier builds when a Vite app builder runs the server environment first. Publish the server sprite in the client output so SSR URLs work even when the server and client import different SVGs. React Router 8 builds the client first and can reuse that build's record. Standalone SSR builds can also reuse a valid client record when the config includes builder options.

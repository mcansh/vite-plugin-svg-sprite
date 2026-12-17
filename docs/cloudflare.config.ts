import { defineConfig } from "cf/config"

import * as entrypoint from "./app/entry.server.ts" with { type: "cf-worker" }

export default defineConfig({
  worker: {
    name: "vite-plugin-inline-svg-sprite",
    compatibilityDate: "2026-12-05",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
  },
})

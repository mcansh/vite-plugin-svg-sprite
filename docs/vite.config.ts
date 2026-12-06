import { cloudflare } from "@cloudflare/vite-plugin"
import { remix } from "pitlane/vite-plugin-remix"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    remix({ serverEntry: "app/entry.server.ts", clientEntry: false, serverHandler: false }),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
  ],
})

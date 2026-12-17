import { svgSprite } from "@mcansh/vite-plugin-inline-svg-sprite"
import { nitro } from "nitro/vite"
import { remix } from "pitlane/vite-plugin-remix"
import { defineConfig } from "vite"
import devtoolsJson from "vite-plugin-devtools-json"

export default defineConfig({
  // Nitro must prepare the output directory before Pitlane writes client assets.
  plugins: [
    nitro(),
    remix({ serverHandler: false }),
    devtoolsJson(),
    svgSprite({ mode: "inline" }),
  ],
  server: { port: 44100 },
  css: { transformer: "lightningcss" },
})

import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { vitePlugin as remix } from "@remix-run/dev"
import { installGlobals } from "@remix-run/node"
import { defineConfig } from "vite"
import inspect from "vite-plugin-inspect"

installGlobals()

export default defineConfig({
  plugins: [
    remix(),
    svgSprite({
      logging: true,
      spriteOutputName: "mysvgsprite.svg",
    }),
    inspect(),
  ],
})

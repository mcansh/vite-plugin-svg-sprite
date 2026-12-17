import { svgSprite } from "@mcansh/vite-plugin-inline-svg-sprite"
import { reactRouter } from "@react-router/dev/vite"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, searchForWorkspaceRoot } from "vite"
import inspect from "vite-plugin-inspect"

export default defineConfig({
  build: {
    outDir: "build",
    minify: false,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [tailwindcss(), reactRouter(), svgSprite({ mode: "inline" }), inspect()],
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd()), "node_modules"],
    },
  },
})

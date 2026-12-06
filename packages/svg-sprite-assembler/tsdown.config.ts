import { defineConfig } from "tsdown"

export default defineConfig({
  entry: [
    "./src/index.ts",
    "./src/sprite-animation.ts",
    "./src/sprite-options.ts",
    "./src/sprite-style-fallback.ts",
  ],
  format: "esm",
  fixedExtension: false,
  clean: true,
  dts: { tsconfig: "./tsconfig.json" },
  outDir: "dist",
  tsconfig: "tsconfig.json",
  attw: true,
  publint: true,
  exports: {
    devExports: true,
    customExports(exports, { isPublish }) {
      if (!isPublish) return exports

      return Object.fromEntries(
        Object.entries(exports).map(([subpath, target]) => [
          subpath,
          typeof target === "string" && target.endsWith(".js") ? { import: target } : target,
        ]),
      )
    },
  },
})

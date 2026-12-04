import { defineConfig } from "tsdown"

export default defineConfig({
  entry: [
    "./src/index.ts",
    "./src/sprite-animation.ts",
    "./src/sprite-options.ts",
    "./src/sprite-style-fallback.ts",
  ],
  format: ["cjs", "esm"],
  fixedExtension: false,
  clean: true,
  dts: { tsconfig: "./tsconfig.json" },
  outDir: "dist",
  tsconfig: "tsconfig.json",
  attw: true,
  publint: true,
  exports: {
    enabled: true,
    customExports(exports) {
      return {
        ...exports,
        ".": { "sprite-source": "./src/index.ts", ...exports["."] },
      }
    },
  },
})

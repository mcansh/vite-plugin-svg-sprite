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
  nodeProtocol: true,
  failOnWarn: true,
  suppressWarnings: ["The `tsgo` generator on TypeScript 7.0 is deprecated"],
  platform: "node",
  tsconfig: "tsconfig.json",
  attw: true,
  publint: true,
  exports: {
    devExports: true,
  },
})

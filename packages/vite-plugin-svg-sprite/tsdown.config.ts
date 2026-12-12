import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["./src/index.ts"],
  format: "esm",
  unbundle: true,
  fixedExtension: false,
  clean: true,
  dts: { tsconfig: "./tsconfig.build.json" },
  deps: { alwaysBundle: ["@mcansh/svg-sprite-assembler"] },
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
    customExports(exports) {
      return {
        ...exports,
        "./client": {
          types: "./client.d.ts",
        },
      }
    },
  },
})

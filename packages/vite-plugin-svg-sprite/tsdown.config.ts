import { defineConfig } from "tsdown"

export default defineConfig({
  entry: {
    index: "./src/index.ts",
    "lib/sprite-html": "./src/lib/sprite-html.ts",
    "lib/inject-sprite": "./src/lib/inject-sprite.ts",
    "lib/route-sheet-manifest": "./src/lib/route-sheet-manifest.ts",
  },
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
    exclude: ["lib/sprite-html", "lib/inject-sprite", "lib/route-sheet-manifest"],
    customExports(exports) {
      return {
        ...exports,
        "./client": {
          types: "./client.d.ts",
        },
        "./inline/client": {
          types: "./inline-client.d.ts",
        },
        "./sheet/client": {
          types: "./sheet-client.d.ts",
        },
      }
    },
  },
})

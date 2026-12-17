import { defineConfig } from "tsdown"

export default defineConfig({
  entry: {
    index: "./src/index.ts",
    inline: "./src/inline.ts",
    "lib/sprite-html": "./src/lib/sprite-html.ts",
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
    exclude: ["lib/sprite-html"],
    customExports(exports) {
      return {
        ...exports,
        "./client": {
          types: "./client.d.ts",
        },
        "./sheet/client": {
          types: "./sheet-client.d.ts",
        },
      }
    },
  },
})

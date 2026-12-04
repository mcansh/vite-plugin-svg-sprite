import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["cjs", "esm"],
  fixedExtension: false,
  clean: true,
  dts: { tsconfig: "./tsconfig.build.json" },
  deps: { alwaysBundle: ["@mcansh/svg-sprite-assembler"] },
  outDir: "dist",
  tsconfig: "tsconfig.json",
  attw: true,
  publint: true,
  exports: {
    enabled: true,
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

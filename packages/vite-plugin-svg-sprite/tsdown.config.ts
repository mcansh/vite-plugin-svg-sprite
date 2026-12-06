import { defineConfig } from "tsdown"

export default defineConfig({
  entry: ["./src/index.ts"],
  format: "esm",
  fixedExtension: false,
  clean: true,
  dts: { tsconfig: "./tsconfig.build.json" },
  outDir: "dist",
  nodeProtocol: true,
  failOnWarn: true,
  platform: "node",
  tsconfig: "tsconfig.json",
  attw: true,
  publint: true,
  exports: {
    devExports: true,
  },
})

declare module "svgstore" {
  // oxlint-disable-next-line typescript/consistent-type-imports -- A top-level import would turn this declaration into a module augmentation.
  function svgstore(options?: import("./svgstore-options.ts").SVGStoreOptions): {
    add(id: string, file: string): void
    toString(): string
  }

  export default svgstore
}

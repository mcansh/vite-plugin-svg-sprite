export type SVGStoreOptions = {
  /**
   * Remove style attributes from SVG definitions, or a list of attributes to remove.
   *
   * @default false
   */
  cleanDefs?: boolean | string[]
  /**
   * Remove style attributes from SVG objects, or a list of attributes to remove.
   *
   * @default false
   */
  cleanSymbols?: boolean | string[]
  /**
   * A map of attributes to set on the root <svg> element. If you set an attribute's value to null, you remove that attribute. Values may be functions like jQuery.
   *
   * @default false
   */
  svgAttrs?: boolean | { [key: string]: string }
  /**
   * A map of attributes to set on each <symbol> element. If you set an attribute's value to null, you remove that attribute. Values may be functions like jQuery.
   */
  symbolAttrs?: boolean | { [key: string]: string }
  /**
   * Attributes to have svgstore attempt to copy to the newly created <symbol> tag from it's source <svg> tag. The viewBox, aria-labelledby, and role attributes are always copied.
   *
   * @default false
   */
  copyAttrs?: boolean | string[]
  /**
   * Rename defs content ids to make them inherit files' names so that it would help to avoid defs with same ids in the output file.
   *
   * @default false
   */
  renameDefs?: boolean
}

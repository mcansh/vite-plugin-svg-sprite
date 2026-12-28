type AttributeValue = string | null | ((previous: string | undefined) => string | null | undefined)

export type SpriteOptions = {
  /**
   * Remove style attributes from SVG definitions, or a list of attributes to remove.
   *
   * @default false
   */
  cleanDefs?: boolean | string[]
  /**
   * Remove style attributes from symbol contents outside definitions, or a list of attributes to remove.
   *
   * @default false
   */
  cleanSymbols?: boolean | string[]
  /**
   * A map of attributes to set on the root <svg> element. If you set an attribute's value to null, you remove that attribute. Values may also be functions receiving the previous attribute value.
   *
   * @default false
   */
  svgAttrs?: boolean | Record<string, AttributeValue>
  /**
   * A map of attributes to set on each <symbol> element. If you set an attribute's value to null, you remove that attribute. Values may also be functions receiving the previous attribute value.
   */
  symbolAttrs?: boolean | Record<string, AttributeValue>
  /**
   * Attributes to copy to the <symbol> from its source <svg>. The viewBox, role, style, and ARIA ID references are always copied.
   *
   * @default false
   */
  copyAttrs?: boolean | string[]
  /**
   * Namespace each icon's local IDs and update references to them.
   *
   * @default true
   */
  renameDefs?: boolean
  /**
   * Prefix each icon's generated local IDs with a hash of its symbol id.
   * Local IDs then stay unique when a symbol is inserted into a document that
   * already holds symbols from another render of the same icon.
   *
   * @default false
   */
  isolateLocalIds?: boolean
}

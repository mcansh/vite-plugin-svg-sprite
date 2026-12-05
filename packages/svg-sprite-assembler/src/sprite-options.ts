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
   * A map of attributes to set on the root <svg> element. If you set an attribute's value to null, you remove that attribute. Values may be functions like jQuery.
   *
   * @default false
   */
  svgAttrs?: boolean | Record<string, AttributeValue>
  /**
   * A map of attributes to set on each <symbol> element. If you set an attribute's value to null, you remove that attribute. Values may be functions like jQuery.
   */
  symbolAttrs?: boolean | Record<string, AttributeValue>
  /**
   * Attributes to copy to the <symbol> from its source <svg>. The viewBox, role, style, and ARIA ID references are always copied.
   *
   * @default false
   */
  copyAttrs?: boolean | string[]
  /**
   * Prefix each icon's local ids and class names with its symbol id and update references to them.
   * `false` keeps the original ids and class names.
   *
   * @default true
   */
  renameDefs?: boolean
}

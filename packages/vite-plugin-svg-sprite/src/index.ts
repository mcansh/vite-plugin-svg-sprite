import type { Plugin } from "vite"

import { svgSprite as createSheetSprite } from "./lib/external-sprite.ts"
import type { Config, Config as SheetSpriteOptions } from "./lib/external-sprite.ts"
import { inlineSvgSprite } from "./lib/svg-sprite.ts"
import type { InlineSvgSpriteOptions } from "./lib/svg-sprite.ts"

export { DEFAULT_COPY_ATTRS } from "./lib/default-copy-attrs.ts"

export type { Config, SheetSpriteOptions, InlineSvgSpriteOptions }

export type SvgSpriteOptions =
  | (Config & { mode?: "sheet" })
  | (InlineSvgSpriteOptions & { mode: "inline" })

export function svgSprite(options?: SvgSpriteOptions): Plugin[] {
  if (options?.mode === "inline") {
    let { mode, ...inlineOptions } = options

    void mode

    return inlineSvgSprite(inlineOptions)
  }

  if (options && "mode" in options) {
    let { mode, ...sheetOptions } = options

    void mode

    return createSheetSprite(sheetOptions)
  }

  return createSheetSprite(options)
}

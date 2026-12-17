import type { Plugin } from "vite"

import { svgSprite as createSheetSprite } from "./lib/external-sprite.ts"
import type { Config, Config as SheetSpriteOptions } from "./lib/external-sprite.ts"
import { routeSheetSprite } from "./lib/route-sheet-sprite.ts"
import type { RouteSheetSpriteOptions } from "./lib/route-sheet-sprite.ts"
import { inlineSvgSprite } from "./lib/svg-sprite.ts"
import type { InlineSvgSpriteOptions } from "./lib/svg-sprite.ts"

export { DEFAULT_COPY_ATTRS } from "./lib/default-copy-attrs.ts"

export type { Config, SheetSpriteOptions, InlineSvgSpriteOptions, RouteSheetSpriteOptions }

export type SvgSpriteOptions =
  | (Config & { mode?: "sheet" })
  | (InlineSvgSpriteOptions & { mode: "inline" })
  | (RouteSheetSpriteOptions & { mode: "route-sheet" })

export function svgSprite(options?: SvgSpriteOptions): Plugin[] {
  if (options?.mode === "inline") {
    let { mode, ...inlineOptions } = options

    void mode

    return inlineSvgSprite(inlineOptions)
  }

  if (options?.mode === "route-sheet") {
    let { mode, ...routeOptions } = options

    void mode

    return routeSheetSprite(routeOptions)
  }

  if (options && "mode" in options) {
    let { mode, ...sheetOptions } = options

    void mode

    return createSheetSprite(sheetOptions)
  }

  return createSheetSprite(options)
}

import type { Plugin } from "vite"

import type { Config } from "./external-sprite.ts"
import { externalSvgSprite as createSheetSprite } from "./external-sprite.ts"
import type { RouteSheetSpriteOptions } from "./route-sheet-sprite.ts"
import { routeSheetSprite } from "./route-sheet-sprite.ts"
import type { InlineSvgSpriteOptions } from "./svg-sprite.ts"
import { inlineSvgSprite } from "./svg-sprite.ts"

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

import type { SpriteOptions } from "@mcansh/svg-sprite-assembler"

import { DEFAULT_COPY_ATTRS } from "./default-copy-attrs.ts"

export function resolveSpriteOptions(overrides?: SpriteOptions): SpriteOptions {
  return {
    copyAttrs: DEFAULT_COPY_ATTRS,
    ...overrides,
  }
}

export function assertIndependentSymbolOptions(pluginName: string, options: SpriteOptions) {
  if (typeof options.svgAttrs === "object" && Object.keys(options.svgAttrs).length) {
    throw new Error(`[${pluginName}] svgAttrs cannot be applied to independently loaded symbols`)
  }

  if (typeof options.symbolAttrs === "object" && options.symbolAttrs.id !== undefined) {
    throw new Error(`[${pluginName}] set the symbolId option instead of symbolAttrs.id`)
  }
}

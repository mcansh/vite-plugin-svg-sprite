import {
  injectInlineSpriteResponse,
  inlineSvgSpriteMiddleware as createInlineSvgSpriteMiddleware,
} from "../../packages/vite-plugin-svg-sprite/src/lib/inject-sprite.ts"
import type { InlineSpriteManifest } from "../../packages/vite-plugin-svg-sprite/src/lib/sprite-html.ts"

const manifest: InlineSpriteManifest = {
  symbols: new Proxy(
    {},
    {
      get(_target, property) {
        if (typeof property !== "string") return

        return `<symbol id="${property.replaceAll('"', "")}"></symbol>`
      },
    },
  ),
  moduleSymbols: {},
  staticImports: {},
}

export function renderInlineSprite() {
  return ""
}

export function injectInlineSprite(response: Response) {
  return injectInlineSpriteResponse(response, manifest)
}

export function inlineSvgSpriteMiddleware() {
  return createInlineSvgSpriteMiddleware(injectInlineSprite)
}

# @mcansh/svg-sprite-assembler

Build an SVG sprite from SVG strings. Each input becomes a symbol with the ID you supply.

## Install

The assembler requires Node.js 22.12.0 or newer and ships as an ES module. Node.js can load the same build with `import` or `require()`.

```sh
npm install @mcansh/svg-sprite-assembler
```

## Build a sprite

```js
import { renderSprite } from "@mcansh/svg-sprite-assembler"

const sprite = renderSprite([
  ["square", '<svg viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>'],
])
```

Write the returned string to `sprite.svg` and reference the symbol with
`<svg><use href="/sprite.svg#square"></use></svg>`. TypeScript consumers can
import `SpriteOptions` from the same package. The second argument is optional and defaults to `{}`.

Create a cache with `new SpriteRenderCache()` and pass it as the third argument to reuse prepared symbols across calls. Each icon's preparation uses its source and the current `cleanDefs`, `cleanSymbols`, and `copyAttrs` options. If a callback changes those options, the change applies to the remaining icons in the render. Each render applies the current `svgAttrs` and `symbolAttrs`, including callbacks, and optimizes the sprite with those resolved attributes. The result matches a call without the cache.

Use `symbolIdsInSprite(svg)` to read an existing sprite. It returns a `Set<string>` of non-empty `<symbol>` IDs with XML escapes decoded. Malformed SVG returns an empty set.

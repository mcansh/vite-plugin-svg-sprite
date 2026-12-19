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

The returned string is an SVG document of `<symbol>` elements. Reference one with
`<svg><use href="#square"></use></svg>` after the symbol is in the document, or with
an external sprite URL when you serve the file yourself. TypeScript consumers can
import `SpriteOptions` from the same package. The second argument is optional and defaults to `{}`.

Set `isolateLocalIds: true` when a symbol may later be inserted into a document that already
holds symbols from another `renderSprite` call. Generated local ids are then prefixed with a
hash of the symbol id, so they stay unique across those renders. The default is `false`.

Create a cache with `new SpriteRenderCache()` and pass it as the third argument to reuse prepared symbols across calls. Each icon's preparation uses its source and the current `cleanDefs`, `cleanSymbols`, and `copyAttrs` options. If a callback changes those options, the change applies to the remaining icons in the render. Each render applies the current `svgAttrs` and `symbolAttrs`, including callbacks, and optimizes the sprite with those resolved attributes. The result matches a call without the cache.

Use `symbolIdsInSprite(svg)` to read an existing sprite. It returns a `Set<string>` of non-empty `<symbol>` IDs with XML escapes decoded. Malformed SVG returns an empty set.

`renderSymbolMarkup(id, source, options)` returns one `<symbol>` string. The inline plugin uses it so each icon can be optimized and inserted on its own. A shared sprite file still uses `renderSprite` so filters defined in one symbol stay visible to the others.

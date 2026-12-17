import assert from "node:assert/strict"
import { test } from "node:test"

import { renderSprite } from "@mcansh/svg-sprite-assembler"

import {
  extractSymbols,
  INLINE_SPRITE_STYLE,
  renderInlineSpriteFromManifest,
  symbolsForModules,
} from "./sprite-html.ts"
import type { InlineSpriteManifest } from "./sprite-html.ts"

const icon = (pathData: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="${pathData}"/></svg>`

function manifest(): InlineSpriteManifest {
  let rendered = renderSprite(
    [
      ["icon-a", icon("M1 0h1v1z")],
      ["icon-b", icon("M2 0h1v1z")],
      ["icon-c", icon("M3 0h1v1z")],
      ["icon-shared", icon("M4 0h1v1z")],
    ],
    { isolateLocalIds: true },
  )

  let extracted = extractSymbols(rendered)

  return {
    symbols: Object.fromEntries(extracted),
    moduleSymbols: {
      "a.svg": "icon-a",
      "b.svg": "icon-b",
      "c.svg": "icon-c",
      "shared.svg": "icon-shared",
    },
    staticImports: {
      "home.js": ["a.svg", "shared.svg"],
      "about.js": ["b.svg", "shared.svg"],
      "lazy.js": ["c.svg"],
      "entry.js": ["home.js"],
    },
  }
}

test("a route receives its static symbols and not a sibling route or a lazy import", () => {
  let sprite = manifest()
  let home = symbolsForModules(sprite, ["home.js"]).map((symbol) => symbol.id)
  let about = symbolsForModules(sprite, ["about.js"]).map((symbol) => symbol.id)
  let entry = symbolsForModules(sprite, ["entry.js"]).map((symbol) => symbol.id)

  assert.deepEqual(home, ["icon-a", "icon-shared"])
  assert.deepEqual(about, ["icon-b", "icon-shared"])
  assert.deepEqual(entry, ["icon-a", "icon-shared"])
  assert.deepEqual(
    symbolsForModules(sprite, ["lazy.js"]).map((symbol) => symbol.id),
    ["icon-c"],
  )
})

test("absolute and file URL route ids resolve to the same symbols", () => {
  let sprite = manifest()

  let nested: InlineSpriteManifest = {
    ...sprite,
    staticImports: { "routes/gallery.js": ["a.svg"] },
  }

  let fromRelative = symbolsForModules(nested, ["routes/gallery.js"]).map((symbol) => symbol.id)

  let ids = symbolsForModules(nested, [
    "/app/routes/gallery.js",
    "file:///app/routes/gallery.js",
  ]).map((symbol) => symbol.id)

  assert.deepEqual(fromRelative, ["icon-a"])
  assert.deepEqual(ids, ["icon-a"])
})

test("inline sprite html hides the sprite without display none and dedupes ids", () => {
  let sprite = manifest()
  let html = renderInlineSpriteFromManifest(sprite, ["home.js", "home.js"])

  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /aria-hidden="true"/)
  assert.match(html, new RegExp(INLINE_SPRITE_STYLE.replaceAll(";", "\\;")))
  assert.doesNotMatch(html, /display:\s*none/)
  assert.equal(html.split('id="icon-shared"').length - 1, 1)
  assert.equal(renderInlineSpriteFromManifest(sprite, ["missing.js"]), "")
})

test("extractSymbols keeps each symbol's markup from a rendered sprite", () => {
  let rendered = renderSprite([["icon-a", icon("M1 0h1v1z")]], { isolateLocalIds: true })
  let symbols = extractSymbols(rendered)

  assert.equal(symbols.size, 1)
  assert.match(symbols.get("icon-a") ?? "", /<symbol id="icon-a"/)
  assert.match(symbols.get("icon-a") ?? "", /M1 0h1v1z/)
})

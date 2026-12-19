import assert from "node:assert/strict"
import { test } from "node:test"

import type { InlineSpriteManifest } from "./sprite-html.ts"
import {
  INLINE_SPRITE_STYLE,
  renderInlineSpriteFromManifest,
  renderInlineSpriteHtml,
  symbolsForModules,
} from "./sprite-html.ts"

function manifest(): InlineSpriteManifest {
  return {
    symbols: {
      "icon-a": '<symbol id="icon-a"/>',
      "icon-b": '<symbol id="icon-b"/>',
      "icon-c": '<symbol id="icon-c"/>',
      "icon-shared": '<symbol id="icon-shared"/>',
    },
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

test("inline sprite html orders symbols by id", () => {
  let html = renderInlineSpriteHtml([
    { id: "icon-b", markup: '<symbol id="icon-b"/>' },
    { id: "icon-a", markup: '<symbol id="icon-a"/>' },
    { id: "icon-c", markup: '<symbol id="icon-c"/>' },
  ])

  assert.ok(html.indexOf('id="icon-a"') < html.indexOf('id="icon-b"'))
  assert.ok(html.indexOf('id="icon-b"') < html.indexOf('id="icon-c"'))
})

test("relative routes match exactly and ambiguous absolute paths select no route", () => {
  let sprite = manifest()

  let nested: InlineSpriteManifest = {
    ...sprite,
    staticImports: { ...sprite.staticImports, "admin/home.js": ["b.svg"] },
  }

  assert.deepEqual(
    symbolsForModules(nested, ["home.js"]).map((symbol) => symbol.id),
    ["icon-a", "icon-shared"],
  )
  assert.deepEqual(
    symbolsForModules(nested, ["admin/home.js"]).map((symbol) => symbol.id),
    ["icon-b"],
  )
  assert.deepEqual(symbolsForModules(nested, ["file:///app/admin/home.js"]), [])
})

test("sprite html sorts symbol ids in both directions", () => {
  let sprite: InlineSpriteManifest = {
    symbols: {
      "icon-z": '<symbol id="icon-z"/>',
      "icon-a": '<symbol id="icon-a"/>',
    },
    moduleSymbols: {
      "z.svg": "icon-z",
      "a.svg": "icon-a",
    },
    staticImports: {
      "home.js": ["z.svg", "a.svg"],
    },
  }

  let html = renderInlineSpriteFromManifest(sprite, ["home.js"])

  assert.ok(html.indexOf('id="icon-a"') < html.indexOf('id="icon-z"'))
})

test("a cyclic import graph still collects each reachable symbol once", () => {
  let sprite: InlineSpriteManifest = {
    symbols: {
      "icon-a": '<symbol id="icon-a"/>',
      "icon-b": '<symbol id="icon-b"/>',
    },
    moduleSymbols: {
      "a.svg": "icon-a",
      "b.svg": "icon-b",
    },
    staticImports: {
      "home.js": ["loop.js", "a.svg"],
      "loop.js": ["home.js", "b.svg"],
    },
  }

  assert.deepEqual(
    symbolsForModules(sprite, ["home.js", "home.js"]).map((symbol) => symbol.id),
    ["icon-a", "icon-b"],
  )
})

import assert from "node:assert/strict"
import { test } from "node:test"

import { routeSpriteUrlForManifest, sheetsFromGraph } from "./route-sheet-manifest.ts"

function graph(imports: Record<string, string[]>, icons: Record<string, string[]>) {
  return sheetsFromGraph(new Map(Object.entries(imports)), new Map(Object.entries(icons)))
}

test("a route owns its direct icons and a private component's icons", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["private.js"],
      "private.js": [],
      "about.js": ["widget.js"],
      "widget.js": [],
    },
    {
      "home.js": ["a.svg"],
      "private.js": ["extra.svg"],
      "about.js": ["b.svg"],
      "widget.js": ["shared.svg"],
    },
  )

  assert.equal(scopeByModule.get("private.js"), "home.js")
  assert.equal(scopeByModule.get("widget.js"), "about.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "extra.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg", "shared.svg"])
  assert.equal(iconsByScope.get("widget.js"), undefined)
})

test("a component imported by two routes keeps its own icons", () => {
  let { iconsByScope } = graph(
    {
      "home.js": ["widget.js"],
      "about.js": ["widget.js"],
      "widget.js": [],
    },
    {
      "home.js": ["a.svg"],
      "about.js": ["b.svg"],
      "widget.js": ["shared.svg"],
    },
  )

  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg"])
  assert.deepEqual(iconsByScope.get("widget.js"), ["shared.svg"])
})

test("one server entry that imports every route keeps a sheet per route", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "server.js": ["home.js", "about.js"],
      "home.js": ["private.js"],
      "private.js": [],
      "about.js": ["widget.js"],
      "widget.js": [],
    },
    {
      "home.js": ["a.svg"],
      "private.js": ["extra.svg"],
      "about.js": ["b.svg"],
      "widget.js": ["shared.svg"],
      "\0route-sheet-dynamic:home.js": ["lazy.svg"],
    },
  )

  assert.equal(scopeByModule.get("private.js"), "home.js")
  assert.equal(scopeByModule.get("widget.js"), "about.js")
  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "extra.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg", "shared.svg"])
  assert.deepEqual(iconsByScope.get("\0route-sheet-dynamic:home.js"), ["lazy.svg"])
  assert.equal(iconsByScope.get("server.js"), undefined)
})

test("a dynamic import stays out of the parent sheet", () => {
  let { iconsByScope } = graph(
    {
      "home.js": [],
      "lazy.js": [],
    },
    {
      "home.js": ["a.svg", "shared.svg"],
      "lazy.js": ["c.svg"],
    },
  )

  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "shared.svg"])
  assert.deepEqual(iconsByScope.get("lazy.js"), ["c.svg"])
})

test("routeSpriteUrl resolves one sheet and refuses two different sheets", () => {
  let manifest = {
    moduleUrls: {
      "home.js": "/assets/route-sprite-home.svg",
      "about.js": "/assets/route-sprite-about.svg",
      "widget.js": "/assets/route-sprite-home.svg",
    },
  }

  assert.equal(routeSpriteUrlForManifest(manifest, ["home.js"]), "/assets/route-sprite-home.svg")
  assert.equal(
    routeSpriteUrlForManifest(manifest, ["/tmp/app/home.js"]),
    "/assets/route-sprite-home.svg",
  )
  assert.equal(
    routeSpriteUrlForManifest(manifest, ["home.js", "widget.js"]),
    "/assets/route-sprite-home.svg",
  )
  assert.equal(routeSpriteUrlForManifest(manifest, ["home.js", "about.js"]), "")
  assert.equal(routeSpriteUrlForManifest(manifest, ["missing.js"]), "")
})

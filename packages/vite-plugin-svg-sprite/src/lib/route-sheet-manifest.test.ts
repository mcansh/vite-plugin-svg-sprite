import assert from "node:assert/strict"
import { test } from "node:test"

import { routeSpriteUrlForManifest, sheetsFromGraph } from "./route-sheet-manifest.ts"

function graph(
  imports: Record<string, string[]>,
  icons: Record<string, string[]>,
  dynamicRoots: string[] = [],
) {
  return sheetsFromGraph(
    new Map(Object.entries(imports)),
    new Map(Object.entries(icons)),
    new Set(dynamicRoots),
  )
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

test("a lazy route keeps its private component icons", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "entry.js": [],
      "home.js": ["button.js", "card.js"],
      "button.js": [],
      "card.js": [],
      "about.js": [],
    },
    {
      "button.js": ["button.svg"],
      "card.js": ["card.svg"],
      "about.js": ["about.svg"],
    },
    ["home.js", "about.js"],
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("button.js"), "home.js")
  assert.equal(scopeByModule.get("card.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["button.svg", "card.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["about.svg"])
})

test("a lazy icon module leaves the eager route sheets separate", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "server.js": ["home.js", "about.js"],
      "home.js": [],
      "about.js": [],
      "lazy.js": [],
    },
    {
      "home.js": ["a.svg"],
      "about.js": ["b.svg"],
      "lazy.js": ["c.svg"],
    },
    ["lazy.js"],
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.equal(scopeByModule.get("lazy.js"), "lazy.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg"])
  assert.deepEqual(iconsByScope.get("lazy.js"), ["c.svg"])
  assert.equal(iconsByScope.get("server.js"), undefined)
})

test("two routes under one entry share a component sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "server.js": ["home.js", "about.js"],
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

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.equal(scopeByModule.get("widget.js"), "widget.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg"])
  assert.deepEqual(iconsByScope.get("widget.js"), ["shared.svg"])
})

test("a module that imports itself still assigns a sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["home.js"],
    },
    {
      "home.js": ["a.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
})

test("a parent cycle under one entry still assigns a sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "server.js": ["home.js"],
      "home.js": ["loop.js"],
      "loop.js": ["home.js"],
    },
    {
      "home.js": ["a.svg"],
      "loop.js": ["b.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("loop.js"), "home.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "b.svg"])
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

test("a nested layout keeps a separate sheet for each route", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "app.js": ["layout.js", "other.js"],
      "layout.js": ["home.js", "about.js"],
      "home.js": [],
      "about.js": [],
      "other.js": [],
    },
    {
      "home.js": ["a.svg"],
      "about.js": ["b.svg"],
      "other.js": ["c.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.equal(scopeByModule.get("layout.js"), "layout.js")
  assert.equal(scopeByModule.get("other.js"), "other.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg"])
  assert.deepEqual(iconsByScope.get("other.js"), ["c.svg"])
})

test("a cyclic import graph still assigns a sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "root.js": ["a.js"],
      "a.js": ["b.js"],
      "b.js": ["a.js"],
    },
    {
      "a.js": ["a.svg"],
      "b.js": ["b.svg"],
    },
  )

  assert.equal(scopeByModule.get("a.js"), "a.js")
  assert.equal(scopeByModule.get("b.js"), "a.js")
  assert.deepEqual(iconsByScope.get("a.js"), ["a.svg", "b.svg"])
})

test("a disconnected import cycle keeps each module on its own sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "root.js": ["home.js"],
      "home.js": [],
      "left.js": ["right.js"],
      "right.js": ["left.js"],
    },
    {
      "home.js": ["a.svg"],
      "left.js": ["b.svg"],
      "right.js": ["c.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "root.js")
  assert.equal(scopeByModule.get("left.js"), "left.js")
  assert.equal(scopeByModule.get("right.js"), "right.js")
  assert.deepEqual(iconsByScope.get("left.js"), ["b.svg"])
  assert.deepEqual(iconsByScope.get("right.js"), ["c.svg"])
})

test("a module with no icons still reaches an icon through one child", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "root.js": ["mid.js"],
      "mid.js": ["helper.js", "icon.js"],
      "helper.js": [],
      "icon.js": [],
    },
    {
      "icon.js": ["a.svg"],
    },
  )

  assert.equal(scopeByModule.get("mid.js"), "root.js")
  assert.equal(scopeByModule.get("icon.js"), "root.js")
  assert.deepEqual(iconsByScope.get("root.js"), ["a.svg"])
})

test("two graph roots still stop when a parent walk revisits a module", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["shared.js"],
      "about.js": ["shared.js"],
      "shared.js": ["home.js"],
    },
    {
      "home.js": ["a.svg"],
      "about.js": ["b.svg"],
      "shared.js": ["shared.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "shared.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.equal(scopeByModule.get("shared.js"), "shared.js")
  assert.deepEqual(iconsByScope.get("shared.js"), ["a.svg", "shared.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg"])
})

test("two graph roots keep each module on its own sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["shared.js"],
      "about.js": ["shared.js"],
      "shared.js": [],
      "orphan.js": [],
    },
    {
      "home.js": ["a.svg", "a.svg"],
      "about.js": ["b.svg"],
      "shared.js": ["shared.svg"],
      "orphan.js": ["c.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("shared.js"), "shared.js")
  assert.equal(scopeByModule.get("orphan.js"), "orphan.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
  assert.deepEqual(iconsByScope.get("shared.js"), ["shared.svg"])
})

test("routeSpriteUrl accepts file URLs, Windows paths, and query suffixes", () => {
  let manifest = {
    moduleUrls: {
      "home.js": "/assets/route-sprite-home.svg",
      "src/home.js": "/assets/route-sprite-src.svg",
      "C:/app/home.js": "/assets/route-sprite-win.svg",
    },
  }

  assert.equal(
    routeSpriteUrlForManifest(manifest, ["file:///tmp/app/home.js"]),
    "/assets/route-sprite-home.svg",
  )
  assert.equal(
    routeSpriteUrlForManifest(manifest, ["file:///C:/app/home.js"]),
    "/assets/route-sprite-win.svg",
  )
  assert.equal(
    routeSpriteUrlForManifest({ moduleUrls: { "src/home.js": "/assets/route-sprite-src.svg" } }, [
      "/tmp/app/src/home.js",
    ]),
    "/assets/route-sprite-src.svg",
  )
  assert.equal(
    routeSpriteUrlForManifest({ moduleUrls: { "src/home.js": "/assets/route-sprite-src.svg" } }, [
      "/tmp/app/src/home.js?direct",
    ]),
    "",
  )
  assert.equal(
    routeSpriteUrlForManifest(
      {
        moduleUrls: {
          "app/home.js": "/assets/route-sprite-app.svg",
          "home.js": "/assets/route-sprite-home.svg",
        },
      },
      ["/tmp/app/home.js"],
    ),
    "",
  )
  assert.equal(routeSpriteUrlForManifest({ moduleUrls: { "home.js": "" } }, ["home.js"]), "")
})

test("a route can import a helper that reaches no icon", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["helper.js", "private.js"],
      "helper.js": [],
      "private.js": [],
    },
    {
      "home.js": ["a.svg"],
      "private.js": ["extra.svg"],
      "orphan.svg-owner": ["c.svg"],
    },
  )

  assert.equal(scopeByModule.get("helper.js"), "home.js")
  assert.equal(scopeByModule.get("private.js"), "home.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "extra.svg"])
  assert.deepEqual(iconsByScope.get("orphan.svg-owner"), ["c.svg"])
})

test("a child missing from the import map does not count as an icon branch", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["empty.js", "private.js"],
      "private.js": [],
    },
    {
      "home.js": ["a.svg"],
      "private.js": ["extra.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("private.js"), "home.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "extra.svg"])
})

test("two roots revisit a cycle and ignore a root that reaches no icon", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["shared.js"],
      "about.js": ["shared.js"],
      "shared.js": ["loop.js"],
      "loop.js": ["shared.js"],
      "idle.js": [],
    },
    {
      "home.js": ["a.svg"],
      "about.js": ["b.svg"],
      "shared.js": ["shared.svg"],
      "loop.js": ["c.svg"],
      "solo.js": ["d.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.equal(scopeByModule.get("loop.js"), "loop.js")
  assert.equal(scopeByModule.get("solo.js"), "solo.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg"])
  assert.deepEqual(iconsByScope.get("solo.js"), ["d.svg"])
  assert.equal(iconsByScope.get("idle.js"), undefined)
})

test("a route page keeps its component icons on the route sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "entry.js": ["router.js"],
      "router.js": ["controller.js"],
      "controller.js": ["home.js", "marks.js"],
      "home.js": ["gallery.js", "plus.js"],
      "gallery.js": [],
      "plus.js": [],
      "marks.js": [],
    },
    {
      "gallery.js": ["gallery.svg"],
      "plus.js": ["plus.svg"],
      "marks.js": ["marks.svg"],
    },
  )

  assert.equal(scopeByModule.get("gallery.js"), "home.js")
  assert.equal(scopeByModule.get("plus.js"), "home.js")
  assert.equal(scopeByModule.get("marks.js"), "marks.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["gallery.svg", "plus.svg"])
  assert.deepEqual(iconsByScope.get("marks.js"), ["marks.svg"])
})

test("an icon-bearing layout beside the router keeps each route on its own sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "server.js": ["layout.js", "router.js"],
      "layout.js": [],
      "router.js": ["home.js", "about.js"],
      "home.js": ["private.js"],
      "private.js": [],
      "about.js": [],
    },
    {
      "layout.js": ["layout.svg"],
      "home.js": ["a.svg"],
      "private.js": ["extra.svg"],
      "about.js": ["b.svg"],
    },
  )

  assert.equal(scopeByModule.get("home.js"), "home.js")
  assert.equal(scopeByModule.get("about.js"), "about.js")
  assert.equal(scopeByModule.get("private.js"), "home.js")
  assert.equal(scopeByModule.get("layout.js"), "layout.js")
  assert.deepEqual(iconsByScope.get("home.js"), ["a.svg", "extra.svg"])
  assert.deepEqual(iconsByScope.get("about.js"), ["b.svg"])
  assert.deepEqual(iconsByScope.get("layout.js"), ["layout.svg"])
})

test("a module imported by two parents stays on its own sheet", () => {
  let { scopeByModule, iconsByScope } = graph(
    {
      "home.js": ["shared.js"],
      "about.js": ["shared.js"],
      "shared.js": ["icon-host.js"],
      "icon-host.js": [],
    },
    {
      "home.js": ["a.svg"],
      "about.js": ["b.svg"],
      "icon-host.js": ["shared.svg"],
    },
  )

  assert.equal(scopeByModule.get("shared.js"), "shared.js")
  assert.equal(scopeByModule.get("icon-host.js"), "icon-host.js")
  assert.deepEqual(iconsByScope.get("icon-host.js"), ["shared.svg"])
})

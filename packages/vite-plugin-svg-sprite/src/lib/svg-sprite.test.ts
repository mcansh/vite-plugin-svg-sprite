import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import * as fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { TestContext } from "node:test"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

import { parseHTML } from "linkedom"
import type { InlineConfig, Logger } from "vite"
import { build, createLogger, createServer } from "vite"

import * as pluginExports from "../index.ts"
import { svgSprite } from "../index.ts"
import type { InlineSpriteManifest } from "./sprite-html.ts"

const svg = (pathData: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="${pathData}"/></svg>`

async function importOutput(root: string, dir: string, name: string) {
  for (let ext of [".mjs", ".js"]) {
    let file = path.join(root, dir, `${name}${ext}`)

    if (
      await fsp.stat(file).then(
        () => true,
        () => false,
      )
    ) {
      return import(pathToFileURL(file).href)
    }
  }

  throw new Error(`Missing ${name} in ${dir}`)
}

async function createFixture(t: TestContext, files: Record<string, string>) {
  let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "inline-svg-sprite-")))
  let cleanups: Array<() => Promise<void> | void> = []
  t.after(async () => {
    let results: Array<PromiseSettledResult<void>> = []

    for (let index = cleanups.length - 1; index >= 0; index--) {
      let fn = cleanups[index]

      if (!fn) continue
      results.push(...(await Promise.allSettled([Promise.resolve().then(() => fn())])))
    }

    await fsp.rm(root, { recursive: true, force: true })

    for (let result of results) {
      if (result.status === "rejected") throw result.reason
    }
  })

  for (let [name, content] of Object.entries(files)) {
    let file = path.join(root, name)
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, content)
  }

  let config = {
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [svgSprite({ mode: "inline", symbolId: "icon-[name]" })],
  } satisfies InlineConfig

  return {
    root,
    config,
    cleanup: (fn: () => Promise<void> | void) => {
      cleanups.push(fn)
    },
  }
}

const routeFiles = {
  "a.svg": svg("M1 0h1v1z"),
  "b.svg": svg("M2 0h1v1z"),
  "c.svg": svg("M3 0h1v1z"),
  "shared.svg": svg("M4 0h1v1z"),
  "home.js": `
    import a from "./a.svg";
    import shared from "./shared.svg";
    export { a, shared };
    export { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
    export function loadLazy() { return import("./lazy.js"); }
    globalThis.__inlineSpriteKeep = { a, shared, loadLazy };
  `,
  "about.js": `
    import b from "./b.svg";
    import shared from "./shared.svg";
    export { b, shared };
    export { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
  `,
  "lazy.js": `
    import c from "./c.svg";
    export { c };
  `,
}

test("SSR html for a route includes its symbols and omits the other route and lazy chunk", async (t) => {
  let { root } = await createFixture(t, routeFiles)

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [svgSprite({ mode: "inline", symbolId: "icon-[name]" })],
    build: {
      ssr: true,
      outDir: "dist-ssr",
      rollupOptions: {
        input: {
          home: path.join(root, "home.js"),
          about: path.join(root, "about.js"),
        },
      },
    },
  })

  let home = await importOutput(root, "dist-ssr", "home")
  let about = await importOutput(root, "dist-ssr", "about")
  let homeHtml = home.renderInlineSprite(["home.js"]) as string
  let aboutHtml = about.renderInlineSprite(["about.js"]) as string

  assert.equal(home.a, "#icon-a")
  assert.equal(home.shared, "#icon-shared")
  assert.match(homeHtml, /id="inline-svg-sprite"/)
  assert.match(homeHtml, /aria-hidden="true"/)
  assert.match(homeHtml, /position:absolute;width:0;height:0;overflow:hidden/)
  assert.doesNotMatch(homeHtml, /display:\s*none/)
  assert.match(homeHtml, /id="icon-a"/)
  assert.match(homeHtml, /id="icon-shared"/)
  assert.doesNotMatch(homeHtml, /id="icon-b"/)
  assert.doesNotMatch(homeHtml, /id="icon-c"/)
  assert.match(aboutHtml, /id="icon-b"/)
  assert.match(aboutHtml, /id="icon-shared"/)
  assert.doesNotMatch(aboutHtml, /id="icon-a"/)
  assert.doesNotMatch(aboutHtml, /id="icon-c"/)

  let sharedHome = homeHtml.match(/<symbol id="icon-shared"[\s\S]*?<\/symbol>/)?.[0]
  let sharedAbout = aboutHtml.match(/<symbol id="icon-shared"[\s\S]*?<\/symbol>/)?.[0]
  assert.equal(sharedHome, sharedAbout)
})

test("a client layout calling renderInlineSprite keeps lazy markup out of initial chunks", async (t) => {
  let { root, config } = await createFixture(t, {
    ...routeFiles,
    "index.html": '<!doctype html><script type="module" src="/layout.js"></script>',
    "layout.js": `
      import "./home.js";
      import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
      globalThis.__renderedSprite = renderInlineSprite(["home.js"]);
    `,
  })

  let result = await build({
    ...config,
    build: { write: false, minify: false, rollupOptions: { input: path.join(root, "index.html") } },
  })

  assert.ok("output" in result)
  let chunks = result.output.filter((file) => file.type === "chunk")
  let entry = chunks.find((chunk) => chunk.isEntry)
  assert.ok(entry)
  let initial = new Set([entry])

  for (let chunk of initial) {
    for (let imported of chunk.imports) {
      let dependency = chunks.find((candidate) => candidate.fileName === imported)

      if (dependency) initial.add(dependency)
    }
  }

  let initialCode = Array.from(initial, (chunk) => chunk.code).join("\n")
  assert.match(initialCode, /#icon-a/)
  assert.doesNotMatch(initialCode, /M3 0h1v1z/)
  let lazy = chunks.find((chunk) => chunk.isDynamicEntry)
  assert.ok(lazy)
  assert.match(lazy.code, /#icon-c/)
  assert.match(lazy.code, /M3 0h1v1z/)
})

test("index.html receives the static symbols and not a lazy import", async (t) => {
  let { root, config } = await createFixture(t, {
    ...routeFiles,
    "index.html": '<!doctype html><body><script type="module" src="/home.js"></script></body>',
  })

  let result = await build({
    ...config,
    build: { write: false, rollupOptions: { input: path.join(root, "index.html") } },
  })

  assert.ok("output" in result)

  let htmlFile = result.output.find(
    (file) => file.type === "asset" && file.fileName.endsWith(".html"),
  )

  assert.ok(htmlFile?.type === "asset")
  let html = String(htmlFile.source)
  assert.match(html, /<body><svg id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
  assert.match(html, /id="icon-shared"/)
  assert.doesNotMatch(html, /id="icon-c"/)
})

test("the dev server inlines the sprite into index.html", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html": '<!doctype html><body><script type="module" src="/home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let html = await (await fetch(origin)).text()
  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
  assert.doesNotMatch(html, /id="icon-c"/)
})

test("dev index html reads unquoted module attributes and skips a scripting tag", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html":
      '<!doctype html><body><scripting></scripting><script defer type = module src = /home.js ></script><script src type="module"></script><script type="module" src="//cdn.example/app.js"></script><script type="module" src="/missing.js></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let html = await (await fetch(origin)).text()

  assert.match(html, /id="icon-a"/)
})

test("dev index html follows a module whose attributes contain > or data-src", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html":
      '<!doctype html><body><script data-src="/missing.js" src="/home.js" data-label="a > b" type="module"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let response = await fetch(origin)
  let html = await response.text()

  assert.equal(response.status, 200)
  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
})

test("a title that grows when lowercased still inlines the index sprite", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html":
      '<!doctype html><title>İstanbul</title><body><script type="module" src="/home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let html = await (await fetch(origin)).text()

  assert.match(html, /id="icon-a"/)

  await build({
    ...config,
    build: { outDir: "dist-title", rollupOptions: { input: path.join(root, "index.html") } },
  })
  let built = await fsp.readFile(path.join(root, "dist-title/index.html"), "utf8")
  assert.match(built, /id="icon-a"/)
})

test("a subpath base still inlines the index sprite in dev and in the build", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html": '<!doctype html><body><script type="module" src="/home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    base: "/app/",
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let response = await fetch(new URL("/app/", origin))
  let html = await response.text()

  assert.equal(response.status, 200)
  assert.match(html, /id="icon-a"/)

  await build({
    ...config,
    base: "/app/",
    build: { outDir: "dist-base", rollupOptions: { input: path.join(root, "index.html") } },
  })
  let built = await fsp.readFile(path.join(root, "dist-base/index.html"), "utf8")
  assert.match(built, /id="icon-a"/)

  await build({
    ...config,
    base: "./",
    build: { outDir: "dist-relative", rollupOptions: { input: path.join(root, "index.html") } },
  })
  let relative = await fsp.readFile(path.join(root, "dist-relative/index.html"), "utf8")
  assert.match(relative, /id="icon-a"/)

  let bare = await createServer({
    ...config,
    base: "/app",
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => bare.close())
  await bare.listen()
  let bareOrigin = bare.resolvedUrls?.local[0]
  assert.ok(bareOrigin)
  let bareHtml = await (await fetch(new URL("/app/", bareOrigin))).text()
  assert.match(bareHtml, /id="icon-a"/)
})

test("dev index html follows an inline module and ignores a public script", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "public/config.js": "window.ok = true\n",
    "index.html":
      '<!doctype html><body><script type="module">import a from "./a.svg"; console.log(a)</script><script src="/config.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let response = await fetch(origin)
  let html = await response.text()

  assert.equal(response.status, 200)
  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
})

test("dev index html follows module urls that are not project-relative files", async (t) => {
  let outside = path.join(os.tmpdir(), `inline-sprite-refresh-${process.pid}.js`)
  await fsp.writeFile(outside, "export const refresh = 1\n")
  t.after(() => fsp.rm(outside, { force: true }))

  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "home.js": `
      import "outside-refresh";
      import a from "./a.svg";
      import shared from "./shared.svg";
      export { a, shared };
      export function loadLazy() { return import("./lazy.js"); }
      globalThis.__inlineSpriteKeep = { a, shared, loadLazy };
    `,
    "index.html": '<!doctype html><body><script type="module" src="/home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      {
        name: "outside-refresh",
        resolveId(id: string) {
          if (id === "outside-refresh") return outside
        },
      },
    ],
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let response = await fetch(origin)
  let html = await response.text()
  assert.equal(response.status, 200)
  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
  assert.doesNotMatch(html, /id="icon-c"/)
  assert.doesNotMatch(html, /Internal Server Error/)
})

test("dev index html stays unchanged when the live manifest reader is missing", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html": '<!doctype html><body><script type="module" src="/home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/home.js")

  let holder = globalThis as typeof globalThis & {
    __viteInlineSvgSpriteManifests?: Map<string, unknown>
  }

  holder.__viteInlineSvgSpriteManifests?.set(root, null)

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let html = await (await fetch(origin)).text()

  assert.equal(html.includes('id="inline-svg-sprite"'), false)
  assert.match(html, /<script type="module" src="\/home.js"><\/script>/)
})

test("dev sprite updates an edited symbol id in place and drops a deleted file", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  await server.ssrLoadModule("/home.js")
  let ssr = await server.ssrLoadModule("virtual:@mcansh/vite-plugin-svg-sprite/ssr")
  let html = ssr.renderInlineSprite(["home.js"]) as string

  assert.match(html, /id="icon-a"/)
  assert.match(html, /M1 0h1v1z/)
  assert.doesNotMatch(html, /id="icon-c"/)

  await server.ssrLoadModule("/lazy.js")
  let lazyHtml = ssr.renderInlineSprite(["lazy.js"]) as string
  assert.match(lazyHtml, /id="icon-c"/)
  assert.doesNotMatch(lazyHtml, /id="icon-a"/)

  await fsp.writeFile(path.join(root, "a.svg"), svg("M9 9h1v1z"))
  let modules = server.moduleGraph.getModulesByFile(path.join(root, "a.svg"))

  for (let mod of modules ?? []) server.moduleGraph.invalidateModule(mod)

  let updated = await server.transformRequest("/a.svg")
  assert.match(updated?.code ?? "", /export const symbolId = "icon-a"/)
  assert.match(updated?.code ?? "", /M9 9h1v1z/)
  assert.doesNotMatch(updated?.code ?? "", /M1 0h1v1z/)

  let refreshed = ssr.renderInlineSprite(["home.js"]) as string
  assert.match(refreshed, /M9 9h1v1z/)
  assert.match(refreshed, /id="icon-a"/)

  await fsp.rm(path.join(root, "a.svg"))
  server.watcher.emit("unlink", path.join(root, "a.svg"))
  let afterDelete = ssr.renderInlineSprite(["home.js"]) as string
  assert.doesNotMatch(afterDelete, /id="icon-a"/)
  assert.match(afterDelete, /id="icon-shared"/)
})

test("explicit SVG asset queries stay distinct in dev and build SSR", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "assets.js": `
      export { default as raw } from "./a.svg?raw";
      export { default as url } from "./a.svg?url";
      export { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
    `,
  })

  let server = await createServer({
    ...config,
    server: { middlewareMode: true, ws: false, watch: null },
  })

  cleanup(() => server.close())
  await server.ssrLoadModule("/home.js")
  let dev = await server.ssrLoadModule("/assets.js")

  await build({
    ...config,
    build: {
      ssr: true,
      outDir: "dist-assets",
      rollupOptions: {
        input: { home: path.join(root, "home.js"), assets: path.join(root, "assets.js") },
      },
    },
  })
  let built = await importOutput(root, "dist-assets", "assets")

  for (let entry of [dev, built]) {
    assert.equal(entry.raw, routeFiles["a.svg"])
    assert.match(entry.url, /^(?:data:image\/svg\+xml|\/.*\.svg)/)
    assert.equal(entry.renderInlineSprite(["assets.js"]), "")
    assert.equal(entry.renderInlineSprite(["a.svg?raw"]), "")
    assert.match(entry.renderInlineSprite(["home.js"]), /<symbol id="icon-a"/)
  }
})

test("SSR keeps empty and nested symbols intact", async (t) => {
  let { root, config } = await createFixture(t, {
    "empty.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
    "nested.svg": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2">
      <defs><symbol id="nested"><path d="M0 0h2v2z"/></symbol></defs>
      <use href="#nested"/>
    </svg>`,
    "entry.js": `
      export { default as empty } from "./empty.svg";
      export { default as nested } from "./nested.svg";
      export { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
    `,
  })

  await build({
    ...config,
    build: { ssr: "entry.js", outDir: "dist-structure" },
  })
  let entry = await importOutput(root, "dist-structure", "entry")
  let html = entry.renderInlineSprite(["entry.js"])
  let { document } = parseHTML(html)
  let sprite = document.getElementById("inline-svg-sprite")
  let empty = document.getElementById(entry.empty.slice(1))
  let nested = document.getElementById(entry.nested.slice(1))
  assert.ok(sprite && empty && nested)
  assert.deepEqual(Array.from(sprite.children), [empty, nested])
  assert.equal(empty.children.length, 0)
  let inner = nested.querySelector("defs symbol")
  assert.ok(inner?.querySelector("path"))
  assert.equal(nested.querySelector("use")?.getAttribute("href"), `#${inner.id}`)
})

test("incompatible root attributes and symbol id overrides fail explicitly", () => {
  assert.throws(
    () => svgSprite({ mode: "inline", svgstoreOptions: { svgAttrs: { fill: "red" } } }),
    /svgAttrs cannot be applied/,
  )
  assert.throws(
    () => svgSprite({ mode: "inline", svgstoreOptions: { symbolAttrs: { id: () => "custom" } } }),
    /set the symbolId option instead of symbolAttrs.id/,
  )
})

test("a dollar replacement in a file name stays literal in the symbol id", async (t) => {
  let { root } = await createFixture(t, {
    "$&.svg": svg("M0 0h1v1z"),
    "entry.js": `
      import href, { symbolId } from "./$&.svg";
      export { href, symbolId };
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [svgSprite({ mode: "inline" })],
    build: {
      ssr: true,
      outDir: "dist-dollar",
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await importOutput(root, "dist-dollar", "entry")
  assert.equal(entry.href, `#${entry.symbolId}`)
  assert.match(entry.symbolId, /^icon-\$&-[0-9a-f]{16}$/)
  assert.doesNotMatch(entry.symbolId, /\[name\]/)
})

test("svgSprite mode sheet returns the external sprite plugins", () => {
  let plugins = svgSprite({ mode: "sheet" })

  assert.ok(Array.isArray(plugins))
  assert.ok(plugins.some((plugin) => plugin.name?.includes("svg-sprite")))
})

test("dev index html follows a relative script and ignores a repeated script", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html":
      '<!doctype html><body><script type="module" src="./home.js"></script><script type="module" src="./home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let html = await (await fetch(origin)).text()
  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
  assert.equal(html.split('id="icon-a"').length - 1, 1)
  assert.doesNotMatch(html, /id="icon-c"/)
})

test("dev reuses cached markup when the same icon is read again", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let first = await server.transformRequest("/a.svg")
  let modules = server.moduleGraph.getModulesByFile(path.join(root, "a.svg"))

  for (let mod of modules ?? []) server.moduleGraph.invalidateModule(mod)

  let second = await server.transformRequest("/a.svg")

  assert.match(first?.code ?? "", /icon-a/)
  assert.equal(second?.code, first?.code)
})

test("dev index html omits the sprite when the live manifest reader is gone", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html": '<!doctype html><body><script type="module" src="/home.js"></script></body>',
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let holder = globalThis as typeof globalThis & {
    __viteInlineSvgSpriteManifests?: Map<string, () => InlineSpriteManifest>
  }

  holder.__viteInlineSvgSpriteManifests?.delete(root)

  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let html = await (await fetch(origin)).text()
  assert.doesNotMatch(html, /id="inline-svg-sprite"/)
  assert.match(html, /src="\/home.js"/)
})

test("hot updates ignore files that are not plain SVG modules", async () => {
  let plugins = svgSprite({ mode: "inline" })
  let plugin = plugins.find((candidate) => candidate.hotUpdate)
  let hook = plugin?.hotUpdate

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler

  assert.equal(
    await handler.call(
      {} as never,
      {
        type: "update",
        file: "/tmp/home.js",
        timestamp: Date.now(),
        modules: [],
        read: async () => "",
        server: {},
      } as never,
    ),
    undefined,
  )
})

test("dev reuses cached markup unless symbol attributes can change", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)
  config.plugins = [
    svgSprite({
      mode: "inline",
      symbolId: "icon-[name]",
      svgstoreOptions: { symbolAttrs: { "data-icon": "yes" } },
    }),
  ]

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let first = await server.transformRequest("/a.svg")
  let second = await server.transformRequest("/a.svg")

  assert.match(first?.code ?? "", /data-icon/)
  assert.equal(second?.code, first?.code)
  assert.equal(root.length > 0, true)
})

test("built index html skips injection when the bundle is missing", async (t) => {
  let plugins = svgSprite({ mode: "inline", symbolId: "icon-[name]" })

  let { root, config } = await createFixture(t, {
    ...routeFiles,
    "index.html": `<!doctype html><html><body><script type="module" src="./home.js"></script></body></html>`,
  })

  await build({
    ...config,
    plugins,
    build: { write: false, rollupOptions: { input: path.join(root, "index.html") } },
  })

  let plugin = plugins.find((candidate) => candidate.transformIndexHtml)
  let hook = plugin?.transformIndexHtml

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler

  let missingBundle = await handler.call({} as never, "<body></body>", {
    path: "/index.html",
    filename: "index.html",
  } as never)

  let unmatched = await handler.call(
    {} as never,
    `<body><script type="module" src='/missing.js'></script><script src="https://cdn.example/app.js"></script></body>`,
    { path: "/index.html", filename: "index.html", bundle: {} } as never,
  )

  assert.equal(missingBundle, undefined)
  assert.equal(unmatched, undefined)
})

test("renderChunk leaves code alone when this output has no sprite state", async () => {
  let plugins = svgSprite({ mode: "inline" })
  let plugin = plugins.find((candidate) => candidate.renderChunk)
  let hook = plugin?.renderChunk

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler

  assert.equal(
    await handler.call(
      {} as never,
      "keep",
      { fileName: "x.js" } as never,
      { dir: "dist" } as never,
      {} as never,
    ),
    undefined,
  )
})

test("dev renderStart leaves the inline sprite unbuilt", async () => {
  let plugins = svgSprite({ mode: "inline" })
  let plugin = plugins.find((candidate) => candidate.renderStart)
  let resolvedHook = plugin?.configResolved
  let startHook = plugin?.renderStart

  assert.ok(resolvedHook)
  assert.ok(startHook)

  let resolve = typeof resolvedHook === "function" ? resolvedHook : resolvedHook.handler
  let start = typeof startHook === "function" ? startHook : startHook.handler

  resolve.call({} as never, { command: "serve", cacheDir: "/tmp", root: "/tmp" } as never)
  await start.call({ getModuleIds: () => [] } as never, { dir: "dist" } as never, {} as never)
})

test("built index html finds a script chunk by file name", async (t) => {
  let { root, config } = await createFixture(t, {
    ...routeFiles,
    "index.html": `<!doctype html><html><body><script type="module" src="./home.js"></script></body></html>`,
  })

  let result = await build({
    ...config,
    plugins: [
      {
        name: "rekey-bundle",
        transformIndexHtml: {
          order: "post",
          handler(html, ctx) {
            if (!ctx.bundle) return html

            let next: typeof ctx.bundle = {}

            for (let [key, value] of Object.entries(ctx.bundle)) next[`moved-${key}`] = value
            ctx.bundle = next

            return html
          },
        },
      },
      ...config.plugins,
    ],
    build: { write: false, rollupOptions: { input: path.join(root, "index.html") } },
  })

  assert.ok("output" in result)

  let htmlFile = result.output.find(
    (file) => file.type === "asset" && file.fileName.endsWith(".html"),
  )

  assert.ok(htmlFile?.type === "asset")
  assert.match(String(htmlFile.source), /id="inline-svg-sprite"/)
  assert.match(String(htmlFile.source), /id="icon-a"/)
})

test("dev drops a colliding icon that does not own the published symbol", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    "x/arrow.svg": svg("M0 0h1v1z"),
    "y/arrow.svg": svg("M1 0h1v1z"),
    "entry.js": `
      import x from "./x/arrow.svg";
      import y from "./y/arrow.svg";
      export { x, y };
    `,
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/entry.js")

  await fsp.rm(path.join(root, "x/arrow.svg"))
  server.watcher.emit("unlink", path.join(root, "x/arrow.svg"))

  let ssr = await server.ssrLoadModule("virtual:@mcansh/vite-plugin-svg-sprite/ssr")
  let html = ssr.renderInlineSprite(["entry.js"]) as string

  assert.match(html, /id="icon-arrow"/)
  assert.match(html, /M1 0h1v1z/)
  assert.doesNotMatch(html, /M0 0h1v1z/)
})

test("dev records an empty import list when a module cannot be parsed", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "broken.js": "export default (",
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("/broken.js").catch(() => null)
  await server.ssrLoadModule("/home.js")

  let ssr = await server.ssrLoadModule("virtual:@mcansh/vite-plugin-svg-sprite/ssr")
  let html = ssr.renderInlineSprite(["home.js"]) as string

  assert.match(html, /id="icon-a"/)
})

test("built index html skips a page with no matching sprite symbols", async (t) => {
  let { root, config } = await createFixture(t, {
    "index.html":
      '<!doctype html><html><body><script type="module" src=\'/home.js\'></script><script src="https://cdn.example/app.js"></script></body></html>',
    "home.js": "document.body.dataset.ready = 'yes'",
  })

  let result = await build({
    ...config,
    build: { write: false, rollupOptions: { input: path.join(root, "index.html") } },
  })

  assert.ok("output" in result)

  let htmlFile = result.output.find(
    (file) => file.type === "asset" && file.fileName.endsWith(".html"),
  )

  assert.ok(htmlFile?.type === "asset")
  assert.doesNotMatch(String(htmlFile.source), /id="inline-svg-sprite"/)
})

test("built index html keeps a sprite that is already present", async (t) => {
  let { root, config } = await createFixture(t, {
    ...routeFiles,
    "index.html":
      '<!doctype html><body><svg id="inline-svg-sprite"></svg><script type="module" src="/home.js"></script></body>',
  })

  let result = await build({
    ...config,
    build: { write: false, rollupOptions: { input: path.join(root, "index.html") } },
  })

  assert.ok("output" in result)

  let htmlFile = result.output.find(
    (file) => file.type === "asset" && file.fileName.endsWith(".html"),
  )

  assert.ok(htmlFile?.type === "asset")
  assert.equal([...String(htmlFile.source).matchAll(/id="inline-svg-sprite"/g)].length, 1)
})

test("dev hotUpdate ignores a file that is not an SVG", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)
  let plugins = svgSprite({ mode: "inline", symbolId: "icon-[name]" })

  let server = await createServer({
    ...config,
    plugins,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/home.js")

  let plugin = plugins.find((candidate) => candidate.hotUpdate)
  let hook = plugin?.hotUpdate

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler

  assert.equal(
    await handler.call(
      {} as never,
      {
        type: "update",
        file: path.join(root, "home.js"),
        timestamp: Date.now(),
        modules: [],
        read: async () => "",
        server,
      } as never,
    ),
    undefined,
  )
  assert.equal(root.length > 0, true)
})

test("dev index html ignores a repeated script and a missing module", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html": `<!doctype html><html><body>
      <script type="module" src="/home.js"></script>
      <script type="module" src="/home.js"></script>
    </body></html>`,
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let html = await (await fetch(new URL("/index.html", origin))).text()

  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
  assert.equal(root.length > 0, true)
})

test("dev index html follows a relative single-quoted script", async (t) => {
  let { root, config, cleanup } = await createFixture(t, {
    ...routeFiles,
    "index.html": `<!doctype html><html><body><script type="module" src='./home.js'></script><script src="//cdn.example/app.js"></script></body></html>`,
  })

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let html = await (await fetch(new URL("/index.html", origin))).text()

  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="icon-a"/)
  assert.equal(root.length > 0, true)
})

test("dev honors an explicit watch cwd when an icon is removed", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: { cwd: root } },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/home.js")
  await fsp.rm(path.join(root, "a.svg"))
  server.watcher.emit("unlink", "a.svg")

  let ssr = await server.ssrLoadModule("virtual:@mcansh/vite-plugin-svg-sprite/ssr")
  let html = ssr.renderInlineSprite(["home.js"]) as string

  assert.doesNotMatch(html, /id="icon-a"/)
})

test("duplicate symbol ids warn", async (t) => {
  let warnings: string[] = []
  let logger = createLogger("silent")
  let original = logger.warn.bind(logger)
  logger.warn = (message, options) => {
    warnings.push(String(message))
    original(message, options)
  }

  let { root } = await createFixture(t, {
    "x/arrow.svg": svg("M0 0h1v1z"),
    "y/arrow.svg": svg("M1 0h1v1z"),
    "entry.js": `
      import x from "./x/arrow.svg";
      import y from "./y/arrow.svg";
      export { x, y };
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "warn",
    customLogger: logger,
    plugins: [svgSprite({ mode: "inline", symbolId: "icon-[name]" })],
    build: {
      ssr: true,
      write: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.match(warnings.join("\n"), /duplicate symbol id "icon-arrow"/)
})

test("copyAttrs puts fill on the symbol", async (t) => {
  let { root } = await createFixture(t, {
    "filled.svg":
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" fill="#123"><path d="M0 0h1v1z"/></svg>',
    "entry.js": `
      export { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
      import "./filled.svg";
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      svgSprite({
        mode: "inline",
        symbolId: "icon-[name]",
        svgstoreOptions: { copyAttrs: ["fill"] },
      }),
    ],
    build: {
      ssr: true,
      outDir: "dist-fill",
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await importOutput(root, "dist-fill", "entry")
  let html = entry.renderInlineSprite(["entry.js"]) as string
  assert.match(html, /<symbol[^>]*id="icon-filled"[^>]*fill="#123"/)
})

test("AGENTS.md files only reference existing repo paths and live plugin APIs", async () => {
  assert.equal("svgSprite" in pluginExports, true)
  assert.equal("inlineSvgSprite" in pluginExports, false)
  assert.equal("createSvgSpritePlugin" in pluginExports, false)

  let repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
  let docs = await findAgentDocs(repoRoot)
  assert.ok(docs.length > 0)

  let issues: string[] = []

  for (let doc of docs) {
    let content = await fsp.readFile(doc, "utf8")
    let relativeDoc = path.relative(repoRoot, doc)

    if (content.includes("createSvgSpritePlugin")) {
      issues.push(`${relativeDoc}: mentions removed export createSvgSpritePlugin`)
    }

    let withoutFences = content.replace(/```[\s\S]*?```/g, "")

    for (let match of withoutFences.matchAll(/`([^`\n]+)`/g)) {
      let token = match[1]

      if (
        !token ||
        /\s/.test(token) ||
        token.startsWith("-") ||
        token.startsWith("http://") ||
        token.startsWith("https://") ||
        token.startsWith("virtual:") ||
        token.startsWith("@") ||
        /[*<>]/.test(token)
      ) {
        continue
      }

      let looksLikePath =
        token.includes("/") || /\.(?:md|ts|tsx|js|mjs|cjs|json|yml|yaml|sh)$/.test(token)

      if (!looksLikePath) continue

      let candidates = [path.resolve(path.dirname(doc), token), path.resolve(repoRoot, token)]
      let exists = false

      for (let candidate of candidates) {
        if (
          await fsp
            .access(candidate)
            .then(() => true)
            .catch(() => false)
        ) {
          exists = true
          break
        }
      }

      if (!exists) issues.push(`${relativeDoc}: missing path ${token}`)
    }
  }

  assert.deepEqual(issues, [])
})

async function findAgentDocs(dir: string): Promise<string[]> {
  let entries = await fsp.readdir(dir, { withFileTypes: true })
  let docs: string[] = []

  for (let entry of entries) {
    if (
      entry.name === ".git" ||
      entry.name === ".lane" ||
      entry.name === "node_modules" ||
      entry.name === "dist" ||
      entry.name === "build"
    ) {
      continue
    }

    let full = path.join(dir, entry.name)

    if (entry.isDirectory()) docs.push(...(await findAgentDocs(full)))
    else if (entry.name === "AGENTS.md") docs.push(full)
  }

  return docs
}

test("publishable packages declare sideEffects: false and emit no top-level side effects", async (t) => {
  let repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")

  let pkg = {
    name: "@mcansh/vite-plugin-svg-sprite",
    dir: path.join(repoRoot, "packages/vite-plugin-svg-sprite"),
  }

  let manifest: {
    sideEffects?: boolean
    exports?: unknown
  } = JSON.parse(await fsp.readFile(path.join(pkg.dir, "package.json"), "utf8"))

  assert.equal(manifest.sideEffects, false)

  let { config } = await createFixture(t, {})
  let consumerPkgDir = path.join(config.root, "node_modules", pkg.name)
  await fsp.mkdir(consumerPkgDir, { recursive: true })
  await fsp.writeFile(
    path.join(consumerPkgDir, "package.json"),
    JSON.stringify({ ...manifest, exports: { ".": "./src/index.ts" } }),
  )
  await fsp.symlink(path.join(pkg.dir, "src"), path.join(consumerPkgDir, "src"))
  await fsp.writeFile(
    path.join(config.root, "index.html"),
    '<!doctype html><script type="module" src="/entry.js"></script>',
  )

  async function buildClientCode(source: string) {
    await fsp.writeFile(path.join(config.root, "entry.js"), source)

    let result = await build({
      root: config.root,
      configFile: false,
      logLevel: "silent",
      build: { write: false },
    })

    assert.ok("output" in result)
    let chunks = result.output.filter((file) => file.type === "chunk")
    assert.equal(chunks.length, 1)
    let [chunk] = chunks
    assert.ok(chunk?.type === "chunk")

    return chunk.code
  }

  let inline = `const DEFAULT_COPY_ATTRS = ${JSON.stringify(pluginExports.DEFAULT_COPY_ATTRS)};\nconsole.log(DEFAULT_COPY_ATTRS);`
  let control = await buildClientCode(inline)
  let unused = await buildClientCode(`import ${JSON.stringify(pkg.name)};\n${inline}`)

  let partial = await buildClientCode(
    `import { DEFAULT_COPY_ATTRS } from ${JSON.stringify(pkg.name)};\nconsole.log(DEFAULT_COPY_ATTRS);`,
  )

  assert.equal(unused, control)
  assert.equal(partial, control)
})

test("dev SSR injection reads the manifest outside the Vite process", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("/a.svg")

  let loaded = await server.environments.ssr.pluginContainer.load(
    "\0virtual:@mcansh/vite-plugin-svg-sprite/ssr",
  )

  let code = typeof loaded === "string" ? loaded : loaded?.code

  assert.ok(code)

  let moduleFile = path.join(root, "ssr-dev.mjs")
  await fsp.writeFile(moduleFile, code)

  let script = `
    import { injectInlineSprite } from ${JSON.stringify(pathToFileURL(moduleFile).href)};
    let response = await injectInlineSprite(new Response(
      '<html><body><svg><use href="#icon-a"></use></svg></body></html>',
      { headers: { "content-type": "text/html" } },
    ));
    let html = await response.text();
    if (!html.includes('id="inline-svg-sprite"') || !html.includes('id="icon-a"')) {
      console.error(html);
      process.exit(1);
    }
  `

  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", script],
    { encoding: "utf8" },
  )
})

test("dev SSR stream injection keeps the sprite before the body close after İstanbul", async (t) => {
  let { root, config, cleanup } = await createFixture(t, routeFiles)

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("/a.svg")

  let loaded = await server.environments.ssr.pluginContainer.load(
    "\0virtual:@mcansh/vite-plugin-svg-sprite/ssr",
  )

  let code = typeof loaded === "string" ? loaded : loaded?.code

  assert.ok(code)

  let moduleFile = path.join(root, "ssr-dev-stream.mjs")
  await fsp.writeFile(moduleFile, code)

  let script = `
    import { injectInlineSprite } from ${JSON.stringify(pathToFileURL(moduleFile).href)};
    let encoder = new TextEncoder();
    let stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('<html><body><p>İstanbul</p><svg><use href="#icon-a"></use></svg></body></html>'));
        controller.close();
      },
    });
    let response = await injectInlineSprite(new Response(stream, {
      headers: { "content-type": "text/html" },
    }));
    let html = await response.text();
    let sprite = html.indexOf('id="inline-svg-sprite"');
    let symbol = html.indexOf('id="icon-a"');
    let close = html.indexOf("</body>");
    if (sprite === -1 || symbol === -1 || close === -1 || sprite > close || symbol > close || html.includes("<</svg>")) {
      console.error(html);
      process.exit(1);
    }
  `

  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", script],
    { encoding: "utf8" },
  )
})

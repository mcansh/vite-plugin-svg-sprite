import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import * as fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { TestContext } from "node:test"
import { test } from "node:test"
import { pathToFileURL } from "node:url"

import { symbolIdsInSprite } from "@mcansh/svg-sprite-assembler"
import type { InlineConfig } from "vite"
import {
  build,
  createBuilder,
  createLogger,
  createServer,
  normalizePath,
  resolveConfig,
} from "vite"

import { svgSprite } from "../index.ts"

const svg = (pathData: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="${pathData}"/></svg>`

const icons = {
  "a.svg": svg("M1 0h1v1z"),
  "b.svg": svg("M2 0h1v1z"),
  "c.svg": svg("M3 0h1v1z"),
  "shared.svg": svg("M4 0h1v1z"),
  "extra.svg": svg("M5 0h1v1z"),
}

const routeModules = {
  ...icons,
  "private.js": `
    import extra from "./extra.svg";
    export { extra };
    globalThis.__private = extra;
  `,
  "widget.js": `
    import shared from "./shared.svg";
    export { shared };
    globalThis.__widget = shared;
  `,
  "lazy.js": `
    import c from "./c.svg";
    export { c };
    export { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
    globalThis.__lazy = c;
  `,
  "home.js": `
    import a from "./a.svg";
    import { extra } from "./private.js";
    import { shared } from "./widget.js";
    export { a, extra, shared };
    export { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
    export function loadLazy() { return import("./lazy.js"); }
    globalThis.__home = { a, extra, shared };
  `,
  "about.js": `
    import b from "./b.svg";
    import { shared } from "./widget.js";
    export { b, shared };
    export { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
    globalThis.__about = { b, shared };
  `,
}

function spritePlugins() {
  return [svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })]
}

async function createFixture(t: TestContext, files: Record<string, string>) {
  let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "route-sheet-")))
  let cleanups: Array<() => Promise<void> | void> = []

  t.after(async () => {
    for (let index = cleanups.length - 1; index >= 0; index--) {
      let fn = cleanups[index]

      if (fn) await fn()
    }

    await fsp.rm(root, { recursive: true, force: true })
  })

  for (let [name, content] of Object.entries(files)) {
    let file = path.join(root, name)

    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, content)
  }

  return {
    root,
    cleanup: (fn: () => Promise<void> | void) => {
      cleanups.push(fn)
    },
  }
}

async function loadClientRouteSheet(server: {
  transformRequest: (url: string) => Promise<{ code: string } | null>
}) {
  let helper = await server.transformRequest("virtual:@mcansh/vite-plugin-svg-sprite/route-sheet")
  let specifiers = [...(helper?.code.matchAll(/from "([^"]+)"/g) ?? [])].map((match) => match[1])

  assert.ok(helper?.code)
  assert.equal(specifiers.length, 2)

  let dir = await fsp.mkdtemp(path.join(os.tmpdir(), "route-sheet-helper-"))

  try {
    let helperFile = path.join(dir, "helper.mjs")
    let helperCode = helper.code

    for (let [index, specifier] of specifiers.entries()) {
      assert.ok(specifier)

      let request =
        specifier.includes("route-sheet-manifest") && specifier.includes("virtual:")
          ? "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet-manifest"
          : specifier

      let transformed = await server.transformRequest(request)

      assert.ok(transformed?.code)

      let file = path.join(dir, `dep-${index}.mjs`)

      let code = transformed.code
        .replace(/import\s*\{[^}]*\}\s*from\s*["']\/@vite\/client["'];?/g, "")
        .replace(/import\.meta\.hot\s*=\s*[^;]+;/g, "")
        .replace(/if\s*\(import\.meta\.hot\)\s*\{[\s\S]*?\n\}/g, "")
        .replace(/if\s*\(import\.meta\.hot\)\s*import\.meta\.hot\.accept\(\);?/g, "")

      await fsp.writeFile(file, code)
      helperCode = helperCode.replace(specifier, pathToFileURL(file).href)
    }

    await fsp.writeFile(helperFile, helperCode)

    let loaded = await import(pathToFileURL(helperFile).href)

    assert.equal(typeof loaded.routeSpriteUrl, "function")

    return loaded
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
}

function sheetPath(href: string) {
  let [file] = href.split("#")

  assert.ok(file)

  return file
}

function symbolSet(source: string) {
  return [...symbolIdsInSprite(source)].sort()
}

async function outputHref(root: string, dir: string, name: string) {
  for (let ext of [".mjs", ".js"]) {
    let file = path.join(root, dir, `${name}${ext}`)

    if (
      await fsp.stat(file).then(
        () => true,
        () => false,
      )
    ) {
      return pathToFileURL(file).href
    }
  }

  throw new Error(`Missing ${name} in ${dir}`)
}

async function readOutput(root: string, outDir: string) {
  let dir = path.join(root, outDir)
  let entries = await fsp.readdir(dir, { recursive: true })
  let files = new Map<string, string>()

  for (let entry of entries) {
    let name = entry.toString()
    let file = path.join(dir, name)
    let stat = await fsp.stat(file)

    if (!stat.isFile()) continue
    files.set(name.split(path.sep).join("/"), await fsp.readFile(file, "utf8"))
  }

  return files
}

test("each route fetches only its external sheet, and identical sheets share a hash", async (t) => {
  let { root } = await createFixture(t, {
    ...routeModules,
    "left.js": `
      import a from "./a.svg";
      import shared from "./shared.svg";
      export { a, shared };
      globalThis.__left = { a, shared };
    `,
    "right.js": `
      import a from "./a.svg";
      import shared from "./shared.svg";
      export { a, shared };
      globalThis.__right = { a, shared };
    `,
  })

  let input = {
    home: path.join(root, "home.js"),
    about: path.join(root, "about.js"),
    lazy: path.join(root, "lazy.js"),
    left: path.join(root, "left.js"),
    right: path.join(root, "right.js"),
  }

  let sharedConfig = {
    root,
    configFile: false,
    logLevel: "error",
    base: "/sprites/",
  } satisfies InlineConfig

  await build({
    ...sharedConfig,
    plugins: spritePlugins(),
    build: {
      outDir: "dist-client",
      manifest: true,
      minify: false,
      rollupOptions: { input },
    },
  })

  await build({
    ...sharedConfig,
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-ssr",
      minify: false,
      rollupOptions: { input },
    },
  })

  let client = await readOutput(root, "dist-client")
  let server = await readOutput(root, "dist-ssr")

  let clientCode = ""

  for (let [name, source] of client) {
    if (name.endsWith(".js")) clientCode += source
  }

  let sheets = [...client.entries()].filter(([name]) => name.endsWith(".svg"))
  let manifest = [...client.values()].find((source) => source.includes("route-sprite-"))

  assert.ok(manifest?.includes('"route-sprite-') || clientCode.includes("route-sprite-"))

  let home = await import(await outputHref(root, "dist-ssr", "home"))
  let about = await import(await outputHref(root, "dist-ssr", "about"))
  let lazy = await import(await outputHref(root, "dist-ssr", "lazy"))
  let left = await import(await outputHref(root, "dist-ssr", "left"))
  let right = await import(await outputHref(root, "dist-ssr", "right"))

  assert.equal(sheetPath(home.a), sheetPath(home.extra))
  assert.notEqual(sheetPath(home.a), sheetPath(home.shared))
  assert.notEqual(sheetPath(home.a), sheetPath(about.b))
  assert.equal(sheetPath(about.shared), sheetPath(home.shared))
  assert.equal(sheetPath(left.a), sheetPath(right.a))
  assert.equal(sheetPath(left.shared), sheetPath(left.a))
  assert.match(home.a, /^\/sprites\/assets\/route-sprite-[a-f0-9]{16}\.svg#icon-a$/)
  assert.match(lazy.c, /#icon-c$/)
  assert.equal(home.routeSpriteUrl(["home.js"]), sheetPath(home.a))
  assert.equal(home.routeSpriteUrl([path.join(root, "home.js")]), sheetPath(home.a))
  assert.equal(about.routeSpriteUrl(["about.js"]), sheetPath(about.b))
  assert.equal(home.routeSpriteUrl(["widget.js"]), sheetPath(home.shared))
  assert.equal(lazy.routeSpriteUrl(["lazy.js"]), sheetPath(lazy.c))
  assert.equal(home.routeSpriteUrl(["home.js", "about.js"]), "")

  function sheetSource(href: string) {
    let fileName = sheetPath(href).replace(/^\/sprites\//, "")
    let fromClient = client.get(fileName)
    let fromServer = server.get(fileName)

    assert.equal(fromClient, fromServer, fileName)
    assert.ok(fromClient, fileName)
    assert.ok(clientCode.includes(fileName), href)

    return fromClient
  }

  assert.deepEqual(symbolSet(sheetSource(home.a)), ["icon-a", "icon-extra"])
  assert.deepEqual(symbolSet(sheetSource(home.shared)), ["icon-shared"])
  assert.deepEqual(symbolSet(sheetSource(about.b)), ["icon-b"])
  assert.deepEqual(symbolSet(sheetSource(lazy.c)), ["icon-c"])
  assert.equal(sheetSource(left.a), sheetSource(right.shared))
  assert.equal(sheets.filter(([, source]) => source === sheetSource(left.a)).length, 1)
  assert.doesNotMatch(sheetSource(home.a), /id="icon-b"|id="icon-c"|id="icon-shared"/)
  assert.doesNotMatch(sheetSource(about.b), /id="icon-a"|id="icon-extra"|id="icon-c"/)
  assert.doesNotMatch(sheetSource(home.shared), /id="icon-a"|id="icon-b"|id="icon-c"/)
  assert.match(sheetSource(home.a), /M1 0h1v1z/)
  assert.match(sheetSource(home.a), /M5 0h1v1z/)
  assert.doesNotMatch(clientCode, /id="inline-svg-sprite"|#inline-svg-sprite/)
})

test("the dev server serves a route sheet and updates it when an icon changes", async (t) => {
  let { root, cleanup } = await createFixture(t, routeModules)

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  async function load(entry: string) {
    return server.ssrLoadModule(`/${entry}`)
  }

  async function fetchSheet(href: string) {
    let response = await fetch(new URL(sheetPath(href), origin))

    assert.equal(response.status, 200, href)
    assert.match(response.headers.get("Content-Type") ?? "", /image\/svg\+xml/)

    return response
  }

  let home = await load("home.js")
  let about = await load("about.js")
  let lazy = await load("lazy.js")
  let homeSheet = await (await fetchSheet(home.a)).text()
  let sharedSheet = await (await fetchSheet(home.shared)).text()
  let aboutSheet = await (await fetchSheet(about.b)).text()
  let lazySheet = await (await fetchSheet(lazy.c)).text()

  assert.match(home.a, /^\/__route_sheet\/[a-f0-9]{64}\.svg\?v=\d+#icon-a$/)
  assert.equal(home.routeSpriteUrl(["home.js"]), sheetPath(home.a).split("?")[0])

  let clientHelper = await loadClientRouteSheet(server)

  assert.equal(clientHelper.routeSpriteUrl(["home.js"]), sheetPath(home.a).split("?")[0])
  assert.equal(clientHelper.routeSpriteUrl(["missing.js"]), "")
  assert.deepEqual(symbolSet(homeSheet), ["icon-a", "icon-extra"])
  assert.deepEqual(symbolSet(sharedSheet), ["icon-shared"])
  assert.deepEqual(symbolSet(aboutSheet), ["icon-b"])
  assert.deepEqual(symbolSet(lazySheet), ["icon-c"])
  assert.doesNotMatch(homeSheet, /id="icon-b"|id="icon-c"|id="icon-shared"/)
  assert.match(homeSheet, /M1 0h1v1z/)

  let etag = (await fetchSheet(home.a)).headers.get("ETag")

  assert.ok(etag)

  let cached = await fetch(new URL(sheetPath(home.a), origin), {
    headers: { "If-None-Match": etag },
  })

  assert.equal(cached.status, 304)

  await fsp.writeFile(path.join(root, "a.svg"), svg("M9 9h1v1z"))
  await server.transformRequest("/a.svg")

  for (let mod of server.moduleGraph.idToModuleMap.values()) {
    if (mod.id?.includes("route-icon") || mod.url.includes("home.js"))
      server.moduleGraph.invalidateModule(mod)
  }

  let updated = await load("home.js")
  let updatedSheet = await (await fetchSheet(updated.a)).text()

  assert.match(updatedSheet, /M9 9h1v1z/)
  assert.match(updatedSheet, /id="icon-extra"/)
  assert.doesNotMatch(updatedSheet, /M1 0h1v1z/)

  await fsp.rm(path.join(root, "a.svg"))
  server.watcher.emit("unlink", path.join(root, "a.svg"))
  let removed = await (await fetchSheet(updated.a)).text()

  assert.doesNotMatch(removed, /id="icon-a"/)
  assert.match(removed, /id="icon-extra"/)
})

test("a lazy icon module leaves the eager route sheets separate", async (t) => {
  let { root } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "b.svg": icons["b.svg"],
    "c.svg": icons["c.svg"],
    "home.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__home = a;
    `,
    "about.js": `
      import b from "./b.svg";
      export { b };
      globalThis.__about = b;
    `,
    "lazy.js": `
      import c from "./c.svg";
      export { c };
      globalThis.__lazy = c;
    `,
    "entry.js": `
      import { a } from "./home.js";
      import { b } from "./about.js";
      export { a, b };
      export function loadLazy() { return import("./lazy.js"); }
      globalThis.__entry = { a, b };
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-lazy-routes",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-lazy-routes", "entry"))
  let files = await readOutput(root, "dist-lazy-routes")
  let sheets = [...files.entries()].filter(([name]) => name.endsWith(".svg"))

  assert.notEqual(sheetPath(entry.a), sheetPath(entry.b))
  assert.equal(sheets.length, 3)

  let homeSheet = files.get(sheetPath(entry.a).replace(/^\//, ""))
  let aboutSheet = files.get(sheetPath(entry.b).replace(/^\//, ""))

  assert.ok(homeSheet)
  assert.ok(aboutSheet)
  assert.deepEqual(symbolSet(homeSheet), ["icon-a"])
  assert.deepEqual(symbolSet(aboutSheet), ["icon-b"])
  assert.doesNotMatch(homeSheet, /id="icon-b"|id="icon-c"/)
  assert.doesNotMatch(aboutSheet, /id="icon-a"|id="icon-c"/)
  assert.equal(
    sheets.some(([, source]) => symbolSet(source).join() === "icon-c"),
    true,
  )
})

test("a lazy route keeps its private component icons", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "button.svg": svg("M6 0h1v1z"),
    "card.svg": svg("M7 0h1v1z"),
    "about.svg": icons["b.svg"],
    "button.js": `
      import button from "./button.svg";
      export { button };
    `,
    "card.js": `
      import card from "./card.svg";
      export { card };
    `,
    "home.js": `
      import { button } from "./button.js";
      import { card } from "./card.js";
      export { button, card };
      export { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
    `,
    "about.js": `
      import about from "./about.svg";
      export { about };
      export { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
    `,
    "entry.js": `
      export function loadHome() { return import("./home.js"); }
      export function loadAbout() { return import("./about.js"); }
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-lazy-page",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let files = await readOutput(root, "dist-lazy-page")

  let homeName = [...files.keys()].find(
    (name) => /(^|\/)home[-.]/.test(name) && /\.m?js$/.test(name),
  )

  let aboutName = [...files.keys()].find(
    (name) => /(^|\/)about[-.]/.test(name) && /\.m?js$/.test(name),
  )

  assert.ok(homeName)
  assert.ok(aboutName)

  let home = await import(pathToFileURL(path.join(root, "dist-lazy-page", homeName)).href)
  let about = await import(pathToFileURL(path.join(root, "dist-lazy-page", aboutName)).href)
  let homeSheet = files.get(sheetPath(home.button).replace(/^\//, ""))

  assert.equal(sheetPath(home.button), sheetPath(home.card))
  assert.equal(home.routeSpriteUrl(["home.js"]), sheetPath(home.button))
  assert.notEqual(sheetPath(home.button), sheetPath(about.about))
  assert.ok(homeSheet)
  assert.deepEqual(symbolSet(homeSheet), ["icon-button", "icon-card"])
  assert.doesNotMatch(homeSheet, /id="icon-about"/)

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)
  await server.ssrLoadModule("/entry.js")
  let devHome = await server.ssrLoadModule("/home.js")
  let devAbout = await server.ssrLoadModule("/about.js")
  let homeUrl = devHome.routeSpriteUrl(["home.js"])

  assert.notEqual(homeUrl, "")

  async function fetchSheet(href: string) {
    let response = await fetch(new URL(sheetPath(href), origin))

    assert.equal(response.status, 200, href)

    return response.text()
  }

  let devButtonSheet = await fetchSheet(devHome.button)
  let devCardSheet = await fetchSheet(devHome.card)
  let devHomeSheet = await fetchSheet(homeUrl)
  let devAboutSheet = await fetchSheet(devAbout.about)

  assert.deepEqual(symbolSet(devButtonSheet), ["icon-button", "icon-card"])
  assert.deepEqual(symbolSet(devCardSheet), ["icon-button", "icon-card"])
  assert.deepEqual(symbolSet(devHomeSheet), ["icon-button", "icon-card"])
  assert.deepEqual(symbolSet(devAboutSheet), ["icon-about"])
  assert.doesNotMatch(devHomeSheet, /id="icon-about"/)
})

test("a client build with emitAssets false keeps route sheets and drops source icons", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "photo.svg": icons["b.svg"],
    "entry.js": `
      import href from "./icon.svg";
      import photo from "./photo.svg?url";
      export { href, photo };
      globalThis.__entry = { href, photo };
    `,
  })

  let result = await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "emit-extra-asset",
        enforce: "pre",
        generateBundle() {
          this.emitFile({ type: "asset", fileName: "extra.txt", source: "extra" })
        },
      },
      ...spritePlugins(),
    ],
    build: {
      emitAssets: false,
      write: false,
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.ok("output" in result)
  assert.equal(
    result.output.some((file) => file.type === "asset" && file.fileName.includes("route-sprite-")),
    true,
  )
  assert.equal(
    result.output.some((file) => file.type === "asset" && file.fileName === "extra.txt"),
    false,
  )
})

test("an SSR build with emitAssets false keeps route sheets in the bundle", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let result = await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      emitAssets: false,
      write: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.ok("output" in result)
  assert.equal(
    result.output.some((file) => file.type === "asset" && file.fileName.includes("route-sprite-")),
    true,
  )
})

test("dev serves route sheets when base is relative", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let server = await createServer({
    root,
    base: "./",
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let entry = await server.ssrLoadModule("/entry.js")
  let response = await fetch(new URL(sheetPath(entry.href), origin))

  assert.equal(response.status, 200)
  assert.match(await response.text(), /id="icon-icon"/)
})

test("dev loads a dynamic icon beside an unresolved dynamic import", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "other.svg": icons["b.svg"],
    "lazy.js": "export const ready = true;\n",
    "entry.js": `
      export function loadMissing() { return import("./missing-mod.js"); }
      export function loadLazy() { return import("./lazy.js"); }
      export function loadIcon() { return import("./icon.svg"); }
      export function loadOther() { return import("./other.svg"); }
      export function loadHelper() {
        return import("virtual:@mcansh/vite-plugin-svg-sprite/route-sheet");
      }
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let entry = await server.ssrLoadModule("/entry.js")
  let icon = await entry.loadIcon()
  let other = await entry.loadOther()

  assert.match(icon.default, /#icon-icon$/)
  assert.match(other.default, /#icon-other$/)
  assert.equal(typeof (await entry.loadHelper()).routeSpriteUrl, "function")
  await assert.rejects(() => entry.loadMissing())
})

test("dev treats a broken importer as a static icon import", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/entry.js")
  await fsp.writeFile(path.join(root, "entry.js"), "export default (")
  await assert.rejects(() => server.transformRequest("/entry.js"))

  let icon = [...server.moduleGraph.idToModuleMap.keys()].find((id) => id.includes("route-icon"))

  assert.ok(icon)
  await server.transformRequest(icon)
})

test("dev ignores unlink events for files that are not loaded icons", async (t) => {
  let { root, cleanup } = await createFixture(t, routeModules)

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/home.js")
  server.watcher.emit("unlink", path.join(root, "missing.svg"))

  let home = await server.ssrLoadModule("/home.js")

  assert.match(home.a, /#icon-a$/)
})

test("a dynamic import of a script stays off the parent route sheet", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "lazy.js": "export const ready = true;\n",
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      export function loadLazy() { return import("./lazy.js"); }
      globalThis.__entry = href;
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-lazy-script",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-lazy-script", "entry"))

  assert.match(entry.href, /#icon-icon$/)
  assert.equal((await entry.loadLazy()).ready, true)
})

test("dev leaves an unresolved import out of the route graph", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      import "./missing.js";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("/entry.js").catch(() => null)

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)
})

test("a missing SVG import fails the route-sheet build", async (t) => {
  let { root } = await createFixture(t, {
    "entry.js": `
      import href from "./missing.svg";
      export { href };
    `,
  })

  await assert.rejects(() =>
    build({
      root,
      configFile: false,
      logLevel: "error",
      plugins: spritePlugins(),
      build: {
        ssr: true,
        write: false,
        rollupOptions: { input: path.join(root, "entry.js") },
      },
    }),
  )
})

test("a build with no SVG imports emits no route sheet", async (t) => {
  let { root } = await createFixture(t, {
    "entry.js": "export const ready = true;\nglobalThis.__ready = true;\n",
  })

  let result = await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: { write: false, rollupOptions: { input: path.join(root, "entry.js") } },
  })

  assert.ok("output" in result)
  assert.equal(
    result.output.some((file) => file.type === "asset" && file.fileName.includes("route-sprite-")),
    false,
  )
})

test("an absolute outDir still publishes the route sheet", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let outDir = path.join(root, "dist-absolute")

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir,
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-absolute", "entry"))

  assert.match(entry.href, /route-sprite-[a-f0-9]{16}\.svg#icon-icon$/)
})

test("a custom SVG query still joins the route sheet", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg?sprite";
      export { href };
      globalThis.__entry = href;
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-query",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-query", "entry"))

  assert.match(entry.href, /#icon-icon$/)
})

test("an external import stays out of the route graph", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import path from "node:path";
      import href from "./icon.svg";
      export { href, path };
      globalThis.__entry = href;
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-external",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js"), external: ["node:path"] },
    },
  })

  let entry = await import(await outputHref(root, "dist-external", "entry"))

  assert.match(entry.href, /#icon-icon$/)
})

test("dev honors an explicit watch cwd when an icon is removed", async (t) => {
  let { root, cleanup } = await createFixture(t, routeModules)

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: {
      host: "127.0.0.1",
      port: 0,
      hmr: false,
      watch: { cwd: root },
    },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/home.js")
  await fsp.rm(path.join(root, "a.svg"))
  server.watcher.emit("unlink", "a.svg")

  let home = await server.ssrLoadModule("/home.js")
  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let sheet = await (await fetch(new URL(sheetPath(home.extra), origin))).text()

  assert.doesNotMatch(sheet, /id="icon-a"/)
  assert.match(sheet, /id="icon-extra"/)
})

test("plain SVG queries stay asset imports in route-sheet mode", async (t) => {
  let { root } = await createFixture(t, {
    ...icons,
    "assets.js": `
      export { default as raw } from "./a.svg?raw";
      export { default as url } from "./a.svg?url";
      import href from "./b.svg";
      export { href };
      globalThis.__assets = href;
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-assets",
      rollupOptions: { input: path.join(root, "assets.js") },
    },
  })

  let assets = await import(await outputHref(root, "dist-assets", "assets"))

  assert.equal(assets.raw, icons["a.svg"])
  assert.match(assets.url, /^(?:data:image\/svg\+xml|\/.*\.svg)/)
  assert.match(assets.href, /#icon-b$/)
  assert.doesNotMatch(assets.href, /#icon-a$/)
})

test("a minified client build keeps the content-hashed sheet URL", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href, { symbolId } from "./icon.svg";
      export { href, symbolId };
      globalThis.__entry = { href, symbolId };
    `,
  })

  let result = await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: { write: false, rollupOptions: { input: path.join(root, "entry.js") } },
  })

  assert.ok("output" in result)

  let asset = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".svg"))
  let chunk = result.output.find((file) => file.type === "chunk" && file.isEntry)

  assert.ok(asset?.type === "asset")
  assert.ok(chunk?.type === "chunk")
  assert.match(asset.fileName, /^assets\/route-sprite-[a-f0-9]{16}\.svg$/)
  assert.deepEqual(symbolSet(String(asset.source)), ["icon-icon"])
  assert.match(chunk.code, new RegExp(asset.fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
  assert.match(chunk.code, /icon-icon/)
})

test("route sheets reject a symbol id override and still honor root svg attributes", async (t) => {
  assert.throws(
    () => svgSprite({ mode: "route-sheet", svgstoreOptions: { symbolAttrs: { id: "custom" } } }),
    /set the symbolId option instead of symbolAttrs.id/,
  )

  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let result = await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      svgSprite({
        mode: "route-sheet",
        symbolId: "icon-[name]",
        svgstoreOptions: { svgAttrs: { id: "route-sheet-root" } },
      }),
    ],
    build: { write: false, rollupOptions: { input: path.join(root, "entry.js") } },
  })

  assert.ok("output" in result)

  let asset = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".svg"))

  assert.ok(asset?.type === "asset")
  assert.match(String(asset.source), /id="route-sheet-root"/)
})

test("a dynamic icon import stays off the parent route sheet", async (t) => {
  let { root } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "c.svg": icons["c.svg"],
    "panel.js": `
      import a from "./a.svg";
      export { a };
      export function loadStar() { return import("./c.svg"); }
      globalThis.__panel = a;
    `,
    "home.js": `
      import { a, loadStar } from "./panel.js";
      export { a, loadStar };
      globalThis.__home = a;
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-dynamic",
      minify: false,
      rollupOptions: { input: path.join(root, "home.js") },
    },
  })

  let home = await import(await outputHref(root, "dist-dynamic", "home"))
  let star = await home.loadStar()
  let files = await readOutput(root, "dist-dynamic")
  let homeSheet = files.get(sheetPath(home.a).replace(/^\//, ""))
  let starSheet = files.get(sheetPath(star.default).replace(/^\//, ""))

  assert.notEqual(sheetPath(home.a), sheetPath(star.default))
  assert.deepEqual(symbolSet(homeSheet ?? ""), ["icon-a"])
  assert.deepEqual(symbolSet(starSheet ?? ""), ["icon-c"])
})

test("a dollar sign in a file name stays literal in the sheet fragment", async (t) => {
  let { root } = await createFixture(t, {
    "$&.svg": svg("M0 0h1v1z"),
    "entry.js": `
      import href, { symbolId } from "./$&.svg";
      export { href, symbolId };
      globalThis.__entry = { href, symbolId };
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [svgSprite({ mode: "route-sheet" })],
    build: {
      ssr: true,
      outDir: "dist-dollar",
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-dollar", "entry"))

  assert.match(entry.symbolId, /^icon-\$&-[0-9a-f]{16}$/)
  assert.equal(entry.href, entry.href.split("#")[0] + "#" + entry.symbolId)
})

test("a server entry that imports every route still emits one client sheet per route", async (t) => {
  let { root } = await createFixture(t, {
    ...icons,
    "blank.js": "export const ready = true;\n",
    "private.js": `
      import extra from "./extra.svg";
      export { extra };
    `,
    "home.js": `
      import a from "./a.svg";
      import { extra } from "./private.js";
      export { a, extra };
    `,
    "about.js": `
      import b from "./b.svg";
      export { b };
    `,
    "server.js": `
      import { a, extra } from "./home.js";
      import { b } from "./about.js";
      export { a, extra, b };
      globalThis.__server = { a, extra, b };
    `,
  })

  let builder = await createBuilder(
    {
      root,
      configFile: false,
      logLevel: "error",
      base: "/",
      plugins: spritePlugins(),
      builder: {},
      environments: {
        client: {
          build: {
            outDir: "dist-client",
            minify: false,
            emptyOutDir: true,
            rollupOptions: { input: path.join(root, "blank.js") },
          },
        },
        ssr: {
          build: {
            outDir: "dist-ssr",
            minify: false,
            emptyOutDir: true,
            rollupOptions: { input: path.join(root, "server.js") },
          },
        },
      },
    },
    false,
  )

  let ssrEnvironment = builder.environments.ssr
  let clientEnvironment = builder.environments.client

  if (!ssrEnvironment || !clientEnvironment) throw new Error("Expected client and ssr environments")

  await builder.build(ssrEnvironment)
  await builder.build(clientEnvironment)

  let server = await import(await outputHref(root, "dist-ssr", "server"))
  let client = await readOutput(root, "dist-client")

  assert.equal(sheetPath(server.a), sheetPath(server.extra))
  assert.notEqual(sheetPath(server.a), sheetPath(server.b))

  for (let href of [server.a, server.b]) {
    let fileName = sheetPath(href).replace(/^\//, "")
    let source = client.get(fileName)

    assert.ok(source, fileName)
    assert.match(source, /<symbol /)
  }

  let homeSheet = client.get(sheetPath(server.a).replace(/^\//, "")) ?? ""
  let aboutSheet = client.get(sheetPath(server.b).replace(/^\//, "")) ?? ""

  assert.match(homeSheet, /id="icon-a"/)
  assert.match(homeSheet, /id="icon-extra"/)
  assert.doesNotMatch(homeSheet, /id="icon-b"/)
  assert.match(aboutSheet, /id="icon-b"/)
  assert.doesNotMatch(aboutSheet, /id="icon-a"/)
})

test("duplicate symbol ids warn in a route-sheet build and in dev", async (t) => {
  let warnings: string[] = []
  let logger = createLogger("silent")
  let original = logger.warn.bind(logger)

  logger.warn = (message, options) => {
    warnings.push(String(message))
    original(message, options)
  }

  let { root, cleanup } = await createFixture(t, {
    "x/arrow.svg": svg("M0 0h1v1z"),
    "y/arrow.svg": svg("M1 0h1v1z"),
    "entry.js": `
      import x from "./x/arrow.svg";
      import y from "./y/arrow.svg";
      export { x, y };
      globalThis.__entry = { x, y };
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "warn",
    customLogger: logger,
    plugins: spritePlugins(),
    build: {
      ssr: true,
      write: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.match(warnings.join("\n"), /duplicate symbol id "icon-arrow"/)

  warnings.length = 0

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "warn",
    customLogger: logger,
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/entry.js")

  assert.match(warnings.join("\n"), /duplicate symbol id "icon-arrow"/)
})

test("a server build with emitAssets false still publishes route sheets to the client outDir", async (t) => {
  let { root } = await createFixture(t, {
    ...icons,
    "home.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__home = a;
    `,
  })

  let builder = await createBuilder(
    {
      root,
      configFile: false,
      logLevel: "error",
      plugins: spritePlugins(),
      builder: {},
      environments: {
        client: {
          build: {
            outDir: "dist-client",
            minify: false,
            emptyOutDir: true,
            rollupOptions: { input: path.join(root, "home.js") },
          },
        },
        ssr: {
          build: {
            outDir: "dist-ssr",
            minify: false,
            emitAssets: false,
            emptyOutDir: true,
            rollupOptions: { input: path.join(root, "home.js") },
          },
        },
      },
    },
    false,
  )

  let ssrEnvironment = builder.environments.ssr
  let clientEnvironment = builder.environments.client

  if (!ssrEnvironment || !clientEnvironment) throw new Error("Expected client and ssr environments")

  await builder.build(ssrEnvironment)
  await builder.build(clientEnvironment)

  let home = await import(await outputHref(root, "dist-ssr", "home"))
  let client = await readOutput(root, "dist-client")
  let fileName = sheetPath(home.a).replace(/^\//, "")

  assert.ok(client.get(fileName), fileName)
  assert.match(client.get(fileName) ?? "", /id="icon-a"/)
})

test("separate client and server builds publish an SSR-only sheet into the client outDir", async (t) => {
  let { root } = await createFixture(t, {
    ...icons,
    "client.js": "export const ready = true;\n",
    "server.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__server = a;
    `,
  })

  let shared = {
    root,
    configFile: false as const,
    logLevel: "error" as const,
    plugins: spritePlugins(),
  }

  await build({
    ...shared,
    build: {
      outDir: path.join(root, "dist/client"),
      minify: false,
      emptyOutDir: true,
      rollupOptions: { input: path.join(root, "client.js") },
    },
  })
  await build({
    ...shared,
    build: {
      ssr: path.join(root, "server.js"),
      outDir: "dist/server",
      minify: false,
      emptyOutDir: true,
    },
  })

  let server = await import(await outputHref(root, "dist/server", "server"))
  let client = await readOutput(root, "dist/client")
  let fileName = sheetPath(server.a).replace(/^\//, "")

  assert.ok(client.get(fileName), fileName)
  assert.match(client.get(fileName) ?? "", /id="icon-a"/)

  await fsp.rm(path.join(root, "dist"), { recursive: true, force: true })

  await build({
    ...shared,
    build: {
      ssr: path.join(root, "server.js"),
      outDir: "dist/server",
      minify: false,
      emptyOutDir: true,
    },
  })
  await build({
    ...shared,
    build: {
      outDir: "dist/client",
      minify: false,
      emptyOutDir: true,
      rollupOptions: { input: path.join(root, "client.js") },
    },
  })

  server = await import(await outputHref(root, "dist/server", "server"))
  client = await readOutput(root, "dist/client")
  fileName = sheetPath(server.a).replace(/^\//, "")

  assert.ok(client.get(fileName), fileName)
  assert.match(client.get(fileName) ?? "", /id="icon-a"/)
})

test("route-sheet ignores invalid client and server build records", async (t) => {
  let { root } = await createFixture(t, {
    ...icons,
    "client.js": "export const ready = true;\n",
    "server.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__server = a;
    `,
  })

  let cache = path.join(root, "node_modules/.vite/@mcansh/vite-plugin-route-sheet")

  let shared = {
    root,
    configFile: false as const,
    logLevel: "error" as const,
    plugins: spritePlugins(),
  }

  await fsp.mkdir(cache, { recursive: true })

  for (let body of [
    "{",
    "null",
    "[]",
    JSON.stringify({ root: path.join(root, "other"), outDir: path.join(root, "dist/client") }),
    JSON.stringify({ root, outDir: "" }),
    JSON.stringify({ root }),
  ]) {
    await fsp.writeFile(path.join(cache, "route-sheet-client.json"), body)
    await build({
      ...shared,
      build: {
        ssr: path.join(root, "server.js"),
        outDir: "dist/server",
        minify: false,
        emptyOutDir: true,
      },
    })
  }

  for (let body of [
    "{",
    "null",
    JSON.stringify({ root: path.join(root, "other"), sprites: {} }),
    JSON.stringify({ root, sprites: "nope" }),
    JSON.stringify({ root }),
  ]) {
    await fsp.writeFile(path.join(cache, "route-sheet-server.json"), body)
    await build({
      ...shared,
      build: {
        outDir: "dist/client",
        minify: false,
        emptyOutDir: true,
        rollupOptions: { input: path.join(root, "client.js") },
      },
    })
  }

  await fsp.writeFile(
    path.join(cache, "route-sheet-server.json"),
    JSON.stringify({
      root,
      sprites: {
        "assets/route-sprite-kept.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
        "assets/route-sprite-skipped.svg": 1,
      },
    }),
  )
  await build({
    ...shared,
    build: {
      outDir: "dist/client",
      minify: false,
      emptyOutDir: true,
      rollupOptions: { input: path.join(root, "client.js") },
    },
  })

  let client = await readOutput(root, "dist/client")

  assert.equal(
    client.get("assets/route-sprite-kept.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
  )
  assert.equal(client.has("assets/route-sprite-skipped.svg"), false)
})

test("dev records an empty import list when a module cannot be parsed", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    ...routeModules,
    "broken.js": "export default (",
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("/broken.js").catch(() => null)

  let home = await server.ssrLoadModule("/home.js")

  assert.match(home.a, /#icon-a$/)
})

test("dev hot-updates a changed icon and drops a deleted one", async (t) => {
  let { root, cleanup } = await createFixture(t, routeModules)
  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins,
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let home = await server.ssrLoadModule("/home.js")
  let sheetUrl = new URL(sheetPath(home.a).split("?")[0] ?? "", origin)
  let plugin = plugins.find((candidate) => candidate.hotUpdate)
  let hook = plugin?.hotUpdate

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler

  let context = {
    environment: server.environments.ssr,
    meta: {
      rollupVersion: "4.0.0",
      rolldownVersion: "1.3.4",
      viteVersion: "8.4.1",
      watchMode: true,
    },
    debug() {},
    info() {},
    warn() {},
    error(message: string | { message?: string }): never {
      throw new Error(typeof message === "string" ? message : (message.message ?? "plugin error"))
    },
  }

  await fsp.writeFile(path.join(root, "a.svg"), svg("M8 8h1v1z"))
  await handler.call(context, {
    type: "update",
    file: path.join(root, "a.svg"),
    timestamp: Date.now(),
    modules: [],
    read: async () => "",
    server,
  })

  let updated = await (await fetch(sheetUrl)).text()

  assert.match(updated, /M8 8h1v1z/)

  await fsp.rm(path.join(root, "a.svg"))
  await handler.call(context, {
    type: "delete",
    file: path.join(root, "a.svg"),
    timestamp: Date.now(),
    modules: [],
    read: async () => "",
    server,
  })
  await handler.call(context, {
    type: "update",
    file: path.join(root, "home.js"),
    timestamp: Date.now(),
    modules: [],
    read: async () => "",
    server,
  })

  let extraUrl = new URL(sheetPath(home.extra).split("?")[0] ?? "", origin)
  let removed = await (await fetch(extraUrl)).text()

  assert.doesNotMatch(removed, /id="icon-a"/)
  assert.match(removed, /id="icon-extra"/)
})

test("dev serves route sheets under a non-root base and honors cache validators", async (t) => {
  let { root, cleanup } = await createFixture(t, routeModules)

  let server = await createServer({
    root,
    base: "/sprites/",
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let home = await server.ssrLoadModule("/home.js")
  let sheet = new URL(sheetPath(home.a), origin)
  let first = await fetch(sheet)

  assert.equal(first.status, 200)

  let etag = first.headers.get("ETag")

  assert.ok(etag)

  let head = await fetch(sheet, { method: "HEAD", headers: { "If-None-Match": etag } })
  let star = await fetch(sheet, { headers: { "If-None-Match": "*" } })
  let post = await fetch(sheet, { method: "POST", headers: { "If-None-Match": "*" } })
  let missing = await fetch(new URL("/sprites/__route_sheet/" + "0".repeat(64) + ".svg", origin))
  let other = await fetch(new URL("/sprites/app.js", origin))

  assert.equal(head.status, 304)
  assert.equal(star.status, 304)
  assert.equal(post.status, 412)
  assert.equal(missing.status, 404)
  assert.notEqual(other.status, 200)
})

test("a client build keeps a relative base on the emitted sheet URL", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      import { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
      export { href, routeSpriteUrl };
      globalThis.__entry = href;
    `,
  })

  let warnings: string[] = []
  let logger = createLogger("silent")
  let originalWarn = logger.warn.bind(logger)

  logger.warn = (message, options) => {
    warnings.push(String(message))
    originalWarn(message, options)
  }

  await build({
    root,
    base: "./",
    configFile: false,
    logLevel: "warn",
    customLogger: logger,
    plugins: spritePlugins(),
    build: {
      outDir: "dist-client-relative",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.equal(
    warnings.some((message) => message.includes("__RS_URL_")),
    false,
  )

  let files = await readOutput(root, "dist-client-relative")
  let entryName = [...files.keys()].find((name) => name.endsWith(".js"))
  let entry = entryName ? (files.get(entryName) ?? "") : ""
  let sheet = [...files.keys()].find((name) => name.includes("route-sprite-"))

  assert.ok(entryName)
  assert.ok(sheet)
  assert.doesNotMatch(entry, /["']\/assets\/route-sprite-/)
  assert.match(entry, /new URL\(/)

  let pageUrl = pathToFileURL(path.join(root, "dist-client-relative", "index.html"))
  let moduleUrl = new URL(entryName, pageUrl)
  let resolved = new URL(path.posix.basename(sheet), moduleUrl)

  assert.equal(resolved.pathname.endsWith(`/${sheet}`), true)
  assert.match(entry, new RegExp(`\\\\"entry\\.js\\\\":\\\\"${path.posix.basename(sheet)}\\\\"`))
  assert.doesNotMatch(entry, /\/assets\/route-sprite-/)
})

test("a relative base and a relative outDir still emit a hashed sheet", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      import { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";
      export { href, routeSpriteUrl };
      globalThis.__entry = href;
    `,
  })

  await build({
    root,
    base: "./",
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-relative",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-relative", "entry"))

  assert.match(entry.href, /route-sprite-[a-f0-9]{16}\.svg#icon-icon$/)
})

test("dev drops a colliding icon that does not own the published symbol", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "x/arrow.svg": svg("M0 0h1v1z"),
    "y/arrow.svg": svg("M1 0h1v1z"),
    "entry.js": `
      import x from "./x/arrow.svg";
      import y from "./y/arrow.svg";
      export { x, y };
      globalThis.__entry = { x, y };
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.ssrLoadModule("/entry.js")

  await fsp.rm(path.join(root, "x/arrow.svg"))
  server.watcher.emit("unlink", path.join(root, "x/arrow.svg"))

  let entry = await server.ssrLoadModule("/entry.js")
  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let sheet = await (await fetch(new URL(sheetPath(entry.y), origin))).text()

  assert.match(sheet, /M1 0h1v1z/)
  assert.doesNotMatch(sheet, /M0 0h1v1z/)
})

test("dev checks a dynamic icon beside a dynamic script import", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "c.svg": icons["c.svg"],
    "lazy.js": "export const ready = true",
    "entry.js": `
      export function load() {
        return Promise.all([import("./lazy.js"), import("./c.svg")]);
      }
      globalThis.__entry = load;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let entry = await server.ssrLoadModule("/entry.js")
  let [, icon] = await entry.load()

  assert.match(icon.default, /#icon-c$/)
})

test("an SVG import stays unwrapped when it resolves to a non-SVG file", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "icon.js": 'export default "plain"',
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...spritePlugins(),
      {
        name: "resolve-svg-to-js",
        enforce: "pre",
        resolveId(id: string) {
          if (id.endsWith("/icon.svg") || id.endsWith("icon.svg")) return path.join(root, "icon.js")
        },
      },
    ],
    build: {
      ssr: true,
      outDir: "dist-plain",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-plain", "entry"))

  assert.equal(entry.href, "plain")
})

test("a second config resolve leaves an already patched asset plugin alone", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": 'import href from "./icon.svg"; export { href }',
  })

  let plugins = spritePlugins()

  let resolved = await resolveConfig(
    {
      root,
      configFile: false,
      logLevel: "error",
      plugins,
      build: { ssr: true, rollupOptions: { input: path.join(root, "entry.js") } },
    },
    "build",
  )

  let plugin = resolved.plugins.find(
    (candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet",
  )

  let hook = plugin?.configResolved

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler
  let asset = resolved.plugins.find((candidate) => candidate.name === "vite:asset")

  assert.ok(asset)

  let context = {
    meta: {
      rollupVersion: "4.0.0",
      rolldownVersion: "1.3.4",
      viteVersion: "8.4.1",
      watchMode: false,
    },
    debug() {},
    info() {},
    warn() {},
    error(message: string | { message?: string }): never {
      throw new Error(typeof message === "string" ? message : (message.message ?? "plugin error"))
    },
  }

  await handler.call(context, resolved)
  let patched = asset.generateBundle
  await handler.call(context, resolved)

  assert.equal(asset.generateBundle, patched)
})

test("config resolve patches an asset hook stored as an object", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": 'import href from "./icon.svg"; export { href }',
  })

  let resolved = await resolveConfig(
    {
      root,
      configFile: false,
      logLevel: "error",
      plugins: spritePlugins(),
      build: { ssr: true, rollupOptions: { input: path.join(root, "entry.js") } },
    },
    "build",
  )

  let asset = resolved.plugins.find((candidate) => candidate.name === "vite:asset")

  assert.ok(asset)
  assert.ok(asset.generateBundle)

  let current = asset.generateBundle
  let original = typeof current === "function" ? current : current.handler
  asset.generateBundle = { handler: original }

  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })
  let plugin = plugins.find((candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet")
  let hook = plugin?.configResolved

  assert.ok(hook)

  let handler = typeof hook === "function" ? hook : hook.handler

  let context = {
    meta: {
      rollupVersion: "4.0.0",
      rolldownVersion: "1.3.4",
      viteVersion: "8.4.1",
      watchMode: false,
    },
    debug() {},
    info() {},
    warn() {},
    error(message: string | { message?: string }): never {
      throw new Error(typeof message === "string" ? message : (message.message ?? "plugin error"))
    },
  }

  await handler.call(context, resolved)

  assert.notEqual(asset.generateBundle, original)
  assert.equal(typeof asset.generateBundle, "object")
})

test("route-sheet renderChunk ignores an output that never built a sheet", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })
  let plugin = plugins.find((candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet")
  let chunkHook = plugin?.renderChunk

  assert.ok(chunkHook)

  let handler = typeof chunkHook === "function" ? chunkHook : chunkHook.handler
  let sawMissingState = false

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...plugins,
      {
        name: "call-route-sheet-without-state",
        renderChunk(code, chunk, output, meta) {
          let result = handler.call(this, code, chunk, { ...output, dir: "missing-state" }, meta)
          sawMissingState = result === undefined

          handler.call(
            this,
            `${code}\nroute-sprite-probe.svg`,
            { ...chunk, viteMetadata: undefined },
            output,
            meta,
          )

          return null
        },
      },
    ],
    build: {
      ssr: true,
      outDir: "dist-missing-state",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.equal(sawMissingState, true)
})

test("route-sheet closeBundle skips publishing when the client outDir is missing", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": 'import href from "./icon.svg"; export { href }',
  })

  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })
  let plugin = plugins.find((candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet")
  let closeHook = plugin?.closeBundle

  assert.ok(closeHook)

  let handler = typeof closeHook === "function" ? closeHook : closeHook.handler
  let skipped = false

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...plugins,
      {
        name: "call-route-sheet-without-client-out",
        closeBundle() {
          let top = this.environment.getTopLevelConfig()
          let client = top.environments.client
          delete top.environments.client

          try {
            handler.call(this)
            skipped = true
          } finally {
            if (client) top.environments.client = client
          }
        },
      },
    ],
    build: {
      ssr: true,
      outDir: "dist-no-client-out",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.equal(skipped, true)
})

test("route-sheet renderStart returns when the command is serve", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": 'import href from "./icon.svg"; export { href }',
  })

  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })
  let plugin = plugins.find((candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet")
  let startHook = plugin?.renderStart

  assert.ok(startHook)

  let handler = typeof startHook === "function" ? startHook : startHook.handler
  let started = false

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...plugins,
      {
        name: "call-route-sheet-render-start-on-serve",
        renderStart(output, input) {
          let config = this.environment.getTopLevelConfig()
          let command = config.command
          Object.defineProperty(config, "command", { configurable: true, value: "serve" })

          try {
            handler.call(this, output, input)
            started = true
          } finally {
            Object.defineProperty(config, "command", { configurable: true, value: command })
          }
        },
      },
    ],
    build: {
      ssr: true,
      outDir: "dist-serve-render-start",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.equal(started, true)
})

test("route-sheet renderStart skips modules with no info and no dynamic import list", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })
  let plugin = plugins.find((candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet")
  let startHook = plugin?.renderStart

  assert.ok(startHook)

  let handler = typeof startHook === "function" ? startHook : startHook.handler

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...plugins,
      {
        name: "call-route-sheet-with-sparse-module-info",
        async renderStart(output, input) {
          let missingInfo = Object.assign(Object.create(this), {
            getModuleInfo() {
              return null
            },
          })

          await handler.call(missingInfo, { ...output, dir: "missing-info" }, input)

          let withoutDynamic = Object.assign(Object.create(this), {
            getModuleInfo: (id: string) => {
              let info = this.getModuleInfo(id)

              if (!info) return null

              return {
                id: info.id,
                code: info.code,
                meta: info.meta,
                importedIds: info.importedIds,
                dynamicallyImportedIds: undefined,
              }
            },
          })

          await handler.call(withoutDynamic, { ...output, dir: "no-dynamic" }, input)

          let mixedDynamic = Object.assign(Object.create(this), {
            getModuleInfo: (id: string) => {
              let info = this.getModuleInfo(id)

              if (id.endsWith("missing-dynamic.js")) return null

              if (id.endsWith("empty-dynamic.js")) {
                return {
                  id,
                  code: null,
                  meta: {},
                  importedIds: [],
                  dynamicallyImportedIds: [],
                }
              }

              if (id.endsWith("lazy.js")) {
                return {
                  id,
                  code: "export const ready = true",
                  meta: {},
                  importedIds: [],
                  dynamicallyImportedIds: [],
                }
              }

              if (!info) return null

              if (!id.endsWith("entry.js")) return info

              return {
                id: info.id,
                code: info.code,
                meta: info.meta,
                importedIds: info.importedIds,
                dynamicallyImportedIds: [
                  path.join(root, "icon.svg"),
                  "\0virtual:route-sheet-other",
                  path.join(root, "missing-dynamic.js"),
                  path.join(root, "empty-dynamic.js"),
                  path.join(root, "lazy.js"),
                ],
              }
            },
          })

          await handler.call(mixedDynamic, { ...output, dir: "mixed-dynamic" }, input)
        },
      },
    ],
    build: {
      ssr: true,
      outDir: "dist-sparse-info",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })
})

test("dev matches a dynamic icon when resolve returns the virtual module", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "c.svg": icons["c.svg"],
    "entry.js": `
      export function load() {
        return import("./c.svg");
      }
      globalThis.__entry = load;
    `,
  })

  let file = normalizePath(path.join(root, "c.svg"))

  let key = createHash("sha256")
    .update(JSON.stringify(["entry.js", "c.svg", file]))
    .digest("hex")

  let virtualId = `\0virtual:@mcansh/vite-plugin-svg-sprite/route-icon/${key}`

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...spritePlugins(),
      {
        name: "resolve-dynamic-icon-to-virtual",
        enforce: "post",
        resolveId(id: string) {
          if (id === "./c.svg" || id.endsWith("/c.svg") || id.endsWith("c.svg")) return virtualId
        },
      },
    ],
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let entry = await server.ssrLoadModule("/entry.js")
  let icon = await entry.load()

  assert.match(icon.default, /#icon-c$/)
})

test("dev serves a stale sheet after its icons are gone", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let entry = await server.ssrLoadModule("/entry.js")
  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let sheetUrl = new URL(sheetPath(entry.href), origin)
  let before = await fetch(sheetUrl)

  assert.equal(before.status, 200)

  await fsp.rm(path.join(root, "icon.svg"))
  await fsp.writeFile(path.join(root, "entry.js"), "export const href = ''\n")
  server.watcher.emit("unlink", path.join(root, "icon.svg"))
  server.moduleGraph.invalidateAll()
  await server.ssrLoadModule("/entry.js?reload")

  let after = await fetch(sheetUrl)
  let body = await after.text()

  assert.equal(after.status, 200)
  assert.doesNotMatch(body, /id="icon-icon"/)
})

test("dev middleware serves a sheet when the resolved base is relative", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let entry = await server.ssrLoadModule("/entry.js")
  let origin = server.resolvedUrls?.local[0]

  assert.ok(origin)

  let sheet = await fetch(new URL(sheetPath(entry.href), origin))

  assert.equal(sheet.status, 200)

  let previousBase = server.config.base
  Object.defineProperty(server.config, "base", { configurable: true, value: "./" })

  try {
    let relative = await fetch(new URL(sheetPath(entry.href), origin))

    assert.equal(relative.status, 200)
  } finally {
    Object.defineProperty(server.config, "base", { configurable: true, value: previousBase })
  }
})

test("route-sheet renderStart falls back when the environment is missing", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": `
      import href from "./icon.svg";
      export { href };
      globalThis.__entry = href;
    `,
  })

  let plugins = svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })
  let plugin = plugins.find((candidate) => candidate.name === "@mcansh/vite-plugin-route-sheet")
  let startHook = plugin?.renderStart

  assert.ok(startHook)

  let handler = typeof startHook === "function" ? startHook : startHook.handler

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: [
      ...plugins,
      {
        name: "call-route-sheet-without-environment",
        async renderStart(output, input) {
          let withoutEnvironment = Object.assign(Object.create(this), {
            environment: undefined,
          })

          await handler.call(withoutEnvironment, { ...output, dir: "no-environment" }, input)

          let withoutIconMeta = Object.assign(Object.create(this), {
            getModuleInfo: (id: string) => {
              let info = this.getModuleInfo(id)

              if (!info) return null

              return {
                id: info.id,
                code: info.code,
                meta: {},
                importedIds: info.importedIds,
                dynamicallyImportedIds: info.dynamicallyImportedIds,
              }
            },
          })

          await handler.call(withoutIconMeta, { ...output, dir: "no-icon-meta" }, input)
        },
      },
    ],
    build: {
      ssr: true,
      outDir: "dist-no-environment",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })
})

test("a write false build leaves route sheets off disk", async (t) => {
  let { root } = await createFixture(t, {
    "icon.svg": icons["a.svg"],
    "entry.js": 'import href from "./icon.svg"; export { href }',
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      write: false,
      outDir: "dist-nowrite",
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  assert.equal(
    await fsp.stat(path.join(root, "dist-nowrite")).then(
      () => true,
      () => false,
    ),
    false,
  )
})

test("a static SVG import keeps its route sheet when the same icon is also dynamic", async (t) => {
  let { root } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "b.svg": icons["b.svg"],
    "entry.js": `
      import a from "./a.svg";
      import b from "./b.svg";
      export { a, b };
      export function loadA() { return import("./a.svg"); }
      globalThis.__entry = { a, b };
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-static-dynamic",
      minify: false,
      rollupOptions: { input: path.join(root, "entry.js") },
    },
  })

  let entry = await import(await outputHref(root, "dist-static-dynamic", "entry"))
  let files = await readOutput(root, "dist-static-dynamic")
  let sheet = files.get(sheetPath(entry.a).replace(/^\//, ""))

  assert.equal(sheetPath(entry.a), sheetPath(entry.b))
  assert.deepEqual(symbolSet(sheet ?? ""), ["icon-a", "icon-b"])
})

test("an icon-bearing layout beside the router keeps separate route sheets", async (t) => {
  let { root } = await createFixture(t, {
    "layout.svg": icons["extra.svg"],
    "a.svg": icons["a.svg"],
    "b.svg": icons["b.svg"],
    "layout.js": `
      import layout from "./layout.svg";
      export { layout };
      globalThis.__layout = layout;
    `,
    "home.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__home = a;
    `,
    "about.js": `
      import b from "./b.svg";
      export { b };
      globalThis.__about = b;
    `,
    "router.js": `
      export { a } from "./home.js";
      export { b } from "./about.js";
    `,
    "server.js": `
      export { layout } from "./layout.js";
      export { a, b } from "./router.js";
    `,
  })

  await build({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    build: {
      ssr: true,
      outDir: "dist-layout",
      minify: false,
      rollupOptions: { input: path.join(root, "server.js") },
    },
  })

  let server = await import(await outputHref(root, "dist-layout", "server"))
  let files = await readOutput(root, "dist-layout")
  let homeSheet = files.get(sheetPath(server.a).replace(/^\//, ""))
  let aboutSheet = files.get(sheetPath(server.b).replace(/^\//, ""))

  assert.notEqual(sheetPath(server.a), sheetPath(server.b))
  assert.deepEqual(symbolSet(homeSheet ?? ""), ["icon-a"])
  assert.deepEqual(symbolSet(aboutSheet ?? ""), ["icon-b"])
})

test("a browser helper loaded before a route still resolves that route sheet", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "home.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__home = a;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("virtual:@mcansh/vite-plugin-svg-sprite/route-sheet")
  let home = await server.ssrLoadModule("/home.js")
  let helper = await loadClientRouteSheet(server)

  assert.equal(helper.routeSpriteUrl(["home.js"]), sheetPath(home.a).split("?")[0])
})

test("a running browser helper sees the route sheet after a lazy import", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "home.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__home = a;
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0 },
  })

  cleanup(() => server.close())
  await server.listen()

  let address = server.httpServer?.address()
  let port = typeof address === "object" && address ? address.port : 0

  let resolveUpdated = () => {}

  let updated = new Promise<void>((resolve) => {
    resolveUpdated = resolve
  })

  let socket = new WebSocket(`ws://127.0.0.1:${port}/`, "vite-hmr")

  socket.addEventListener("message", (event) => {
    if (String(event.data).includes("route-sheet-manifest")) resolveUpdated()
  })
  cleanup(() => socket.close())
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve())
    socket.addEventListener("error", () => reject(new Error("Vite HMR socket failed")))
  })

  let helper = await loadClientRouteSheet(server)

  assert.equal(helper.routeSpriteUrl(["home.js"]), "")

  let home = await server.ssrLoadModule("/home.js")

  await updated

  let manifest = await server.transformRequest(
    "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet-manifest",
  )

  assert.ok(manifest?.code)

  let manifestFile = path.join(root, "route-sheet-manifest-update.mjs")

  let manifestCode = manifest.code
    .replace(/import\s*\{[^}]*\}\s*from\s*["']\/@vite\/client["'];?/g, "")
    .replace(/import\.meta\.hot\s*=\s*[^;]+;/g, "")
    .replace(/if\s*\(import\.meta\.hot\)\s*\{[\s\S]*?\n\}/g, "")

  await fsp.writeFile(manifestFile, manifestCode)
  await import(`${pathToFileURL(manifestFile).href}?update=1`)

  assert.equal(helper.routeSpriteUrl(["home.js"]), sheetPath(home.a).split("?")[0])
})

test("a lazy route import publishes the sheet before the import resolves", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "plain.js": `export const n = 1;\n`,
    "worker.js": `
      import a from "./a.svg";
      self.postMessage(a);
    `,
    "card.js": `
      import a from "./a.svg";
      export { a };
    `,
    "route.js": `
      import { a } from "./card.js";
      export { a };
    `,
    "home.js": `
      import a from "./a.svg";
      export { a };
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0 },
  })

  cleanup(() => server.close())
  await server.listen()

  let helper = await loadClientRouteSheet(server)

  assert.equal(helper.routeSpriteUrl(["home.js"]), "")

  let home = await server.transformRequest("/home.js")

  assert.ok(home?.code)

  let iconSpecifier = home.code.match(/from "([^"]*route-icon[^"]*)"/)?.[1]

  assert.ok(iconSpecifier)

  let icon = await server.transformRequest(
    iconSpecifier.startsWith("/@id/__x00__")
      ? `\0${iconSpecifier.slice("/@id/__x00__".length)}`
      : iconSpecifier,
  )

  assert.ok(icon?.code)

  let svgSpecifier = icon.code.match(/from "([^"]*a\.svg[^"]*)"/)?.[1]

  assert.ok(svgSpecifier)

  let svg = await server.transformRequest(svgSpecifier)

  assert.ok(svg?.code)

  let dir = await fsp.mkdtemp(path.join(os.tmpdir(), "route-sheet-lazy-"))

  cleanup(() => fsp.rm(dir, { recursive: true, force: true }))

  let stripClient = (code: string) =>
    code
      .replace(/import\s*\{[^}]*\}\s*from\s*["']\/@vite\/client["'];?/g, "")
      .replace(/import\.meta\.hot\s*=\s*[^;]+;/g, "")
      .replace(/if\s*\(import\.meta\.hot\)\s*\{[\s\S]*?\n\}/g, "")
      .replace(/if\s*\(import\.meta\.hot\)\s*import\.meta\.hot\.accept\(\);?/g, "")

  let svgFile = path.join(dir, "a.mjs")
  let iconFile = path.join(dir, "icon.mjs")
  let homeFile = path.join(dir, "home.mjs")

  await fsp.writeFile(svgFile, stripClient(svg.code))
  await fsp.writeFile(
    iconFile,
    stripClient(icon.code).replace(svgSpecifier, pathToFileURL(svgFile).href),
  )

  let manifest = await server.transformRequest(
    "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet-manifest?t=1",
  )

  assert.ok(manifest?.code)

  let manifestFile = path.join(dir, "manifest.mjs")

  await fsp.writeFile(manifestFile, stripClient(manifest.code))

  let homeCode = stripClient(home.code)
    .replace(iconSpecifier, pathToFileURL(iconFile).href)
    .replace(
      /await import\(\/\* @vite-ignore \*\/ __vite__injectQuery\("[^"]+" \+ Date\.now\(\), 'import'\)\)/,
      `await import(${JSON.stringify(pathToFileURL(manifestFile).href)})`,
    )

  await fsp.writeFile(homeFile, homeCode)

  let loaded = await import(pathToFileURL(homeFile).href)

  assert.equal(helper.routeSpriteUrl(["home.js"]), sheetPath(loaded.a).split("?")[0])

  let plain = await server.transformRequest("/plain.js")

  assert.ok(plain?.code)
  assert.equal(plain.code.includes("route-sheet-manifest"), false)

  let card = await server.transformRequest("/card.js")

  assert.ok(card?.code)
  assert.equal(card.code.includes("route-sheet-manifest"), true)

  let route = await server.transformRequest("/route.js")

  assert.ok(route?.code)
  assert.equal(route.code.includes("route-sheet-manifest"), true)

  let worker = await server.transformRequest("/worker.js?worker_file&type=classic")

  assert.ok(worker?.code)
  assert.equal(worker.code.includes("route-sheet-manifest"), false)
})

test("a cached icon component still publishes the sheet for a later route import", async (t) => {
  let { root, cleanup } = await createFixture(t, {
    "a.svg": icons["a.svg"],
    "card.js": `
      import a from "./a.svg";
      export { a };
    `,
    "route.js": `
      export { a } from "./card.js";
    `,
  })

  let server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    plugins: spritePlugins(),
    server: { host: "127.0.0.1", port: 0, hmr: false },
  })

  cleanup(() => server.close())
  await server.listen()

  let helper = await loadClientRouteSheet(server)
  let card = await server.transformRequest("/card.js")

  assert.ok(card?.code)

  let iconSpecifier = card.code.match(/from "([^"]*route-icon[^"]*)"/)?.[1]

  assert.ok(iconSpecifier)

  let icon = await server.transformRequest(
    iconSpecifier.startsWith("/@id/__x00__")
      ? `\0${iconSpecifier.slice("/@id/__x00__".length)}`
      : iconSpecifier,
  )

  assert.ok(icon?.code)

  let svgSpecifier = icon.code.match(/from "([^"]*a\.svg[^"]*)"/)?.[1]

  assert.ok(svgSpecifier)

  let svg = await server.transformRequest(svgSpecifier)

  assert.ok(svg?.code)

  let dir = await fsp.mkdtemp(path.join(os.tmpdir(), "route-sheet-cached-"))

  cleanup(() => fsp.rm(dir, { recursive: true, force: true }))

  let stripClient = (code: string) =>
    code
      .replace(/import\s*\{[^}]*\}\s*from\s*["']\/@vite\/client["'];?/g, "")
      .replace(/import\.meta\.hot\s*=\s*[^;]+;/g, "")
      .replace(/if\s*\(import\.meta\.hot\)\s*\{[\s\S]*?\n\}/g, "")
      .replace(/if\s*\(import\.meta\.hot\)\s*import\.meta\.hot\.accept\(\);?/g, "")

  let svgFile = path.join(dir, "a.mjs")
  let iconFile = path.join(dir, "icon.mjs")
  let cardFile = path.join(dir, "card.mjs")
  let routeFile = path.join(dir, "route.mjs")
  let manifestFile = path.join(dir, "manifest.mjs")

  await fsp.writeFile(svgFile, stripClient(svg.code))
  await fsp.writeFile(
    iconFile,
    stripClient(icon.code).replace(svgSpecifier, pathToFileURL(svgFile).href),
  )

  let publish = (code: string, manifestHref: string) =>
    stripClient(code).replace(
      /await import\(\/\* @vite-ignore \*\/ __vite__injectQuery\("[^"]+" \+ Date\.now\(\), 'import'\)\)/,
      `await import(${JSON.stringify(manifestHref)})`,
    )

  let cardManifest = await server.transformRequest(
    "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet-manifest?t=1",
  )

  assert.ok(cardManifest?.code)
  await fsp.writeFile(manifestFile, stripClient(cardManifest.code))

  await fsp.writeFile(
    cardFile,
    publish(
      card.code.replace(iconSpecifier, pathToFileURL(iconFile).href),
      pathToFileURL(manifestFile).href,
    ),
  )

  let loadedCard = await import(pathToFileURL(cardFile).href)

  assert.equal(helper.routeSpriteUrl(["card.js"]), sheetPath(loadedCard.a).split("?")[0])

  let route = await server.transformRequest("/route.js")

  assert.ok(route?.code)

  let cardSpecifier = route.code.match(/from "([^"]*card\.js[^"]*)"/)?.[1]

  assert.ok(cardSpecifier)

  let routeManifest = await server.transformRequest(
    "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet-manifest?t=2",
  )

  assert.ok(routeManifest?.code)

  let routeManifestFile = path.join(dir, "route-manifest.mjs")

  await fsp.writeFile(routeManifestFile, stripClient(routeManifest.code))
  await fsp.writeFile(
    routeFile,
    publish(
      route.code.replace(cardSpecifier, pathToFileURL(cardFile).href),
      pathToFileURL(routeManifestFile).href,
    ),
  )

  let loadedRoute = await import(`${pathToFileURL(routeFile).href}?route`)

  let routeUrl = helper.routeSpriteUrl(["route.js"])

  assert.match(routeUrl, /^\/__route_sheet\/[0-9a-f]+\.svg$/)
  assert.equal(routeUrl, helper.routeSpriteUrl(["card.js"]))
  assert.equal(sheetPath(loadedRoute.a).startsWith("/__route_sheet/"), true)
})

test("closing dev keeps the client build record for the next server build", async (t) => {
  let { root } = await createFixture(t, {
    "client.js": "export const ready = true;\n",
    "server.js": `
      import a from "./a.svg";
      export { a };
      globalThis.__server = a;
    `,
    "a.svg": icons["a.svg"],
  })

  let shared = {
    root,
    configFile: false as const,
    logLevel: "error" as const,
    plugins: spritePlugins(),
  }

  await build({
    ...shared,
    build: {
      outDir: "dist/client",
      minify: false,
      emptyOutDir: true,
      rollupOptions: { input: path.join(root, "client.js") },
    },
  })

  let server = await createServer({
    ...shared,
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  await server.listen()
  await server.close()

  await build({
    ...shared,
    build: {
      ssr: path.join(root, "server.js"),
      outDir: "dist/server",
      minify: false,
      emptyOutDir: true,
    },
  })

  let rendered = await import(await outputHref(root, "dist/server", "server"))
  let client = await readOutput(root, "dist/client")
  let fileName = sheetPath(rendered.a).replace(/^\//, "")

  assert.ok(client.get(fileName), fileName)
  assert.match(client.get(fileName) ?? "", /id="icon-a"/)
})

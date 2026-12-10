import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import * as fsp from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import type { TestContext } from "node:test"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

import * as css from "css-tree"
import fc from "fast-check"
import type { XastParent } from "svgo"
import { optimize, querySelectorAll } from "svgo"
import type { InlineConfig, Manifest } from "vite"
import { build, createBuilder, createLogger, createServer } from "vite"

import * as pluginExports from "../index.ts"
import { svgSprite } from "../index.ts"
import { fileOps } from "./file-ops.ts"
import { symbolDigest } from "./symbol-id.ts"

type BuildWatcher = Extract<Awaited<ReturnType<typeof build>>, { on: unknown }>

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
const firstCollidingIcon = "set28154/shared.svg"
const secondCollidingIcon = "set68027/shared.svg"
const sharedHashPrefix = "20c6a061"

const entry = `
  import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite";
  document.body.innerHTML = '<svg><use href="' + spriteUrl + '#icon-kept" /></svg>';
`

async function createFixture(t: TestContext, files: Record<string, string>) {
  let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "vite-svg-sprite-")))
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

  return {
    config: {
      root,
      configFile: false,
      logLevel: "silent",
      plugins: svgSprite({ symbolId: "icon-[name]" }),
      build: {
        rollupOptions: {
          input: path.join(root, "entry.js"),
          output: { assetFileNames: "[name][extname]" },
        },
      },
    } satisfies InlineConfig,
    cleanup: (fn: () => Promise<void> | void) => {
      cleanups.push(fn)
    },
    readSprite: () => fsp.readFile(path.join(root, "dist/sprite.svg"), "utf8"),
    writeEntry: (code: string) => fsp.writeFile(path.join(root, "entry.js"), code),
  }
}

function nextBuild(watcher: BuildWatcher) {
  return new Promise<void>((resolve, reject) => {
    let onEvent: Parameters<typeof watcher.on<"event">>[1] = (event) => {
      if (event.code === "ERROR") {
        watcher.off("event", onEvent)
        reject(event.error)
      } else if (event.code === "END") {
        watcher.off("event", onEvent)
        resolve()
      }
    }

    watcher.on("event", onEvent)
  })
}

test("build includes icons from side-effect imports and unused eager SVG globs", async (t) => {
  let { config, readSprite } = await createFixture(t, {
    "entry.js": `
      import "./kept.svg";
      import.meta.glob("./glob/*.svg", { eager: true });
      ${entry}
    `,
    "kept.svg": svg,
    "glob/eager.svg": svg,
  })

  await build(config)

  let sprite = await readSprite()
  assert.match(sprite, /id="icon-kept"/)
  assert.match(sprite, /id="icon-eager"/)
})

test("build and dev sprites keep styles and references with their own symbol", async (t) => {
  let icon = (
    color: string,
  ) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" aria-labelledby="label" aria-describedby="description">
    <title id="label">Label</title><desc id="description">Description</desc>
    <style>
      :root { --paint: url(#paint); }
      @supports (fill: red) { svg &gt; [class^=cls] { fill: var(--paint); } }
      [id^=pai] stop { stop-color: ${color}; }
      #shape { animation: 1s linear paused both pulse; }
      @keyframes pulse { from, to { opacity: .5; } }
    </style>
    <defs><linearGradient id="paint"><stop offset="0"/><stop offset="1"/></linearGradient></defs>
    <rect id="shape" class="cls-1" width="20" height="20" stroke="url( #paint )" style="fill:url( '#paint' )"/>
    <use href="#shape"/>
  </svg>`

  let { config, cleanup, readSprite } = await createFixture(t, {
    "entry.js": 'import "./red.svg"; import "./blue.svg"; import "./_svg0.svg";',
    "red.svg": icon("red"),
    "blue.svg": icon("blue"),
    "_svg0.svg": svg,
  })

  let resolvedConfig = { ...config, plugins: svgSprite({ symbolId: "[name]" }) }

  await build(resolvedConfig)
  let output = await readSprite()

  let server = await createServer({
    ...resolvedConfig,
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  for (let name of ["red", "blue", "_svg0"]) await server.transformRequest(`/${name}.svg`)
  let serverUrl = server.resolvedUrls?.local[0]
  assert.ok(serverUrl)
  let response = await fetch(new URL("/assets/sprite.svg", serverUrl))
  assert.equal(response.status, 200)
  assert.equal(await response.text(), output)

  optimize(output, {
    plugins: [
      {
        name: "inspectSprite",
        fn(root) {
          let elements = (parent: XastParent, query: string) =>
            querySelectorAll(parent, query).filter((node) => node.type === "element")

          let ids = elements(root, "[id]").map((node) => node.attributes.id)
          assert.equal(new Set(ids).size, ids.length, "public IDs also reserve their names")
          let animationNames = new Set<string>()

          for (let color of ["red", "blue"]) {
            let [symbol] = elements(root, `symbol[id=${color}]`)
            assert.ok(symbol)
            let [gradient] = elements(symbol, "defs linearGradient")
            let [rect] = elements(symbol, "rect.cls-1")
            let [use] = elements(symbol, "use")
            let [title] = elements(symbol, "title")
            let [desc] = elements(symbol, "desc")
            assert.ok(gradient && rect && use && title && desc)
            assert.equal(symbol.attributes["aria-labelledby"], title.attributes.id)
            assert.equal(symbol.attributes["aria-describedby"], desc.attributes.id)
            assert.equal(rect.attributes.stroke, `url(#${gradient.attributes.id})`)
            assert.equal(rect.attributes.style, `fill:url(#${gradient.attributes.id})`)
            assert.equal(use.attributes.href, `#${rect.attributes.id}`)

            let [style] = elements(symbol, "style")
            assert.ok(style)

            let text = style.children
              .map((child) => (child.type === "text" || child.type === "cdata" ? child.value : ""))
              .join("")

            let stylesheet = css.parse(text)
            let paintedStops = 0
            let conditionalRects = 0
            let animationName = ""
            css.walk(stylesheet, {
              visit: "Rule",
              enter(rule) {
                if (rule.prelude?.type !== "SelectorList") return
                let selector = css.generate(rule.prelude)
                let declaration = css.generate(rule.block)

                if (declaration === `{stop-color:${color}}`) {
                  paintedStops = elements(root, selector).length
                  assert.deepEqual(elements(root, selector), elements(gradient, "stop"))
                }

                if (declaration === "{fill:var(--paint)}") {
                  assert.equal(this.atrule?.name, "supports")
                  conditionalRects = elements(root, selector).length
                  assert.deepEqual(elements(root, selector), [rect])
                }

                if (declaration.startsWith("{animation:")) {
                  assert.deepEqual(elements(root, selector), [rect])
                  animationName = declaration.match(/both ([^}]+)/)?.[1] ?? ""
                }
              },
            })
            assert.equal(paintedStops, 2)
            assert.equal(conditionalRects, 1)
            assert.ok(animationName)
            assert.ok(text.includes(`@keyframes ${animationName}{`))
            animationNames.add(animationName)
          }

          assert.equal(animationNames.size, 2)
        },
      },
    ],
  })
})

test("unconditional styles still paint when a browser ignores external sprite stylesheets", async (t) => {
  let icon = (color: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg"><style>.shape{fill:${color}}</style><rect class="shape" width="10" height="10"/><circle class="shape" r="3"/></svg>`

  let { config, readSprite } = await createFixture(t, {
    "entry.js": 'import "./red.svg"; import "./blue.svg";',
    "red.svg": icon("red"),
    "blue.svg": icon("blue"),
  })

  await build(config)
  optimize(await readSprite(), {
    plugins: [
      {
        name: "inspectInlineStyles",
        fn(root) {
          for (let color of ["red", "blue"]) {
            let paintedElements = querySelectorAll(root, `#icon-${color} .shape`)
            assert.equal(paintedElements.length, 2)

            for (let element of paintedElements) {
              assert.equal(element.type === "element" && element.attributes.style, `fill:${color}`)
            }
          }
        },
      },
    ],
  })
})

test("svgstore options still control root attributes and opt out of ID rewriting", async (t) => {
  let { config, readSprite } = await createFixture(t, {
    "entry.js": 'import "./only.svg";',
    "only.svg":
      '<svg xmlns="http://www.w3.org/2000/svg" class="root"><defs><linearGradient id="paint" style="opacity:.5"><stop offset="0"/></linearGradient></defs><path d="M0 0h1v1z" fill="url(#paint)" style="opacity:.5"/></svg>',
  })

  await build({
    ...config,
    plugins: svgSprite({
      symbolId: "icon-[name]",
      svgstoreOptions: {
        cleanDefs: true,
        cleanSymbols: true,
        copyAttrs: ["class"],
        renameDefs: false,
        svgAttrs: { "data-sprite": () => "yes" },
        symbolAttrs: { "data-icon": "yes", role: null },
      },
    }),
  })
  let output = await readSprite()
  assert.match(output, /<svg[^>]*data-sprite="yes"/)
  assert.match(output, /<symbol[^>]*class="root"[^>]*data-icon="yes"/)
  assert.match(output, /<linearGradient id="paint"/)
  assert.match(output, /fill="url\(#paint\)"/)
  assert.doesNotMatch(output, /style=/)
})

test("eager and lazy SVG globs return sprite symbol URLs", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    "entry.js": `
      export let eager = import.meta.glob("./eager/*.svg", { eager: true, import: "default" })
      let lazy = import.meta.glob("./lazy/*.svg", { import: "default" })
      export let loadLazy = () => lazy["./lazy/arrow.svg"]()
    `,
    "eager/check.svg": svg,
    "lazy/arrow.svg": svg,
  })

  await build({
    ...config,
    build: {
      manifest: true,
      rollupOptions: {
        ...config.build.rollupOptions,
        preserveEntrySignatures: "strict",
        output: {
          ...config.build.rollupOptions.output,
          assetFileNames: "[name]-[hash][extname]",
          entryFileNames: "entry.mjs",
          chunkFileNames: "chunks/[name].mjs",
        },
      },
    },
  })

  let dist = path.join(config.root, "dist")

  // SAFETY: Vite writes this file in its Manifest format when build.manifest is true.
  let manifest = JSON.parse(
    await fsp.readFile(path.join(dist, ".vite/manifest.json"), "utf8"),
  ) as Manifest

  let spriteFileName = Object.values(manifest).find(({ file }) =>
    /^sprite-.+\.svg$/.test(file),
  )?.file

  assert.ok(spriteFileName, "the build manifest includes the hashed sprite")

  let built = await import(pathToFileURL(path.join(dist, "entry.mjs")).href)
  let builtSprite = await fsp.readFile(path.join(dist, spriteFileName), "utf8")

  let server = await createServer({
    ...config,
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let dev = await server.ssrLoadModule("/entry.js")
  let serverUrl = server.resolvedUrls?.local[0]
  assert.ok(serverUrl)
  let devSpriteUrl = new URL("/assets/sprite.svg", serverUrl)

  await t.test("eager glob returns a sprite symbol URL", async () => {
    assert.deepEqual({ ...built.eager }, { "./eager/check.svg": `/${spriteFileName}#icon-check` })
    assert.match(builtSprite, /<symbol\b[^>]*id="icon-check"/)

    assert.deepEqual({ ...dev.eager }, { "./eager/check.svg": "/assets/sprite.svg#icon-check" })
    let response = await fetch(devSpriteUrl)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<symbol\b[^>]*id="icon-check"/)
  })

  await t.test("lazy glob loader resolves to a sprite symbol URL", async () => {
    assert.equal(await built.loadLazy(), `/${spriteFileName}#icon-arrow`)
    assert.match(builtSprite, /<symbol\b[^>]*id="icon-arrow"/)

    assert.equal(await dev.loadLazy(), "/assets/sprite.svg#icon-arrow")
    let response = await fetch(devSpriteUrl)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<symbol\b[^>]*id="icon-arrow"/)
  })
})

test("a lazy chunk gets a new filename when its sprite changes", async (t) => {
  let { config } = await createFixture(t, {
    "entry.js": `
      import "./eager.svg"
      let icons = import.meta.glob("./lazy/*.svg", { import: "default" })
      export let load = () => icons["./lazy/arrow.svg"]()
    `,
    "eager.svg": svg,
    "lazy/arrow.svg": svg,
  })

  let buildConfig = {
    ...config,
    build: {
      manifest: true,
      rollupOptions: {
        ...config.build.rollupOptions,
        preserveEntrySignatures: "strict",
        output: { entryFileNames: "entry.mjs", chunkFileNames: "[name]-[hash].mjs" },
      },
    },
  } satisfies InlineConfig

  let dist = path.join(config.root, "dist")
  let entryUrl = pathToFileURL(path.join(dist, "entry.mjs"))

  async function buildAndLoad(version: string) {
    await build(buildConfig)

    // SAFETY: Vite writes the build manifest in its Manifest format.
    let manifest = JSON.parse(
      await fsp.readFile(path.join(dist, ".vite/manifest.json"), "utf8"),
    ) as Manifest

    let chunk = manifest["lazy/arrow.svg"]
    assert.ok(chunk?.isDynamicEntry)
    let { load } = await import(`${entryUrl.href}?${version}`)
    let href: string = await load()

    return { chunk: chunk.file, href }
  }

  let first = await buildAndLoad("first")
  await fsp.writeFile(path.join(config.root, "eager.svg"), svg.replace("<path", '<path fill="red"'))
  let second = await buildAndLoad("second")

  assert.notEqual(second.chunk, first.chunk, "the old lazy module can remain cached")
  assert.notEqual(second.href, first.href)
  let [spriteFile, symbol] = second.href.slice(1).split("#")
  assert.ok(spriteFile)
  let sprite = await fsp.readFile(path.join(dist, spriteFile), "utf8")
  assert.equal(symbol, "icon-arrow")
  assert.match(sprite, /<symbol\b[^>]*id="icon-arrow"/)
})

test("quoted asset paths work in virtual sprite and icon URLs", async (t) => {
  let { config } = await createFixture(t, {
    "entry.js": `
      import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite";
      import iconUrl from "./kept.svg";
      export { spriteUrl, iconUrl };
    `,
    "kept.svg": svg,
  })

  let result = await build({
    ...config,
    build: {
      write: false,
      rollupOptions: {
        ...config.build.rollupOptions,
        preserveEntrySignatures: "strict",
        output: { assetFileNames: 'maps"icons/[name]-[hash][extname]' },
      },
    },
  })

  assert.ok("output" in result)
  let chunk = result.output.find((file) => file.type === "chunk" && file.isEntry)
  let sprite = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".svg"))
  assert.ok(chunk?.type === "chunk" && sprite?.type === "asset")
  assert.match(sprite.fileName, /^maps"icons\/sprite-/)
  assert.match(String(sprite.source), /<symbol\b[^>]*id="icon-kept"/)

  let { spriteUrl, iconUrl } = await import(
    `data:text/javascript,${encodeURIComponent(chunk.code)}`
  )

  assert.equal(spriteUrl, `/${sprite.fileName}`)
  assert.equal(iconUrl, `/${sprite.fileName}#icon-kept`)
})

test("standalone SSR emits its sprite without a filename conflict", async (t) => {
  let { config, readSprite } = await createFixture(t, {
    "entry.js": `export { default as href } from "./kept.svg";`,
    "kept.svg": svg,
  })

  let warnings: string[] = []
  let customLogger = createLogger("silent")
  customLogger.warn = (message) => warnings.push(message)
  await build({
    ...config,
    customLogger,
    plugins: [
      ...config.plugins,
      {
        name: "unrelated-asset",
        buildStart() {
          this.emitFile({ type: "asset", fileName: "unrelated.txt", source: "other asset" })
        },
      },
    ],
    build: { ...config.build, ssr: true },
  })
  assert.match(await readSprite(), /<symbol\b[^>]*id="icon-kept"/)
  await assert.rejects(fsp.access(path.join(config.root, "dist/unrelated.txt")), { code: "ENOENT" })
  assert.deepEqual(warnings, [])
})

test("an external SVG stays out of its environment's sprite", async (t) => {
  let { config, readSprite, writeEntry } = await createFixture(t, {
    "kept.svg": svg,
  })

  let svgPath = path.join(config.root, "kept.svg")
  await writeEntry(`import icon from ${JSON.stringify(svgPath)}; console.log(icon);`)

  let builder = await createBuilder({
    ...config,
    environments: {
      client: { consumer: "client" },
      external: {
        consumer: "client",
        build: {
          outDir: "dist-external",
          rollupOptions: { external: [svgPath] },
        },
      },
    },
  })

  let { client, external } = builder.environments
  assert.ok(client && external)

  await builder.build(client)
  assert.match(await readSprite(), /id="icon-kept"/)

  await builder.build(external)
  let sprite = await fsp.readFile(path.join(config.root, "dist-external/sprite.svg"), "utf8")
  assert.doesNotMatch(sprite, /id="icon-kept"/)
})

function spriteBuilderConfig(
  root: string,
  cacheDir: string,
  assetFileNames: string | (() => string) = "assets/[name]-[hash][extname]",
): InlineConfig {
  let output = { entryFileNames: "[name].mjs", assetFileNames }

  return {
    root,
    cacheDir,
    configFile: false,
    logLevel: "silent",
    plugins: svgSprite({ symbolId: "icon-[name]" }),
    environments: {
      client: {
        consumer: "client",
        build: {
          outDir: "dist/client",
          emptyOutDir: true,
          modulePreload: { polyfill: false },
          rollupOptions: {
            input: path.join(root, "client.js"),
            output,
            preserveEntrySignatures: "strict",
          },
        },
      },
      ssr: {
        consumer: "server",
        build: {
          outDir: "dist/server",
          emptyOutDir: true,
          emitAssets: true,
          modulePreload: { polyfill: false },
          rollupOptions: { input: path.join(root, "server.js"), output },
        },
      },
    },
  }
}

async function filesUnder(dir: string) {
  let entries = await fsp.readdir(dir, { recursive: true, withFileTypes: true })

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
}

async function readBuilderSprite(root: string) {
  let serverEntry = (await filesUnder(path.join(root, "dist/server"))).find((file) =>
    file.endsWith(`${path.sep}server.mjs`),
  )

  assert.ok(serverEntry, "the server build emits server.mjs")
  let imported = await import(`${pathToFileURL(serverEntry).href}?built=${Date.now()}`)
  // SAFETY: the server entry is `export let href = kept`, and kept is the icon URL string.
  let href = imported.href as string
  assert.match(href, /^\/.+#.+$/)

  let clientSprites = (await filesUnder(path.join(root, "dist/client"))).filter((file) =>
    file.endsWith(".svg"),
  )

  assert.equal(
    clientSprites.length,
    1,
    `expected one client sprite, found ${clientSprites.join(", ")}`,
  )
  let spriteFile = clientSprites[0]
  assert.ok(spriteFile)
  let spritePath = `/${path.relative(path.join(root, "dist/client"), spriteFile).split(path.sep).join("/")}`

  return {
    href,
    spritePath,
    sprite: await fsp.readFile(spriteFile, "utf8"),
  }
}

test("a client-first builder reuses the client sprite written in that process", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": 'import kept from "./kept.svg"; console.log(kept);',
    "server.js": `
      import kept from "./kept.svg";
      import only from "./only.svg";
      export let hrefs = [kept, only];
    `,
    "kept.svg": svg,
    "only.svg": svg.replace('viewBox="0 0 1 1"', 'viewBox="0 0 2 2"'),
  })

  let cacheDir = path.join(config.root, "cache")
  let builder = await createBuilder({ ...spriteBuilderConfig(config.root, cacheDir), builder: {} })
  let { client, ssr } = builder.environments
  assert.ok(client && ssr)

  await builder.build(client)

  let clientSprites = (await filesUnder(path.join(config.root, "dist/client"))).filter((file) =>
    file.endsWith(".svg"),
  )

  assert.equal(clientSprites.length, 1)
  let clientSprite = clientSprites[0]
  assert.ok(clientSprite)
  let clientSpriteUrl = `/${path.relative(path.join(config.root, "dist/client"), clientSprite).split(path.sep).join("/")}`

  await builder.build(ssr)

  let serverEntry = (await filesUnder(path.join(config.root, "dist/server"))).find((file) =>
    file.endsWith(`${path.sep}server.mjs`),
  )

  assert.ok(serverEntry)
  let imported = await import(pathToFileURL(serverEntry).href)
  assert.ok(Array.isArray(imported.hrefs))
  // SAFETY: the server entry exports hrefs as an array of icon URL strings.
  let [kept, only] = imported.hrefs as Array<string>
  assert.equal(kept, `${clientSpriteUrl}#icon-kept`)
  let onlyUrl = only?.split("#")[0]
  assert.ok(onlyUrl)
  assert.notEqual(onlyUrl, clientSpriteUrl)
  let onlyFile = path.join(config.root, "dist/client", onlyUrl.replace(/^\//, ""))
  assert.match(await fsp.readFile(onlyFile, "utf8"), /id="icon-only"/)
  assert.match(await fsp.readFile(clientSprite, "utf8"), /id="icon-kept"/)
  assert.doesNotMatch(await fsp.readFile(clientSprite, "utf8"), /id="icon-only"/)
})

test("standalone builds with builder options reuse the client sprite record", async (t) => {
  let { config } = await createFixture(t, {
    "client.js":
      'import kept from "./kept.svg"; import browser from "./browser.svg"; console.log(kept, browser);',
    "server.js": 'import kept from "./kept.svg"; export let href = kept;',
    "kept.svg": svg,
    "browser.svg": svg,
  })

  let standalone = {
    ...spriteBuilderConfig(config.root, path.join(config.root, "cache")),
    builder: {},
  }

  await build(standalone)
  await build({
    ...standalone,
    plugins: svgSprite({ symbolId: "icon-[name]" }),
    build: { ssr: true },
  })

  let { href, spritePath, sprite } = await readBuilderSprite(config.root)
  assert.equal(href, `${spritePath}#icon-kept`)
  assert.match(sprite, /id="icon-browser"/)
})

test("a server-first builder ignores a client sprite record from an earlier build", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": 'import kept from "./kept.svg"; console.log(kept);',
    "server.js": 'import kept from "./kept.svg"; export let href = kept;',
    "kept.svg": svg,
  })

  let cacheDir = path.join(config.root, "cache")

  let first = await createBuilder(spriteBuilderConfig(config.root, cacheDir))
  assert.ok(first.environments.ssr && first.environments.client)
  await first.build(first.environments.ssr)
  await first.build(first.environments.client)

  await fsp.writeFile(
    path.join(config.root, "kept.svg"),
    svg.replace('viewBox="0 0 1 1"', 'viewBox="0 0 3 3"'),
  )

  let second = await createBuilder(spriteBuilderConfig(config.root, cacheDir))
  assert.ok(second.environments.ssr && second.environments.client)
  await second.build(second.environments.ssr)
  await second.build(second.environments.client)

  let { href, spritePath, sprite } = await readBuilderSprite(config.root)
  assert.equal(href.split("#")[0], spritePath)
  assert.equal(href.split("#")[1], "icon-kept")
  assert.match(sprite, /viewBox="0 0 3 3"/)
})

for (let [name, assetFileNames] of [
  ["a hashed pattern", "assets/[name]-[hash][extname]"],
  ["a fixed pattern", "assets/[name][extname]"],
  ["a filename callback", () => "assets/[name][extname]"],
] as const) {
  test(`a server-first rebuild publishes the SSR sprite with ${name}`, async (t) => {
    let { config } = await createFixture(t, {
      "client.js": `
        import kept from "./kept.svg";
        import browser from "./browser.svg";
        export let hrefs = [kept, browser];
      `,
      "server.js": 'import kept from "./kept.svg"; export let href = kept;',
      "kept.svg": svg,
      "browser.svg": svg,
    })

    let cacheDir = path.join(config.root, "cache")
    let appConfig = spriteBuilderConfig(config.root, cacheDir, assetFileNames)
    let ssrConfig = appConfig.environments?.ssr
    assert.ok(ssrConfig)
    // Vite can drop the SSR asset from the server output while its URL still
    // needs to be served from the client output.
    appConfig.environments = {
      ...appConfig.environments,
      ssr: { ...ssrConfig, build: { ...ssrConfig.build, emitAssets: false } },
    }
    let first = await createBuilder(appConfig)
    assert.ok(first.environments.client && first.environments.ssr)
    await first.build(first.environments.client)
    await first.build(first.environments.ssr)
    let { href: oldHref } = await readBuilderSprite(config.root)

    await fsp.writeFile(
      path.join(config.root, "kept.svg"),
      svg.replace('viewBox="0 0 1 1"', 'viewBox="0 0 3 3"'),
    )

    let second = await createBuilder(appConfig)
    assert.ok(second.environments.ssr && second.environments.client)
    await second.build(second.environments.ssr)
    await second.build(second.environments.client)

    let serverEntry = pathToFileURL(path.join(config.root, "dist/server/server.mjs"))
    serverEntry.searchParams.set("build", "second")
    let { href } = await import(serverEntry.href)
    assert.notEqual(href, oldHref)
    let [spritePath, symbol] = href.split("#")
    assert.equal(symbol, "icon-kept")
    let clientDir = path.join(config.root, "dist/client")
    let sprite = await fsp.readFile(path.join(clientDir, spritePath), "utf8")
    assert.match(sprite, /<symbol[^>]+id="icon-kept"[^>]+viewBox="0 0 3 3"/)
    assert.doesNotMatch(sprite, /id="icon-browser"/)

    let clientEntry = pathToFileURL(path.join(clientDir, "client.mjs"))
    let { hrefs } = await import(clientEntry.href)
    let [clientSpritePath, clientSymbol] = hrefs[1].split("#")
    assert.equal(clientSymbol, "icon-browser")
    assert.notEqual(clientSpritePath, spritePath)
    let clientSprite = await fsp.readFile(path.join(clientDir, clientSpritePath), "utf8")
    assert.match(clientSprite, /id="icon-browser"/)
  })
}

test("SSR warns and emits a standalone sprite for invalid client build records", async (t) => {
  let { config, readSprite } = await createFixture(t, {
    "entry.js": 'import icon from "./kept.svg"; console.log(icon);',
    "kept.svg": svg,
  })

  let cacheDir = path.join(config.root, "cache")
  let recordDir = path.join(cacheDir, "@mcansh/vite-plugin-svg-sprite")
  let recordPath = path.join(recordDir, "client-build.json")
  let warnings: string[] = []
  let customLogger = createLogger("silent")
  customLogger.warn = (message) => {
    warnings.push(message)
  }

  let ssrConfig = {
    ...config,
    cacheDir,
    customLogger,
    build: { ...config.build, ssr: true, ssrEmitAssets: true },
  } satisfies InlineConfig

  await fsp.mkdir(recordDir, { recursive: true })
  let baseRecord = { root: config.root, outDir: recordDir, spriteFileName: "existing.svg" }
  await fsp.writeFile(
    path.join(recordDir, "existing.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="icon-other"/></svg>',
  )
  await fsp.mkdir(path.join(recordDir, "directory.svg"))

  let invalidRecords = [
    null,
    { ...baseRecord, symbolIds: [123, "icon-kept"] },
    { ...baseRecord, symbolIds: ["icon-other"], symbolIdsByPath: ["icon-other"] },
    { ...baseRecord, spriteFileName: "directory.svg", symbolIds: ["icon-kept"] },
  ]

  let duplicatedOwners = fc.stringMatching(/^[a-z]{1,12}$/).map((name) => ({
    ...baseRecord,
    symbolIds: ["icon-other"],
    symbolIdsByPath: { "kept.svg": "icon-other", [`other/${name}.svg`]: "icon-other" },
  }))

  await fc.assert(
    fc.asyncProperty(
      fc.oneof(fc.constantFrom(...invalidRecords), duplicatedOwners),
      async (record) => {
        await fsp.writeFile(recordPath, JSON.stringify(record))
        warnings.length = 0

        await build(ssrConfig)

        assert.ok(warnings.some((warning) => warning.includes("ignoring invalid")))
        assert.match(await readSprite(), /id="icon-kept"/)
      },
    ),
    { numRuns: 18, examples: invalidRecords.map((record) => [record]) },
  )

  await t.test("a truncated cache record falls back to a standalone sprite", async () => {
    await fsp.writeFile(recordPath, '{"symbolIds":')
    warnings.length = 0

    await build(ssrConfig)

    assert.ok(warnings.some((warning) => warning.includes(`ignoring unreadable ${recordPath}`)))
    assert.deepEqual(spriteSymbolIds(await readSprite()), new Set(["icon-kept"]))
  })
})

test(
  "watch builds keep cached icons and reflect imports added and removed",
  { timeout: 10000 },
  async (t) => {
    let { config, cleanup, readSprite, writeEntry } = await createFixture(t, {
      "entry.js": `import "./kept.svg"; ${entry}`,
      "kept.svg": svg,
      "added.svg": svg,
      "other/kept.svg": svg.replace('viewBox="0 0 1 1"', 'viewBox="0 0 2 2"'),
    })

    let warnings: string[] = []
    let customLogger = createLogger("silent")
    customLogger.warn = (message) => {
      warnings.push(message)
    }

    // SAFETY: Vite 8.3 reads build.watch.chokidar and overwrites watch.watcher
    // with it. Rolldown's WatcherOptions type does not declare chokidar.
    let watch = {
      chokidar: { usePolling: true },
    } as NonNullable<NonNullable<InlineConfig["build"]>["watch"]>

    let watcher = await build({
      ...config,
      customLogger,
      build: { ...config.build, watch },
    })

    assert.ok("on" in watcher, "Expected a Vite build watcher")
    cleanup(() => watcher.close())

    await nextBuild(watcher)
    let sprite = await readSprite()
    assert.match(sprite, /id="icon-kept"/)
    assert.doesNotMatch(sprite, /id="icon-added"/)

    let rebuilt = nextBuild(watcher)
    await writeEntry(`import "./kept.svg"; import "./added.svg"; ${entry}`)
    await rebuilt
    sprite = await readSprite()
    assert.match(sprite, /id="icon-kept"/)
    assert.match(sprite, /id="icon-added"/)

    rebuilt = nextBuild(watcher)
    await writeEntry(`import "./kept.svg"; ${entry}`)
    await rebuilt
    sprite = await readSprite()
    assert.match(sprite, /id="icon-kept"/)
    assert.doesNotMatch(sprite, /id="icon-added"/)

    rebuilt = nextBuild(watcher)
    await writeEntry(`import "./other/kept.svg"; ${entry}`)
    await rebuilt
    assert.match(await readSprite(), /viewBox="0 0 2 2"/)
    assert.deepEqual(
      warnings.filter((warning) => warning.includes("duplicate symbol id")),
      [],
    )

    rebuilt = nextBuild(watcher)
    await writeEntry(`import "./other/kept.svg"; import "./kept.svg"; ${entry}`)
    await rebuilt
    assert.ok(warnings.some((warning) => warning.includes('duplicate symbol id "icon-kept"')))
  },
)

function buildEntry(
  root: string,
  name: string,
  options: Pick<InlineConfig, "cacheDir" | "customLogger" | "plugins"> & {
    assetsDir?: string
  } = {},
) {
  let { assetsDir = "assets", ...extra } = options

  return build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: svgSprite({ symbolId: "icon-[name]" }),
    ...extra,
    build: {
      ssr: name !== "client",
      outDir: `dist/${name}`,
      assetsDir,
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: path.join(root, `${name}.js`),
        output: { entryFileNames: `${name}.mjs` },
      },
    },
  })
}

test("split builds route colliding icons to the correct sprite", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": `import icon from "./${firstCollidingIcon}"; console.log(icon);`,
    "a.js": `import icon from "./${secondCollidingIcon}"; export let hrefs = [icon];`,
    "b.js": `
      import shared from "./${firstCollidingIcon}";
      import only from "./${secondCollidingIcon}";
      export let hrefs = [shared, only];
    `,
    [firstCollidingIcon]: svg,
    [secondCollidingIcon]: svg.replace("0 0 1 1", "0 0 2 2"),
  })

  await buildEntry(config.root, "client", { plugins: svgSprite() })
  await buildEntry(config.root, "a", { plugins: svgSprite() })
  await buildEntry(config.root, "b", { plugins: svgSprite() })

  let {
    hrefs: [serverOnly],
  } = await import(pathToFileURL(path.join(config.root, "dist/a/a.mjs")).href)

  let {
    hrefs: [shared, extended],
  } = await import(pathToFileURL(path.join(config.root, "dist/b/b.mjs")).href)

  let shortId = `icon-shared-${sharedHashPrefix}`
  let extendedId = `icon-shared-${symbolDigest(secondCollidingIcon).slice(0, 9)}`

  for (let [href, id, viewBox] of [
    [serverOnly, shortId, "0 0 2 2"],
    [shared, shortId, "0 0 1 1"],
    [extended, extendedId, "0 0 2 2"],
  ]) {
    let [url, fragment] = href.split("#")
    assert.equal(fragment, id)
    let sprite = await fsp.readFile(path.join(config.root, "dist/client", url), "utf8")
    assert.ok(sprite.includes(`id="${id}"`))
    assert.ok(sprite.includes(`viewBox="${viewBox}"`))
  }

  assert.notEqual(serverOnly, shared)
})

test("a colliding dev icon keeps its assigned ID after an edit", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    [firstCollidingIcon]: svg,
    [secondCollidingIcon]: svg,
  })

  let server = await createServer({
    ...config,
    plugins: svgSprite(),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let firstUrl = `/${firstCollidingIcon}`
  let first = await server.transformRequest(firstUrl)
  assert.match(first?.code ?? "", /#icon-shared-20c6a061"/)
  let second = await server.transformRequest(`/${secondCollidingIcon}`)
  assert.match(second?.code ?? "", /#icon-shared-20c6a061[a-f0-9]"/)

  await fsp.writeFile(path.join(config.root, firstCollidingIcon), svg.replace("0 0 1 1", "0 0 2 2"))
  server.environments.client.moduleGraph.invalidateAll()
  assert.equal((await server.transformRequest(firstUrl))?.code, first?.code)

  let serverUrl = server.resolvedUrls?.local[0]
  assert.ok(serverUrl)
  let response = await fetch(new URL("/assets/sprite.svg", serverUrl))
  assert.equal(response.status, 200)
  let sprite = await response.text()
  assert.match(sprite, /<symbol\b(?=[^>]*id="icon-shared-20c6a061")(?=[^>]*viewBox="0 0 2 2")/)
  assert.equal(sprite.match(/<symbol\b/g)?.length, 2)
})

test("split client loaders return URLs for icons in the client sprite", async (t) => {
  let { config } = await createFixture(t, {
    "entry.js": `
      export async function loadIcons(args) {
        let { clientLoader } = await import("./client-loader.js");
        return clientLoader(args);
      }
    `,
    "client-loader.js": `
      import icon from "./client-only.svg";
      export async function clientLoader({ serverLoader }) {
        return [...await serverLoader(), icon];
      }
    `,
    "a.js": 'import icon from "./server-only.svg"; export let hrefs = [icon];',
    "client-only.svg": svg,
    "server-only.svg": svg,
  })

  await build({
    ...config,
    build: {
      outDir: "dist/client",
      modulePreload: false,
      rollupOptions: {
        ...config.build.rollupOptions,
        preserveEntrySignatures: "strict",
        output: { entryFileNames: "client.mjs", chunkFileNames: "[name]-[hash].mjs" },
      },
    },
  })
  await buildEntry(config.root, "a", { assetsDir: "server-assets" })

  let { hrefs: serverIcons } = await import(
    pathToFileURL(path.join(config.root, "dist/a/a.mjs")).href
  )

  let { loadIcons } = await import(
    pathToFileURL(path.join(config.root, "dist/client/client.mjs")).href
  )

  let hrefs = await loadIcons({ serverLoader: async () => serverIcons })

  assert.equal(hrefs.length, 2)
  assert.equal(hrefs[0], serverIcons[0])
  assert.match(hrefs[0], /^\/server-assets\/.*#icon-server-only$/)
  assert.match(hrefs[1], /#icon-client-only$/)

  for (let href of hrefs) {
    let [url, symbolId] = href.split("#")
    assert.notEqual(url, "/assets/sprite.svg")
    let sprite = await fsp.readFile(path.join(config.root, "dist/client", url), "utf8")
    assert.ok(symbolId && spriteSymbolIds(sprite).has(symbolId), `${url} has no symbol ${symbolId}`)
  }
})

function spriteSymbolIds(sprite: string) {
  let ids = new Set<string>()
  optimize(sprite, {
    plugins: [
      {
        name: "readSpriteSymbols",
        fn(root) {
          for (let node of querySelectorAll(root, "symbol[id]")) {
            if (node.type === "element" && node.attributes.id) ids.add(node.attributes.id)
          }
        },
      },
    ],
  })

  return ids
}

async function assertServerIconsAreServed(root: string, name: string) {
  let { hrefs } = await import(pathToFileURL(path.join(root, `dist/${name}/${name}.mjs`)).href)

  for (let href of hrefs) {
    let [url, symbolId] = href.split("#")
    let sprite = await fsp.readFile(path.join(root, "dist/client", url), "utf8")
    assert.ok(symbolId && spriteSymbolIds(sprite).has(symbolId), `${url} has no symbol ${symbolId}`)
  }
}

test("a server build does not trust a symbol id missing from the client sprite", async (t) => {
  let { config } = await createFixture(t, {
    "server.js": `
      import kept from "./kept.svg";
      import shared from "./shared.svg";
      export let hrefs = [kept, shared];
    `,
    "kept.svg": svg,
    "shared.svg": svg,
  })

  let clientOut = path.join(config.root, "dist/client")
  await fsp.mkdir(path.join(clientOut, "assets"), { recursive: true })
  // The recorded sprite is a real file, but it only contains one of the ids
  // client-build.json claims. A later client build can leave that file in
  // place while the manifest still names icons from the previous one.
  await fsp.writeFile(
    path.join(clientOut, "assets/client.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg"><symbol id="icon-shared"></symbol></svg>`,
  )
  let cacheDir = path.join(config.root, "cache")
  let recordDir = path.join(cacheDir, "@mcansh/vite-plugin-svg-sprite")
  await fsp.mkdir(recordDir, { recursive: true })
  await fsp.writeFile(
    path.join(recordDir, "client-build.json"),
    JSON.stringify({
      root: config.root,
      outDir: clientOut,
      spriteFileName: "assets/client.svg",
      symbolIds: ["icon-kept", "icon-shared"],
      symbolIdsByPath: { "kept.svg": "icon-kept", "shared.svg": "icon-shared" },
    }),
  )
  let warnings: string[] = []
  let customLogger = createLogger("silent")
  customLogger.warn = (message) => {
    warnings.push(message)
  }

  await build({
    root: config.root,
    cacheDir,
    customLogger,
    configFile: false,
    logLevel: "silent",
    plugins: svgSprite({ symbolId: "icon-[name]" }),
    build: {
      ssr: true,
      ssrEmitAssets: true,
      outDir: "dist/server",
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: path.join(config.root, "server.js"),
        output: { entryFileNames: "server.mjs" },
      },
    },
  })

  let { hrefs } = await import(pathToFileURL(path.join(config.root, "dist/server/server.mjs")).href)
  assert.equal(hrefs[1], "/assets/client.svg#icon-shared")
  assert.ok(warnings.some((warning) => warning.includes("ignoring symbol ids missing")))
  await assertServerIconsAreServed(config.root, "server")
})

test("a path id or a commented-out symbol does not count as the sprite symbol", async (t) => {
  let { config } = await createFixture(t, {
    "server.js": 'import kept from "./kept.svg"; export let hrefs = [kept];',
    "kept.svg": svg,
  })

  let clientOut = path.join(config.root, "dist/client")
  await fsp.mkdir(path.join(clientOut, "assets"), { recursive: true })
  await fsp.writeFile(
    path.join(clientOut, "assets/client.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg"><path id="icon-kept"/><!-- <symbol id="icon-kept"/> --></svg>`,
  )
  let cacheDir = path.join(config.root, "cache")
  await fsp.mkdir(path.join(cacheDir, "@mcansh/vite-plugin-svg-sprite"), { recursive: true })
  await fsp.writeFile(
    path.join(cacheDir, "@mcansh/vite-plugin-svg-sprite/client-build.json"),
    JSON.stringify({
      root: config.root,
      outDir: clientOut,
      spriteFileName: "assets/client.svg",
      symbolIds: ["icon-kept"],
    }),
  )

  await build({
    root: config.root,
    cacheDir,
    configFile: false,
    logLevel: "silent",
    plugins: svgSprite({ symbolId: "icon-[name]" }),
    build: {
      ssr: true,
      ssrEmitAssets: true,
      outDir: "dist/server",
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: path.join(config.root, "server.js"),
        output: { entryFileNames: "server.mjs" },
      },
    },
  })

  let { hrefs } = await import(pathToFileURL(path.join(config.root, "dist/server/server.mjs")).href)
  assert.notEqual(hrefs[0], "/assets/client.svg#icon-kept")
  await assertServerIconsAreServed(config.root, "server")
})

test("a shared icon whose id contains & keeps the client sprite", async (t) => {
  let name = "a&b"

  let { config } = await createFixture(t, {
    "client.js": `import shared from "./${name}.svg"; console.log(shared);`,
    "a.js": `import shared from "./${name}.svg"; export let hrefs = [shared];`,
    [`${name}.svg`]: svg,
  })

  let cacheDir = path.join(config.root, "cache")
  await buildEntry(config.root, "client", { cacheDir })

  let clientSprite = (await fsp.readdir(path.join(config.root, "dist/client/assets"))).find(
    (file) => file.endsWith(".svg"),
  )

  assert.ok(clientSprite)

  await buildEntry(config.root, "a", { cacheDir })

  let { hrefs } = await import(pathToFileURL(path.join(config.root, "dist/a/a.mjs")).href)
  assert.equal(hrefs[0], `/assets/${clientSprite}#icon-${name}`)
  let serverAssets = await fsp.readdir(path.join(config.root, "dist/a/assets")).catch(() => [])
  assert.deepEqual(
    serverAssets.filter((file) => file.endsWith(".svg")),
    [],
  )
  await assertServerIconsAreServed(config.root, "a")
})

test("a shared quoted icon keeps the client sprite when SSR emits a second sprite", async (t) => {
  let name = `say"hi`
  let sharedImport = `import shared from ${JSON.stringify(`./${name}.svg`)};`

  let { config } = await createFixture(t, {
    "client.js": `${sharedImport} console.log(shared);`,
    "server.js": `${sharedImport} import only from "./only.svg"; export let hrefs = [shared, only];`,
    [`${name}.svg`]: svg,
    "only.svg": svg,
  })

  await buildEntry(config.root, "client")
  await buildEntry(config.root, "server")
  let { hrefs } = await import(pathToFileURL(path.join(config.root, "dist/server/server.mjs")).href)
  assert.equal(hrefs[0].split("#")[1], `icon-${name}`)
  assert.equal(hrefs[1].split("#")[1], "icon-only")
  await assertServerIconsAreServed(config.root, "server")
})

test("a literal SSR sprite URL can reuse a client symbol whose ID contains a space", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": 'import shared from "./arrow left.svg"; console.log(shared);',
    "server.js": `
      import only from "./only.svg";
      export let hrefs = ["/assets/sprite.svg#icon-arrow left", only];
    `,
    "arrow left.svg": svg,
    "only.svg": svg,
  })

  await buildEntry(config.root, "client")
  await buildEntry(config.root, "server")

  await assertServerIconsAreServed(config.root, "server")
})

test("SSR warns and serves its own icon when a client icon has the same id", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": `import arrow from "./client/arrow.svg"; import shared from "./shared.svg"; console.log(arrow, shared);`,
    "server.js": `import arrow from "./server/arrow.svg"; import shared from "./shared.svg"; export let hrefs = [arrow, shared];`,
    "client/arrow.svg": svg,
    "server/arrow.svg": svg.replace('viewBox="0 0 1 1"', 'viewBox="0 0 2 2"'),
    "shared.svg": svg,
  })

  let warnings: string[] = []
  let customLogger = createLogger("silent")
  customLogger.warn = (message) => {
    warnings.push(message)
  }

  await buildEntry(config.root, "client")
  await buildEntry(config.root, "server", { customLogger })
  let duplicates = warnings.filter((warning) => warning.includes("duplicate symbol id"))
  assert.equal(duplicates.length, 1)
  let [warning] = duplicates
  assert.ok(warning)
  assert.match(warning, /icon-arrow/)
  assert.ok(warning.includes(path.join(config.root, "client/arrow.svg")))
  assert.ok(warning.includes(path.join(config.root, "server/arrow.svg")))

  let { hrefs } = await import(pathToFileURL(path.join(config.root, "dist/server/server.mjs")).href)

  let arrowSprite = await fsp.readFile(
    path.join(config.root, "dist/client", hrefs[0].split("#")[0]),
    "utf8",
  )

  assert.match(arrowSprite, /viewBox="0 0 2 2"/)
  assert.deepEqual(spriteSymbolIds(arrowSprite), new Set(["icon-arrow"]))
  await assertServerIconsAreServed(config.root, "server")
})

test("a server build replaces a hashed client sprite that lost its symbols", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": 'import kept from "./kept.svg"; console.log(kept);',
    "a.js": 'import kept from "./kept.svg"; export let hrefs = [kept];',
    "kept.svg": svg,
  })

  let cacheDir = path.join(config.root, "cache")
  await buildEntry(config.root, "client", { cacheDir })

  let clientSprite = (await fsp.readdir(path.join(config.root, "dist/client/assets"))).find(
    (file) => file.endsWith(".svg"),
  )

  assert.ok(clientSprite)
  let spritePath = path.join(config.root, "dist/client/assets", clientSprite)
  await fsp.writeFile(spritePath, `<svg xmlns="http://www.w3.org/2000/svg"></svg>`)

  await buildEntry(config.root, "a", { cacheDir })

  await assertServerIconsAreServed(config.root, "a")
})

test("a server build falls back when a cached client sprite cannot be read", async (t) => {
  let { config, readSprite } = await createFixture(t, {
    "entry.js": 'import icon from "./kept.svg"; console.log(icon);',
    "kept.svg": svg,
  })

  let cacheDir = path.join(config.root, "cache")
  let spritePath = path.join(config.root, "client-sprite.svg")
  await fsp.writeFile(spritePath, svg)
  await fsp.mkdir(path.join(cacheDir, "@mcansh/vite-plugin-svg-sprite"), { recursive: true })
  await fsp.writeFile(
    path.join(cacheDir, "@mcansh/vite-plugin-svg-sprite/client-build.json"),
    JSON.stringify({
      root: config.root,
      outDir: config.root,
      spriteFileName: "client-sprite.svg",
      symbolIds: ["icon-kept"],
    }),
  )

  for (let [scenario, code] of [
    ["the file disappears", "ENOENT"],
    ["the file is inaccessible", "EACCES"],
  ]) {
    await t.test(scenario, async (t) => {
      let readFile = fileOps.readFile

      t.mock.method(fileOps, "readFile", async (...args: Parameters<typeof fileOps.readFile>) => {
        if (String(args[0]) === spritePath) {
          throw Object.assign(new Error(code), { code })
        }

        return readFile(...args)
      })

      let warnings: string[] = []
      let customLogger = createLogger("silent")
      customLogger.warn = (message) => warnings.push(message)

      await build({
        ...config,
        cacheDir,
        customLogger,
        build: { ...config.build, ssr: true, ssrEmitAssets: true },
      })

      assert.deepEqual(spriteSymbolIds(await readSprite()), new Set(["icon-kept"]))
      assert.equal(
        warnings.some((warning) => warning.includes(`ignoring unreadable ${spritePath}`)),
        code === "EACCES",
      )
    })
  }
})

async function findTempFiles(root: string) {
  let files = await fsp.readdir(path.join(root, "dist/client/assets"))

  return files.filter((file) => file.endsWith(".tmp"))
}

const sharedServerIcon = {
  "client.js": 'import kept from "./kept.svg"; console.log(kept);',
  "a.js":
    'import kept from "./kept.svg"; import only from "./only.svg"; export let hrefs = [kept, only];',
  "b.js": 'import only from "./only.svg"; export let hrefs = [only];',
  "kept.svg": svg,
  "only.svg": svg,
}

test("parallel server builds can share a server-only icon", { timeout: 30000 }, async (t) => {
  let { config } = await createFixture(t, sharedServerIcon)
  await buildEntry(config.root, "client")

  // make both builds copy in the same millisecond, before either one publishes
  t.mock.method(Date, "now", () => 0)
  let copy = fileOps.copyFile
  let tempFiles: string[] = []
  let release = () => {}

  let bothCopied = new Promise<void>((resolve) => {
    release = resolve
  })

  t.mock.method(fileOps, "copyFile", async (source: string, destination: string) => {
    await copy(source, destination).finally(() => {
      tempFiles.push(destination)

      if (tempFiles.length === 2) release()

      return bothCopied
    })
  })

  let results = await Promise.allSettled([
    buildEntry(config.root, "a"),
    buildEntry(config.root, "b"),
  ])

  // renaming the same file twice only fails on some platforms, so check the paths themselves
  assert.equal(new Set(tempFiles).size, 2, "both builds copied to the same temp file")

  assert.deepEqual(
    results.flatMap((result) => (result.status === "rejected" ? [String(result.reason)] : [])),
    [],
  )
  await assertServerIconsAreServed(config.root, "a")
  await assertServerIconsAreServed(config.root, "b")
  assert.deepEqual(await findTempFiles(config.root), [])
})

test("a server build accepts a sprite that another build published first", async (t) => {
  let { config } = await createFixture(t, sharedServerIcon)
  await buildEntry(config.root, "client")

  // Windows can refuse to replace a file that another build just put in place
  let loseRace = async (temp: string, target: string) => {
    await fsp.copyFile(temp, target)
    throw Object.assign(new Error("operation not permitted"), { code: "EPERM" })
  }

  t.mock.method(fileOps, "rename", loseRace)

  await buildEntry(config.root, "a")

  await assertServerIconsAreServed(config.root, "a")
  assert.deepEqual(await findTempFiles(config.root), [])
})

test("a failed sprite copy fails the build and removes its temp file", async (t) => {
  let { config } = await createFixture(t, sharedServerIcon)
  await buildEntry(config.root, "client")

  let fail = async () => {
    throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" })
  }

  t.mock.method(fileOps, "rename", fail)

  await assert.rejects(buildEntry(config.root, "a"), /no space left on device/)
  assert.deepEqual(await findTempFiles(config.root), [])
})

for (let name of ["arrow left", "logo (1)", "it's", "a`b"]) {
  test(`server URLs find the sprite of a shared icon named ${name}`, async (t) => {
    let { config } = await createFixture(t, {
      "client.js": `import shared from "./${name}.svg"; console.log(shared);`,
      "a.js": `import shared from "./${name}.svg"; import only from "./only.svg"; export let hrefs = [shared, only];`,
      [`${name}.svg`]: svg,
      "only.svg": svg,
    })

    await buildEntry(config.root, "client")
    await buildEntry(config.root, "a")

    await assertServerIconsAreServed(config.root, "a")
  })
}

test("server URLs tell apart ids that start with another icon's id", async (t) => {
  let { config } = await createFixture(t, {
    "client.js": 'import arrow from "./arrow.svg"; console.log(arrow);',
    "a.js":
      'import arrow from "./arrow.svg"; import left from "./arrow left.svg"; export let hrefs = [arrow, left];',
    "arrow.svg": svg,
    "arrow left.svg": svg,
  })

  await buildEntry(config.root, "client")
  await buildEntry(config.root, "a")

  await assertServerIconsAreServed(config.root, "a")
})

const baseEntry = `
  import icon from "./kept.svg";
  import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite";
  console.log(icon, spriteUrl);
`

test("production sprite URLs respect absolute Vite bases", async (t) => {
  let { config, readSprite } = await createFixture(t, { "entry.js": baseEntry, "kept.svg": svg })
  let basePath = fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/)
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("", "https://app.example.com"),
      basePath,
      async (origin, part) => {
        let base = `${origin}/${part}/`
        await build({
          ...config,
          base,
          build: {
            rollupOptions: {
              ...config.build.rollupOptions,
              output: { ...config.build.rollupOptions.output, entryFileNames: "entry.js" },
            },
          },
        })
        let entryPath = path.join(config.root, "dist/entry.js")
        let output = execFileSync(process.execPath, [entryPath], { encoding: "utf8" }).trim()
        let expected = `${base}sprite.svg`
        assert.equal(output, `${expected}#icon-kept ${expected}`)
        assert.match(await readSprite(), /id="icon-kept"/)
      },
    ),
    {
      numRuns: 12,
      examples: [
        ["", "app"],
        ["https://app.example.com", "static"],
      ],
    },
  )
})

test("svgstoreOptions.copyAttrs replaces DEFAULT_COPY_ATTRS", async (t) => {
  let icon =
    '<svg xmlns="http://www.w3.org/2000/svg" fill="red" class="icon" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'

  let { config, readSprite } = await createFixture(t, {
    "entry.js": 'import "./kept.svg";',
    "kept.svg": icon,
  })

  await build({
    ...config,
    plugins: svgSprite({
      symbolId: "icon-[name]",
      svgstoreOptions: { copyAttrs: ["class"] },
    }),
  })

  let sprite = await readSprite()
  assert.match(sprite, /class="icon"/)
  assert.doesNotMatch(sprite, /fill="red"/)
})

test("a nested page resolves relative sprite URLs from the built module", async (t) => {
  let page = "account/settings/index.html"

  let { config, readSprite } = await createFixture(t, {
    [page]: '<script type="module" src="../../entry.js"></script>',
    "entry.js": baseEntry,
    "kept.svg": svg,
  })

  await build({
    ...config,
    base: "./",
    build: {
      modulePreload: false,
      rollupOptions: {
        input: path.join(config.root, page),
        output: { ...config.build.rollupOptions.output, entryFileNames: "scripts/[name].mjs" },
      },
    },
  })

  let pageUrl = pathToFileURL(path.join(config.root, "dist", page))
  let html = await fsp.readFile(pageUrl, "utf8")
  let scriptSrc = html.match(/<script type="module"[^>]* src="([^"]+)"/)?.[1]
  assert.ok(scriptSrc)
  let moduleUrl = new URL(scriptSrc, pageUrl)
  let output = execFileSync(process.execPath, [fileURLToPath(moduleUrl)], { encoding: "utf8" })
  let spriteUrl = new URL("../../sprite.svg", pageUrl)
  assert.equal(output.trim(), `${spriteUrl.href}#icon-kept ${spriteUrl.href}`)
  assert.match(await readSprite(), /id="icon-kept"/)
})

test("dev keeps the sprite URL on /assets when base is /app/", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    "kept.svg": svg,
    "entry.js": `import "./kept.svg";\n${entry}`,
  })

  let server = await createServer({
    ...config,
    base: "/app/",
    server: { host: "127.0.0.1", port: 0 },
  })

  cleanup(() => server.close())
  await server.listen()

  let transformed = await server.transformRequest("/kept.svg")
  assert.equal(transformed?.code, 'export default "/assets/sprite.svg#icon-kept";')

  let port = server.config.server.port
  let plain = await fetch(`http://127.0.0.1:${port}/assets/sprite.svg`)
  assert.equal(plain.status, 200)
  assert.match(await plain.text(), /id="icon-kept"/)
  let based = await fetch(`http://127.0.0.1:${port}/app/assets/sprite.svg`)
  assert.equal(based.status, 404)
})

// `?` and `#` are Vite import syntax, so they never arrive as part of the svg id.
const fileSegment = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter((name) => !/[/?#\0\n\r\\]/.test(name) && name !== "." && name !== "..")

async function buildIconModule(t: TestContext, name: string, symbolId: string) {
  let fileName = `${name}.svg`

  let { config } = await createFixture(t, {
    "entry.js": `import href from ${JSON.stringify(`./${fileName}`)}; export { href };`,
    [fileName]: svg,
  })

  let warnings: string[] = []
  let customLogger = createLogger("silent")
  customLogger.warn = (message) => {
    warnings.push(message)
  }

  await build({
    ...config,
    customLogger,
    plugins: svgSprite({ symbolId }),
    build: {
      ...config.build,
      ssr: true,
      rollupOptions: {
        ...config.build.rollupOptions,
        output: { entryFileNames: "entry.js", assetFileNames: "[name][extname]" },
      },
    },
  })

  // SAFETY: the SSR build emits `export { href }` and href is the icon URL string.
  let href = (await import(pathToFileURL(path.join(config.root, "dist/entry.js")).href))
    .href as string

  return { href, warnings, root: config.root }
}

test("a file name with a quote still produces a module Vite can parse", async (t) => {
  let { href } = await buildIconModule(t, 'say"hi', "icon-[name]")
  assert.equal(href.split("#")[1], 'icon-say"hi')
})

test("a file name with $& stays literal in the symbol id", async (t) => {
  let { href } = await buildIconModule(t, "$&", "icon-[name]")
  assert.equal(href.split("#")[1], "icon-$&")
})

test("the first template tokens expand without replacing tokens inside the file name", async (t) => {
  let name = "logo[hash]"
  let { href } = await buildIconModule(t, name, "icon-[name]-[hash]-[name]-[hash]")
  let digest = symbolDigest(`${name}.svg`).slice(0, 8)
  assert.equal(href.split("#")[1], `icon-${name}-${digest}-[name]-[hash]`)
})

test("two icons with the same name warn instead of colliding silently", async (t) => {
  let { config } = await createFixture(t, {
    "entry.js": `
      import x from "./x/arrow.svg";
      import y from "./y/arrow.svg";
      export let hrefs = [x, y];
    `,
    "x/arrow.svg": svg,
    "y/arrow.svg": svg,
  })

  let warnings: string[] = []
  let customLogger = createLogger("silent")
  customLogger.warn = (message) => {
    warnings.push(message)
  }

  await build({ ...config, customLogger })

  assert.ok(
    warnings.some((warning) => warning.includes("duplicate symbol id")),
    `warnings: ${warnings.join("\n")}`,
  )
})

test("generated modules parse and keep the file name for arbitrary names", async () => {
  await fc.assert(
    fc.asyncProperty(fileSegment, async (name) => {
      let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "vite-svg-sprite-")))
      let fileName = `${name}.svg`
      await fsp.writeFile(path.join(root, fileName), svg)
      await fsp.writeFile(
        path.join(root, "entry.js"),
        `import href from ${JSON.stringify(`./${fileName}`)}; export { href };`,
      )

      try {
        await build({
          root,
          configFile: false,
          logLevel: "silent",
          plugins: svgSprite({ symbolId: "icon-[name]" }),
          build: {
            ssr: true,
            rollupOptions: {
              input: path.join(root, "entry.js"),
              output: { entryFileNames: "entry.js", assetFileNames: "[name][extname]" },
            },
          },
        })

        // SAFETY: the SSR build emits `export { href }` and href is the icon URL string.
        let href = (await import(pathToFileURL(path.join(root, "dist/entry.js")).href))
          .href as string

        let symbolId = href.slice(href.indexOf("#") + 1)
        assert.equal(symbolId, `icon-${name}`)
      } finally {
        await fsp.rm(root, { recursive: true, force: true })
      }
    }),
    { numRuns: 25 },
  )
})

test("distinct files do not silently share a symbol id", async () => {
  await fc.assert(
    fc.asyncProperty(
      fileSegment,
      fileSegment,
      fileSegment,
      fileSegment,
      async (dirA, nameA, dirB, nameB) => {
        fc.pre(`${dirA}/${nameA}` !== `${dirB}/${nameB}`)
        let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "vite-svg-sprite-")))
        let warnings: string[] = []
        let customLogger = createLogger("silent")
        customLogger.warn = (message) => {
          warnings.push(message)
        }

        await fsp.mkdir(path.join(root, dirA), { recursive: true })
        await fsp.mkdir(path.join(root, dirB), { recursive: true })
        await fsp.writeFile(path.join(root, dirA, `${nameA}.svg`), svg)
        await fsp.writeFile(path.join(root, dirB, `${nameB}.svg`), svg)
        await fsp.writeFile(
          path.join(root, "entry.js"),
          `
            import a from ${JSON.stringify(`./${dirA}/${nameA}.svg`)};
            import b from ${JSON.stringify(`./${dirB}/${nameB}.svg`)};
            export let hrefs = [a, b];
          `,
        )

        try {
          await build({
            root,
            configFile: false,
            logLevel: "silent",
            customLogger,
            plugins: svgSprite({ symbolId: "icon-[name]" }),
            build: {
              ssr: true,
              rollupOptions: {
                input: path.join(root, "entry.js"),
                output: { entryFileNames: "entry.js" },
              },
            },
          })
          let { hrefs } = await import(pathToFileURL(path.join(root, "dist/entry.js")).href)
          let [idA, idB] = hrefs.map((href: string) => href.slice(href.indexOf("#") + 1))

          if (nameA === nameB) {
            assert.ok(warnings.some((warning) => warning.includes("duplicate symbol id")))
          } else {
            assert.notEqual(idA, idB)
          }
        } finally {
          await fsp.rm(root, { recursive: true, force: true })
        }
      },
    ),
    { numRuns: 20 },
  )
})

test("a known id cannot claim a longer id continued at runtime", async (t) => {
  let separators = ["-", ".", "@", "+", ",", "한"]
  await fc.assert(
    fc.asyncProperty(
      fc
        .array(fc.constantFrom(...separators), { minLength: 1, maxLength: 3 })
        .map((parts) => parts.join("")),
      async (separator) => {
        let { config } = await createFixture(t, {
          "client.js": 'import arrow from "./arrow.svg"; console.log(arrow);',
          "a.js": `
            import "./arrow${separator}left.svg";
            export let hrefs = ["/assets/sprite.svg#icon-arrow${separator}" + (globalThis.direction ?? "left")];
          `,
          "arrow.svg": svg,
          [`arrow${separator}left.svg`]: svg,
        })

        await buildEntry(config.root, "client")
        await buildEntry(config.root, "a")
        await assertServerIconsAreServed(config.root, "a")
      },
    ),
    { numRuns: 20, examples: separators.map((separator) => [separator]) },
  )
})

const localeIcons = {
  "a.svg": svg,
  "z.svg": svg,
  "ä.svg": svg,
  "entry.js": `
    import a from "./a.svg";
    import z from "./z.svg";
    import ae from "./ä.svg";
    export let hrefs = [a, z, ae];
  `,
}

async function writeProject(root: string) {
  for (let [name, content] of Object.entries(localeIcons)) {
    await fsp.mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await fsp.writeFile(path.join(root, name), content)
  }
}

async function buildProject(root: string) {
  await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: svgSprite(),
    build: {
      ssr: true,
      rollupOptions: {
        input: path.join(root, "entry.js"),
        output: { entryFileNames: "entry.js" },
      },
    },
  })

  let spriteFile = (await fsp.readdir(path.join(root, "dist/assets"))).find((file) =>
    file.endsWith(".svg"),
  )

  assert.ok(spriteFile)
  let sprite = await fsp.readFile(path.join(root, "dist/assets", spriteFile))
  let imported = await import(pathToFileURL(path.join(root, "dist/entry.js")).href)
  assert.ok(Array.isArray(imported.hrefs))

  // SAFETY: the SSR entry exports hrefs as an array of icon URL strings.
  return { sprite, hrefs: imported.hrefs as Array<string> }
}

test("the same project built at two roots has the same sprite and ids", async (t) => {
  let firstRoot = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "sprite-root-a-")))
  let secondRoot = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "sprite-root-b-")))
  t.after(() => fsp.rm(firstRoot, { recursive: true, force: true }))
  t.after(() => fsp.rm(secondRoot, { recursive: true, force: true }))
  await writeProject(firstRoot)
  await writeProject(secondRoot)

  let first = await buildProject(firstRoot)
  let second = await buildProject(secondRoot)
  assert.deepEqual(first.sprite, second.sprite)
  assert.deepEqual(first.hrefs, second.hrefs)

  let digest = createHash("sha512").update("a.svg").digest("hex")

  let id = first.hrefs
    .map((href: string) => href.slice(href.indexOf("#") + 1))
    .find((value: string) => value.startsWith("icon-a-"))

  assert.equal(id, `icon-a-${digest.slice(0, 8)}`)
})

test("a built id keeps a dollar pattern in the file name", async (t) => {
  let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "sprite-dollar-")))
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  await fsp.writeFile(path.join(root, "$&.svg"), svg)
  await fsp.writeFile(path.join(root, "entry.js"), 'import href from "./$&.svg"; export { href };')
  await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: svgSprite(),
    build: {
      ssr: true,
      rollupOptions: {
        input: path.join(root, "entry.js"),
        output: { entryFileNames: "entry.js" },
      },
    },
  })
  let imported = await import(pathToFileURL(path.join(root, "dist/entry.js")).href)
  assert.match(imported.href, /#icon-\$&-/)
  let symbolId = imported.href.slice(imported.href.indexOf("#") + 1)
  let digest = createHash("sha512").update("$&.svg").digest("hex").slice(0, 8)
  assert.equal(symbolId, `icon-$&-${digest}`)

  let spriteFile = (await fsp.readdir(path.join(root, "dist/assets"))).find((file) =>
    file.endsWith(".svg"),
  )

  assert.ok(spriteFile)
  let sprite = await fsp.readFile(path.join(root, "dist/assets", spriteFile), "utf8")
  assert.ok(sprite.includes(`id="${symbolId.replaceAll("&", "&amp;")}"`))
})

test("ASCII builds resolve SVG URLs and preserve unrelated full ID strings", async (t) => {
  let original = `icon-ascii-${symbolDigest("ascii.svg")}`

  let { config } = await createFixture(t, {
    "entry.js": `
      import umlaut from "./ä.svg";
      import ascii from "./ascii.svg";
      export let hrefs = [umlaut, ascii];
      export let text = ${JSON.stringify(original)};
    `,
    "ä.svg": svg,
    "ascii.svg": svg,
  })

  let result = await build({
    ...config,
    plugins: svgSprite(),
    build: {
      ssr: true,
      rollupOptions: {
        ...config.build.rollupOptions,
        output: { charset: "ascii" },
      },
    },
  })

  assert.ok("output" in result)
  let chunk = result.output.find((file) => file.type === "chunk" && file.isEntry)
  let sprite = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".svg"))
  assert.ok(chunk?.type === "chunk" && sprite?.type === "asset")
  let entryPath = path.join(config.root, "dist", chunk.fileName)
  assert.doesNotMatch(await fsp.readFile(entryPath, "utf8"), /[^\u0000-\u007f]/)
  let { hrefs, text } = await import(pathToFileURL(entryPath).href)
  assert.equal(text, original)
  assert.deepEqual(
    hrefs,
    ["ä", "ascii"].map(
      (name) => `/${sprite.fileName}#icon-${name}-${symbolDigest(`${name}.svg`).slice(0, 8)}`,
    ),
  )

  for (let href of hrefs) {
    assert.ok(String(sprite.source).includes(`id="${href.split("#")[1]}"`))
  }
})

test("en_US and sv_SE builds produce the same sprite", async (t) => {
  let root = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "sprite-locale-")))
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  await writeProject(root)
  let script = path.join(root, "run-build.mjs")
  let plugin = fileURLToPath(new URL("../index.ts", import.meta.url))
  await fsp.writeFile(
    script,
    `
      import { build } from ${JSON.stringify(createRequire(import.meta.url).resolve("vite"))};
      import { svgSprite } from ${JSON.stringify(plugin)};
      await build({
        root: ${JSON.stringify(root)},
        configFile: false,
        logLevel: "silent",
        plugins: svgSprite(),
        build: {
          emptyOutDir: true,
          ssr: true,
          rollupOptions: {
            input: ${JSON.stringify(path.join(root, "entry.js"))},
            output: { entryFileNames: "entry.js" },
          },
        },
      });
    `,
  )

  async function spriteFor(locale: string) {
    let result = spawnSync(process.execPath, ["--experimental-strip-types", script], {
      env: { ...process.env, LC_ALL: locale, LANG: locale },
      encoding: "utf8",
    })

    assert.equal(result.status, 0, result.stderr)

    let spriteFile = (await fsp.readdir(path.join(root, "dist/assets"))).find((file) =>
      file.endsWith(".svg"),
    )

    assert.ok(spriteFile)

    return fsp.readFile(path.join(root, "dist/assets", spriteFile))
  }

  let english = await spriteFor("en_US.UTF-8")
  let swedish = await spriteFor("sv_SE.UTF-8")
  assert.deepEqual(english, swedish)
})

test("dev cache handles duplicate IDs and relative unlinks", { timeout: 10_000 }, async (t) => {
  let { config, cleanup } = await createFixture(t, {
    "kept.svg": svg,
    "gone.svg": svg,
    "other/kept.svg": svg.replace("h1v1", "h1v3"),
    "entry.js": `import "./kept.svg"; import "./gone.svg";`,
  })

  let server = await createServer({
    ...config,
    server: {
      host: "127.0.0.1",
      port: 0,
      watch: { cwd: config.root, usePolling: true, interval: 30 },
    },
  })

  cleanup(() => server.close())
  await server.listen()
  await server.transformRequest("/kept.svg")
  await server.transformRequest("/gone.svg")

  let url = `http://127.0.0.1:${server.config.server.port}/assets/sprite.svg`
  let first = await fetch(url)
  let etag = first.headers.get("ETag")
  let body = await first.text()
  assert.equal(first.status, 200)
  assert.match(body, /id="icon-kept"/)
  assert.match(body, /id="icon-gone"/)
  assert.equal(etag, `"${createHash("sha256").update(body).digest("hex")}"`)

  for (let method of ["GET", "HEAD"]) {
    let cached = await fetch(url, { method, headers: { "If-None-Match": `"other", W/${etag}` } })
    assert.equal(cached.status, 304)
    assert.equal(await cached.text(), "")
  }

  let post = await fetch(url, { method: "POST", headers: { "If-None-Match": "*" } })
  assert.equal(post.status, 412)

  let again = await fetch(url)
  assert.equal(await again.text(), body)

  await server.transformRequest("/other/kept.svg")
  let duplicate = await fetch(url)
  let duplicateEtag = duplicate.headers.get("ETag")
  let duplicateBody = await duplicate.text()
  assert.equal(duplicateEtag, `"${createHash("sha256").update(duplicateBody).digest("hex")}"`)
  assert.match(duplicateBody, /h1v3/)

  let keptPath = path.join(config.root, "kept.svg")
  await fsp.writeFile(keptPath, svg.replace("h1v1", "h1v2"))
  let keptModule = server.moduleGraph.getModuleById(keptPath)

  if (keptModule) server.moduleGraph.invalidateModule(keptModule)
  await server.transformRequest("/kept.svg")
  let changed = await fetch(url, { headers: { "If-None-Match": duplicateEtag } })
  assert.equal(changed.status, 200)
  let changedBody = await changed.text()
  assert.match(changedBody, /h1v2/)
  assert.equal(
    changed.headers.get("ETag"),
    `"${createHash("sha256").update(changedBody).digest("hex")}"`,
  )
  assert.notEqual(changed.headers.get("ETag"), duplicateEtag)

  let removed = new Promise<string>((resolve) => {
    server.watcher.once("unlink", resolve)
  })

  await fsp.rm(path.join(config.root, "gone.svg"))
  assert.equal(await removed, "gone.svg")
  let afterResponse = await fetch(url)
  let after = await afterResponse.text()
  assert.equal(
    afterResponse.headers.get("ETag"),
    `"${createHash("sha256").update(after).digest("hex")}"`,
  )
  assert.match(after, /id="icon-kept"/)
  assert.doesNotMatch(after, /id="icon-gone"/)
})

test("dev sprite optimization sees filters defined in other symbols", async (t) => {
  let background = svg.replace(
    /<path.*\/>/,
    '<svg enable-background="new"><path d="M0 0h1v1z" filter="url(#blend)"/></svg>',
  )

  let filter = svg.replace(
    /<path.*\/>/,
    '<defs><filter id="blend"><feBlend in2="BackgroundImage"/></filter></defs>',
  )

  let { config, cleanup } = await createFixture(t, {
    "background.svg": background,
    "filter.svg": filter,
  })

  let server = await createServer({
    ...config,
    plugins: svgSprite({ svgstoreOptions: { renameDefs: false } }),
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let url = `http://127.0.0.1:${server.config.server.port}/assets/sprite.svg`
  await server.transformRequest("/background.svg")
  let first = await (await fetch(url)).text()
  assert.match(first, /filter="url\(#blend\)"/)
  assert.doesNotMatch(first, /enable-background=/)

  await server.transformRequest("/filter.svg")
  let next = await (await fetch(url)).text()
  assert.match(next, /<filter id="blend"/)
  assert.match(next, /<svg enable-background="new"><path[^>]*filter="url\(#blend\)"/)
})

test("dev sprite cache uses the copy attributes in effect for each icon", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    "a.svg": svg,
    "b.svg": svg.replace("<svg ", '<svg data-label="source" '),
    "c.svg": svg,
  })

  let copyAttrs: string[] = []
  let copyLabel = true

  let server = await createServer({
    ...config,
    plugins: svgSprite({
      symbolId: "[name]",
      svgstoreOptions: {
        copyAttrs,
        symbolAttrs: {
          id(previous) {
            if (copyLabel && previous === "a") copyAttrs.push("data-label")

            return previous
          },
        },
      },
    }),
    server: { host: "127.0.0.1", port: 0, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let url = `http://127.0.0.1:${server.config.server.port}/assets/sprite.svg`
  await server.transformRequest("/a.svg")
  await server.transformRequest("/b.svg")
  let first = await (await fetch(url)).text()
  assert.match(first, /<symbol\b(?=[^>]*id="b")(?=[^>]*data-label="source")/)

  copyLabel = false
  copyAttrs.length = 0
  await server.transformRequest("/c.svg")
  let next = await (await fetch(url)).text()
  assert.match(next, /<symbol\b[^>]*id="b"/)
  assert.doesNotMatch(next, /data-label=/)
})

test("dev revalidates unchanged sources against current sprite options", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    "icon.svg": svg.replace("<svg ", '<svg fill="#123" '),
  })

  let copyAttrs: string[] = []

  let server = await createServer({
    ...config,
    plugins: svgSprite({ svgstoreOptions: { copyAttrs } }),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()
  let rootUrl = server.resolvedUrls?.local[0]
  assert.ok(rootUrl)
  let url = new URL("/assets/sprite.svg", rootUrl)
  await server.transformRequest("/icon.svg")
  let icon = await server.moduleGraph.getModuleByUrl("/icon.svg")
  assert.ok(icon)

  await fc.assert(
    fc.asyncProperty(fc.array(fc.boolean(), { minLength: 2, maxLength: 5 }), async (fills) => {
      for (let includeFill of fills) {
        copyAttrs.splice(0, copyAttrs.length, ...(includeFill ? ["fill"] : []))
        server.moduleGraph.invalidateModule(icon)
        await server.transformRequest("/icon.svg")
        let response = await fetch(url)
        let body = await response.text()
        assert.equal(body.includes('fill="#123"'), includeFill)
        let etag = response.headers.get("ETag")
        assert.ok(etag)

        server.moduleGraph.invalidateModule(icon)
        await server.transformRequest("/icon.svg")
        let conditional = await fetch(url, { headers: { "If-None-Match": etag } })
        assert.equal(conditional.status, 304)
        assert.equal(conditional.headers.get("ETag"), etag)
      }
    }),
    { numRuns: 5, examples: [[[false, true, false]]] },
  )
})

function pauseNextRead() {
  let paused = (_resume: () => void) => {}

  let started = new Promise<() => void>((resolve) => {
    paused = resolve
  })

  return { started, wait: () => new Promise<void>((resolve) => paused(resolve)) }
}

test(
  "dev serves the newest icon when overlapping reads finish out of order",
  { timeout: 10_000 },
  async (t) => {
    await fc.assert(
      fc.asyncProperty(fc.boolean(), fc.integer({ min: 2, max: 99 }), async (unlink, height) => {
        let { config, cleanup } = await createFixture(t, { "icon.svg": svg })

        let server = await createServer({
          ...config,
          server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
        })

        cleanup(() => server.close())
        await server.listen()

        let iconPath = path.join(config.root, "icon.svg")
        let firstRead = pauseNextRead()
        let paused = false

        let read = t.mock.method(
          fileOps,
          "readFile",
          async (file: string, encoding: BufferEncoding) => {
            let content = await fsp.readFile(file, encoding)

            if (file === iconPath && !paused) {
              paused = true
              await firstRead.wait()
            }

            return content
          },
        )

        let oldTransform = server.transformRequest("/icon.svg")
        let viewBox = `0 0 1 ${height}`
        let resumeFirst = () => {}

        try {
          resumeFirst = await Promise.race([
            firstRead.started,
            oldTransform.then(() => assert.fail("expected a pending SVG read")),
          ])
          let iconModule = await server.moduleGraph.getModuleByUrl("/icon.svg")
          assert.ok(iconModule)

          if (unlink) {
            await fsp.rm(iconPath)
            server.watcher.emit("unlink", iconPath)
          }

          await fsp.writeFile(iconPath, svg.replace("0 0 1 1", viewBox))
          server.moduleGraph.invalidateModule(iconModule)
          await server.transformRequest("/icon.svg")
        } finally {
          resumeFirst()
          read.mock.restore()
          await oldTransform
        }

        let response = await fetch(
          `http://127.0.0.1:${server.config.server.port}/assets/sprite.svg`,
        )

        assert.equal(response.status, 200)
        assert.match(await response.text(), new RegExp(`viewBox="${viewBox}"`))
      }),
      {
        numRuns: 12,
        examples: [
          [true, 2],
          [false, 2],
        ],
      },
    )
  },
)

test(
  "dev omits an unlinked icon when its in-flight read resolves later",
  { timeout: 10_000 },
  async (t) => {
    let { config, cleanup } = await createFixture(t, { "icon.svg": svg })

    let server = await createServer({
      ...config,
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    })

    cleanup(() => server.close())
    await server.listen()

    let origin = server.resolvedUrls?.local[0]
    assert.ok(origin)
    let iconPath = path.join(config.root, "icon.svg")
    let inFlight = pauseNextRead()

    t.mock.method(fileOps, "readFile", async (file: string, encoding: BufferEncoding) => {
      let content = await fsp.readFile(file, encoding)

      if (file === iconPath) await inFlight.wait()

      return content
    })

    let transform = server.transformRequest("/icon.svg")

    let resume = await Promise.race([
      inFlight.started,
      transform.then(() => assert.fail("expected a pending SVG read")),
    ])

    try {
      await fsp.rm(iconPath)
      server.watcher.emit("unlink", iconPath)
    } finally {
      resume()
      await transform
    }

    let response = await fetch(new URL("/assets/sprite.svg", origin))
    assert.equal(response.status, 200)
    assert.doesNotMatch(await response.text(), /<symbol\b/)
  },
)

for (let optionName of ["svgAttrs", "symbolAttrs"] as const) {
  test(`dev skips response reuse when ${optionName} callbacks change on unchanged retransform`, async (t) => {
    let { config, cleanup } = await createFixture(t, { "icon.svg": svg })
    let version = "1"

    let server = await createServer({
      ...config,
      plugins: svgSprite({
        svgstoreOptions: {
          [optionName]: { "data-rev": () => version },
        },
      }),
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    })

    cleanup(() => server.close())
    await server.listen()

    let origin = server.resolvedUrls?.local[0]
    assert.ok(origin)
    let url = new URL("/assets/sprite.svg", origin)

    await server.transformRequest("/icon.svg")
    let icon = await server.moduleGraph.getModuleByUrl("/icon.svg")
    assert.ok(icon)

    let first = await fetch(url)
    let firstEtag = first.headers.get("ETag")
    assert.ok(firstEtag)
    assert.match(await first.text(), /data-rev="1"/)

    version = "2"
    server.moduleGraph.invalidateModule(icon)
    await server.transformRequest("/icon.svg")

    let second = await fetch(url, { headers: { "If-None-Match": firstEtag } })
    assert.equal(second.status, 200)
    assert.notEqual(second.headers.get("ETag"), firstEtag)
    assert.match(await second.text(), /data-rev="2"/)
  })
}

test("dev sprite updates winning content when colliding symbols retransform or unlink", async (t) => {
  let { config, cleanup } = await createFixture(t, {
    "a/icon.svg": svg.replace("0 0 1 1", "0 0 1 11"),
    "b/icon.svg": svg.replace("0 0 1 1", "0 0 1 22"),
  })

  let server = await createServer({
    ...config,
    plugins: svgSprite({ symbolId: "[name]" }),
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  })

  cleanup(() => server.close())
  await server.listen()

  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)
  let url = new URL("/assets/sprite.svg", origin)

  await server.transformRequest("/a/icon.svg")
  await server.transformRequest("/b/icon.svg")

  let first = await fetch(url)
  let firstEtag = first.headers.get("ETag")
  assert.ok(firstEtag)
  assert.match(await first.text(), /viewBox="0 0 1 22"/)

  let aModule = await server.moduleGraph.getModuleByUrl("/a/icon.svg")
  assert.ok(aModule)
  server.moduleGraph.invalidateModule(aModule)
  await server.transformRequest("/a/icon.svg")

  let afterRetransform = await fetch(url, { headers: { "If-None-Match": firstEtag } })
  assert.equal(afterRetransform.status, 200)
  assert.match(await afterRetransform.text(), /viewBox="0 0 1 11"/)

  let aPath = path.join(config.root, "a/icon.svg")
  await fsp.rm(aPath)
  server.watcher.emit("unlink", aPath)

  let afterUnlink = await fetch(url)
  assert.equal(afterUnlink.status, 200)
  assert.match(await afterUnlink.text(), /viewBox="0 0 1 22"/)
})

for (let failSsr of [false, true]) {
  test(
    `a client SVG import is served while an overlapping SSR read ${failSsr ? "fails" : "succeeds"}`,
    { timeout: 10_000 },
    async (t) => {
      let { config, cleanup } = await createFixture(t, { "icon.svg": svg })

      let server = await createServer({
        ...config,
        server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
      })

      cleanup(() => server.close())
      await server.listen()

      let origin = server.resolvedUrls?.local[0]
      assert.ok(origin)
      let url = new URL("/assets/sprite.svg", origin)
      let iconPath = path.join(config.root, "icon.svg")
      let clientRead = pauseNextRead()
      let ssrRead = pauseNextRead()
      let reads = 0
      t.mock.method(fileOps, "readFile", async (file: string, encoding: BufferEncoding) => {
        let content = await fsp.readFile(file, encoding)

        if (file !== iconPath) return content
        let read = ++reads

        if (read === 1) await clientRead.wait()

        if (read === 2) {
          await ssrRead.wait()

          if (failSsr) throw new Error("SSR SVG read failed")
        }

        return content
      })

      let client = server.transformRequest("/icon.svg")

      let resumeClient = await Promise.race([
        clientRead.started,
        client.then(() => assert.fail("expected a pending client SVG read")),
      ])

      try {
        await fsp.writeFile(iconPath, svg.replace("0 0 1 1", "0 0 1 2"))
        let ssr = server.environments.ssr.transformRequest("/icon.svg")

        let resumeSsr = await Promise.race([
          ssrRead.started,
          ssr.then(() => assert.fail("expected a pending SSR SVG read")),
        ])

        try {
          resumeClient()
          assert.match((await client)?.code ?? "", /\/assets\/sprite\.svg#icon-icon/)
          let first = await fetch(url)
          assert.equal(first.status, 200)
          assert.match(
            await first.text(),
            /<symbol\b(?=[^>]*id="icon-icon")(?=[^>]*viewBox="0 0 1 1")/,
          )
        } finally {
          resumeSsr()

          if (failSsr) await assert.rejects(ssr, /SSR SVG read failed/)
          else assert.match((await ssr)?.code ?? "", /\/assets\/sprite\.svg#icon-icon/)
        }

        let final = await fetch(url)
        assert.equal(final.status, 200)
        assert.match(await final.text(), new RegExp(`viewBox="0 0 1 ${failSsr ? 1 : 2}"`))
      } finally {
        resumeClient()
        await client
      }
    },
  )
}

test("createFixture runs cleanup hooks in LIFO order before removing the temp root", async (t) => {
  let events: string[] = []
  let fixtureRoot = ""

  await t.test("fixture lifecycle", async (subtest) => {
    let { config, cleanup } = await createFixture(subtest, { "icon.svg": svg })
    fixtureRoot = config.root
    cleanup(async () => {
      await fsp.access(fixtureRoot)
      events.push("first")
    })
    cleanup(async () => {
      await fsp.access(fixtureRoot)
      events.push("second")
    })
  })

  assert.deepEqual(events, ["second", "first"])
  await assert.rejects(fsp.access(fixtureRoot), { code: "ENOENT" })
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

test("AGENTS.md files only reference existing repo paths and live plugin APIs", async () => {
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

test("publishable packages declare sideEffects: false and emit no top-level side effects", async (t) => {
  let repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")

  let packages = [
    {
      name: "@mcansh/vite-plugin-svg-sprite",
      dir: path.join(repoRoot, "packages/vite-plugin-svg-sprite"),
    },
    {
      name: "@mcansh/svg-sprite-assembler",
      dir: path.join(repoRoot, "packages/svg-sprite-assembler"),
    },
  ]

  type ExportValue = string | { [condition: string]: ExportValue }

  for (let pkg of packages) {
    let manifest: {
      sideEffects?: boolean | string[]
      exports?: ExportValue
      publishConfig?: { exports?: ExportValue }
    } = JSON.parse(await fsp.readFile(path.join(pkg.dir, "package.json"), "utf8"))

    assert.equal(manifest.sideEffects, false, `${pkg.name} must declare sideEffects: false`)

    let targets: Array<{ label: string; exports: ExportValue | undefined }> = [
      { label: "source", exports: manifest.exports },
    ]

    let builtEntry = path.join(pkg.dir, "dist/index.js")

    if (
      await fsp
        .access(builtEntry)
        .then(() => true)
        .catch(() => false)
    ) {
      targets.push({ label: "dist", exports: manifest.publishConfig?.exports })
    }

    for (let target of targets) {
      let { config } = await createFixture(t, {})

      let consumerPkgDir = path.join(config.root, "node_modules", pkg.name)
      await fsp.mkdir(consumerPkgDir, { recursive: true })
      await fsp.writeFile(
        path.join(consumerPkgDir, "package.json"),
        JSON.stringify({ ...manifest, exports: target.exports }),
      )

      for (let folder of ["src", "dist"]) {
        let sourceDir = path.join(pkg.dir, folder)

        if (
          await fsp
            .access(sourceDir)
            .then(() => true)
            .catch(() => false)
        ) {
          await fsp.symlink(sourceDir, path.join(consumerPkgDir, folder))
        }
      }

      if (pkg.name === "@mcansh/vite-plugin-svg-sprite") {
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
          assert.equal(chunks.length, 1, `${pkg.name} (${target.label}) emits one client chunk`)
          let [chunk] = chunks
          assert.ok(chunk)

          return chunk.code
        }

        let inline = `const DEFAULT_COPY_ATTRS = ${JSON.stringify(pluginExports.DEFAULT_COPY_ATTRS)};\nconsole.log(DEFAULT_COPY_ATTRS);`
        let control = await buildClientCode(inline)
        let unused = await buildClientCode(`import ${JSON.stringify(pkg.name)};\n${inline}`)

        let partial = await buildClientCode(
          `import { DEFAULT_COPY_ATTRS } from ${JSON.stringify(pkg.name)};\nconsole.log(DEFAULT_COPY_ATTRS);`,
        )

        assert.equal(
          unused,
          control,
          `${pkg.name} (${target.label}) side-effect import adds no JavaScript`,
        )
        assert.equal(
          partial,
          control,
          `${pkg.name} (${target.label}) constant import adds no JavaScript`,
        )
        continue
      }

      let entries = {
        "unused.js": `import ${JSON.stringify(pkg.name)};\nexport let ok = 1;\n`,
        "partial.js": `import { SpriteRenderCache } from ${JSON.stringify(pkg.name)};\nconsole.log(SpriteRenderCache);\n`,
      }

      for (let [entry, source] of Object.entries(entries)) {
        await fsp.writeFile(path.join(config.root, entry), source)

        let result = await build({
          root: config.root,
          configFile: false,
          logLevel: "silent",
          build: {
            write: false,
            minify: false,
            lib: { entry: path.join(config.root, entry), formats: ["es"] },
            rollupOptions: {
              external: ["css-tree", "svgo", /^node:/],
              treeshake: entry === "partial.js" ? { moduleSideEffects: "no-external" } : undefined,
            },
          },
        })

        assert.ok(Array.isArray(result))
        let chunk = result[0]?.output.find((item) => item.type === "chunk")
        assert.ok(chunk?.type === "chunk")
        assert.doesNotMatch(
          chunk.code,
          /^\s*import\b/m,
          `${pkg.name} (${target.label}) ${entry} retained imports after tree-shaking:\n${chunk.code}`,
        )
      }
    }
  }
})

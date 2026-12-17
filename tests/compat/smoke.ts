import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import * as fsp from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { DEFAULT_COPY_ATTRS, svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { build, createServer, version } from "vite"

const root = import.meta.dirname
const icon = path.join(root, "icon.svg")
const entry = path.join(root, "entry.js")

await fsp.writeFile(
  icon,
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
)

await fsp.writeFile(
  entry,
  'import href, { symbolId } from "./icon.svg"; console.log(href, symbolId);',
)

const result = await build({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: svgSprite({ mode: "inline" }),
  build: { write: false, rollupOptions: { input: entry } },
})

assert.ok("output" in result)

const symbolId = `icon-icon-${createHash("sha512").update("icon.svg").digest("hex").slice(0, 16)}`
const chunk = result.output.find((file) => file.type === "chunk" && file.isEntry)

assert.ok(chunk?.type === "chunk", "Vite emitted an entry chunk")

assert.ok(chunk.code.includes(`#${symbolId}`), "the import points at the inline symbol id")

assert.ok(chunk.code.includes(`id=\\"${symbolId}\\"`) || chunk.code.includes(`id="${symbolId}"`))

const ssrEntry = path.join(root, "server.js")

await fsp.writeFile(
  ssrEntry,
  `
    export { default as href } from "./icon.svg";
    import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
    export function render() { return renderInlineSprite(["server.js"]); }
  `,
)

const ssrResult = await build({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: svgSprite({ mode: "inline" }),
  build: { ssr: ssrEntry, outDir: "dist-ssr" },
})

assert.ok("output" in ssrResult)

const ssrChunk = ssrResult.output.find((file) => file.type === "chunk" && file.isEntry)

assert.ok(ssrChunk)

const ssr = await import(pathToFileURL(path.join(root, "dist-ssr", ssrChunk.fileName)).href)

assert.equal(ssr.href, `#${symbolId}`)

assert.ok(ssr.render().includes(`<symbol id="${ssr.href.slice(1)}"`))

const globEntry = path.join(root, "glob.js")

await fsp.writeFile(
  globEntry,
  `
    export const eager = import.meta.glob("./icon.svg", { eager: true, import: "default" });
    export const lazy = import.meta.glob("./lazy.svg", { import: "default" });
    import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";
    export function render() { return renderInlineSprite(["glob.js"]); }
  `,
)

await fsp.copyFile(icon, path.join(root, "lazy.svg"))

const server = await createServer({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: svgSprite({ mode: "inline", symbolId: "icon-[name]" }),
  server: { middlewareMode: true, ws: false, watch: null },
})

try {
  let glob = await server.ssrLoadModule("/glob.js")
  assert.equal(glob.eager["./icon.svg"], "#icon-icon")
  assert.equal(await glob.lazy["./lazy.svg"](), "#icon-lazy")
  let html = glob.render()
  assert.match(html, /<symbol id="icon-icon"/)
  assert.doesNotMatch(html, /<symbol id="icon-lazy"/)
} finally {
  await server.close()
}

const sheetEntry = path.join(root, "sheet.js")

await fsp.writeFile(
  sheetEntry,
  `
    import icon from "./icon.svg";
    import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite";
    console.log(icon, spriteUrl);
  `,
)

const sheetResult = await build({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: [svgSprite({ symbolId: "icon-[name]" })],
  build: { write: false, rollupOptions: { input: sheetEntry } },
})

assert.ok("output" in sheetResult)

const sheetAsset = sheetResult.output.find(
  (file) => file.type === "asset" && file.fileName.endsWith(".svg"),
)

const sheetChunk = sheetResult.output.find((file) => file.type === "chunk" && file.isEntry)

assert.ok(sheetAsset?.type === "asset")

assert.match(String(sheetAsset.source), /<symbol id="icon-icon"/)

assert.ok(sheetChunk?.type === "chunk")

assert.match(sheetChunk.code, /#icon-icon/)

assert.doesNotMatch(sheetChunk.code, /inline-svg-sprite/)

const routeHome = path.join(root, "route-home.js")
const routeAbout = path.join(root, "route-about.js")

await fsp.writeFile(
  path.join(root, "route-b.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M2 0h1v1z"/></svg>',
)

await fsp.writeFile(routeHome, 'import { href } from "./icon.svg"; console.log(href);')

await fsp.writeFile(routeAbout, 'import { href } from "./route-b.svg"; console.log(href);')

const routeResult = await build({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: [svgSprite({ mode: "route-sheet", symbolId: "icon-[name]" })],
  build: {
    write: false,
    rollupOptions: { input: { home: routeHome, about: routeAbout } },
  },
})

assert.ok("output" in routeResult)

const routeSheets = routeResult.output.filter(
  (file) => file.type === "asset" && file.fileName.endsWith(".svg"),
)

assert.equal(routeSheets.length, 2)

const homeSheet = routeSheets.find(
  (file) => file.type === "asset" && String(file.source).includes("icon-icon"),
)

const aboutSheet = routeSheets.find(
  (file) => file.type === "asset" && String(file.source).includes("icon-route-b"),
)

assert.ok(homeSheet?.type === "asset")

assert.ok(aboutSheet?.type === "asset")

assert.notEqual(homeSheet.fileName, aboutSheet.fileName)

assert.match(String(homeSheet.source), /M0 0h1v1z/)

assert.doesNotMatch(String(homeSheet.source), /M2 0h1v1z/)

assert.match(String(aboutSheet.source), /M2 0h1v1z/)

for (let file of routeResult.output) {
  if (file.type !== "chunk" || !file.isEntry) continue

  assert.match(file.code, /\/assets\/route-sprite-[a-f0-9]{16}\.svg/)
  assert.match(file.code, /icon-/)
}

const require = createRequire(import.meta.url)

assert.equal(require("@mcansh/vite-plugin-svg-sprite").svgSprite, svgSprite)

assert.equal("inlineSvgSprite" in require("@mcansh/vite-plugin-svg-sprite"), false)

assert.equal(require("@mcansh/vite-plugin-svg-sprite/package.json").sideEffects, false)

const viteMajor = version.split(".")[0]

assert.equal(viteMajor, process.argv[2])

// Vite 7's Rollup resolves the Node-only re-export graph before tree-shaking it.
if (viteMajor === "8") {
  let treeshakeEntry = path.join(root, "treeshake.js")

  await fsp.writeFile(
    path.join(root, "index.html"),
    '<!doctype html><script type="module" src="/treeshake.js"></script>',
  )

  async function buildClientCode(source: string) {
    await fsp.writeFile(treeshakeEntry, source)

    let result = await build({
      root,
      configFile: false,
      logLevel: "silent",
      build: { write: false },
    })

    assert.ok("output" in result)
    let chunks = result.output.filter((file) => file.type === "chunk")
    assert.equal(chunks.length, 1, "the client build emits a single JavaScript chunk")
    let [chunk] = chunks
    assert.ok(chunk)

    return chunk.code
  }

  let control = await buildClientCode(
    `const DEFAULT_COPY_ATTRS = ${JSON.stringify(DEFAULT_COPY_ATTRS)}; console.log(DEFAULT_COPY_ATTRS);`,
  )

  let partial = await buildClientCode(
    'import { DEFAULT_COPY_ATTRS } from "@mcansh/vite-plugin-svg-sprite"; console.log(DEFAULT_COPY_ATTRS);',
  )

  assert.equal(
    partial,
    control,
    "importing only DEFAULT_COPY_ATTRS adds no JavaScript to the client",
  )
}

process.stdout.write(
  `Packed plugin passed the ESM smoke test on ${process.version} with Vite ${version}.\n`,
)

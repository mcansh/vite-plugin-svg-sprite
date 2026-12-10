import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import * as fsp from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"

import { DEFAULT_COPY_ATTRS, svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { build, version } from "vite"

const root = import.meta.dirname
const icon = path.join(root, "icon.svg")
const entry = path.join(root, "entry.js")

await fsp.writeFile(
  icon,
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
)

await fsp.writeFile(entry, 'import icon from "./icon.svg"; console.log(icon);')

const result = await build({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: svgSprite(),
  build: { write: false, rollupOptions: { input: entry } },
})

assert.ok("output" in result)

const sprite = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".svg"))

assert.ok(sprite?.type === "asset", "Vite emitted an SVG sprite")

const symbolId = `icon-icon-${createHash("sha512").update("icon.svg").digest("hex").slice(0, 8)}`

assert.ok(
  String(sprite.source).includes(`id="${symbolId}"`),
  "the sprite contains the expected symbol",
)

const chunk = result.output.find((file) => file.type === "chunk" && file.isEntry)

assert.ok(
  chunk?.type === "chunk" && chunk.code.includes(`/${sprite.fileName}#${symbolId}`),
  "the import points to the sprite",
)

const require = createRequire(import.meta.url)

assert.equal(require("@mcansh/vite-plugin-svg-sprite").svgSprite, svgSprite)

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

import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"

import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { build } from "vite"
import vitePackage from "vite/package.json" with { type: "json" }

const root = import.meta.dirname
const icon = path.join(root, "icon.svg")
const entry = path.join(root, "entry.js")

await writeFile(
  icon,
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>',
)

await writeFile(entry, 'import icon from "./icon.svg"; console.log(icon);')

const result = await build({
  root,
  configFile: false,
  logLevel: "silent",
  plugins: svgSprite(),
  build: { write: false, rollupOptions: { input: entry } },
})

const sprite = result.output.find((file) => file.type === "asset" && file.fileName.endsWith(".svg"))

assert.ok(sprite, "Vite emitted an SVG sprite")

const symbolId = `icon-icon-${createHash("sha512").update("icon.svg").digest("hex").slice(0, 8)}`

assert.ok(
  String(sprite.source).includes(`id="${symbolId}"`),
  "the sprite contains the expected symbol",
)

const chunk = result.output.find((file) => file.type === "chunk" && file.isEntry)

assert.ok(
  chunk?.code.includes(`/${sprite.fileName}#${symbolId}`),
  "the import points to the sprite",
)

const require = createRequire(import.meta.url)

assert.throws(() => require("@mcansh/vite-plugin-svg-sprite"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
})

assert.equal(vitePackage.version.split(".")[0], process.argv[2])

process.stdout.write(
  `Packed plugin passed the ESM smoke test on ${process.version} with Vite ${vitePackage.version}.\n`,
)

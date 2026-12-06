import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

// node --conditions=sprite-source tests/bench-sprite.mjs [icon-count] [baseline-index.ts]
const pluginPath = new URL("../packages/vite-plugin-svg-sprite/src/index.ts", import.meta.url)
const require = createRequire(pluginPath)
const { createServer } = await import(pathToFileURL(require.resolve("vite")))
const { svgSprite } = await import(pluginPath)
const baseline = process.argv[3] && (await import(pathToFileURL(path.resolve(process.argv[3]))))
const count = Number(process.argv[2] ?? 2_000)
assert.ok(Number.isSafeInteger(count) && count > 0)

let fixtures = Array.from({ length: count }, (_, index) => {
  let name = `icon-${index}`
  let file = `${name}.svg`
  let digest = createHash("sha512").update(file).digest("hex").slice(0, 8)
  return { file, digest, url: `/assets/sprite.svg#icon-${name}-${digest}` }
})
assert.equal(new Set(fixtures.map(({ digest }) => digest)).size, count)
let root = await mkdtemp(path.join(tmpdir(), "svg-sprite-bench-"))

async function measure(plugin) {
  let server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: plugin(),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  })
  try {
    let started = performance.now()
    for (let { file, url } of fixtures) {
      let result = await server.transformRequest(`/${file}`)
      assert.ok(result?.code.includes(JSON.stringify(url)), file)
    }
    return Math.round(performance.now() - started)
  } finally {
    await server.close()
  }
}

try {
  for (let { file } of fixtures) {
    await writeFile(path.join(root, file), '<svg viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>')
  }
  for (let index = 0; index < 5; index++) {
    let before = baseline && index % 2 === 0 ? await measure(baseline.svgSprite) : undefined
    let after = await measure(svgSprite)
    if (baseline && index % 2 !== 0) before = await measure(baseline.svgSprite)
    console.log(JSON.stringify({ transforms: count, beforeMs: before, afterMs: after }))
  }
} finally {
  await rm(root, { recursive: true, force: true })
}

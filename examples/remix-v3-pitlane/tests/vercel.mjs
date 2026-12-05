import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

test("the Vercel build serves SSR and packages the assets it references", async () => {
  const app = new URL("../", import.meta.url)
  const vite = new URL("./bin/vite.js", import.meta.resolve("vite/package.json"))
  execFileSync(process.execPath, [fileURLToPath(vite), "build"], {
    cwd: app,
    env: { ...process.env, VERCEL: "1" },
  })

  const output = new URL(".vercel/output/", app)
  const config = JSON.parse(await readFile(new URL("config.json", output), "utf8"))
  assert.equal(config.version, 3)
  const filesystem = config.routes.findIndex((route) => route.handle === "filesystem")
  const fallback = config.routes.findIndex((route) => route.dest === "/__server")
  assert.ok(filesystem >= 0 && fallback > filesystem)

  const { default: handler } = await import(
    new URL("functions/__server.func/index.mjs", output).href
  )
  const response = await handler.fetch(new Request("https://example.test/"), {})
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.match(html, /<h1>SVG sprite<\/h1>/)

  const staticDir = new URL("static/", output)
  const icons = [...html.matchAll(/<use href="\/([^"#]+\.svg)#([^"]+)"/g)]
  assert.deepEqual(
    icons.map(([, , symbol]) => symbol.split("-")[1]),
    ["star", "plus"],
  )
  for (const [, path, symbol] of icons) {
    const sprite = await readFile(new URL(path, staticDir), "utf8")
    assert.ok(sprite.includes(`<symbol id="${symbol}"`), `${path} is missing ${symbol}`)
  }

  const entry = html.match(/<script type="module" src="\/([^"]+)"/)?.[1]
  assert.ok(entry)
  await readFile(new URL(entry, staticDir))
  await readFile(new URL("favicon.ico", staticDir))

  const missing = await handler.fetch(new Request("https://example.test/missing"), {})
  assert.equal(missing.status, 404)
})

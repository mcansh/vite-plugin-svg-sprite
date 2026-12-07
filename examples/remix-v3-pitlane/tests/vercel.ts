import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import * as fsp from "node:fs/promises"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

test("the Vercel build serves SSR and packages the assets it references", async () => {
  let app = new URL("../", import.meta.url)
  let vite = new URL("./bin/vite.js", import.meta.resolve("vite/package.json"))
  execFileSync(process.execPath, [fileURLToPath(vite), "build"], {
    cwd: app,
    env: { ...process.env, VERCEL: "1", NITRO_PRESET: "vercel" },
  })

  let output = new URL(".vercel/output/", app)

  let config: { version: number; routes: { handle?: string; dest?: string }[] } = JSON.parse(
    await fsp.readFile(new URL("config.json", output), "utf8"),
  )

  assert.equal(config.version, 3)
  let filesystem = config.routes.findIndex((route) => route.handle === "filesystem")
  let fallback = config.routes.findIndex((route) => route.dest === "/__server")
  assert.ok(filesystem >= 0 && fallback > filesystem)

  let {
    default: handler,
  }: {
    default: { fetch(request: Request, env: Record<string, never>): Promise<Response> }
  } = await import(new URL("functions/__server.func/index.mjs", output).href)

  let response = await handler.fetch(new Request("https://example.test/"), {})
  assert.equal(response.status, 200)
  let html = await response.text()
  assert.match(html, /<h1>SVG Sprite Gallery<\/h1>/)
  assert.match(html, /Load star icon/)

  let staticDir = new URL("static/", output)
  let icons = [...html.matchAll(/<use href="\/([^"#]+\.svg)#([^"]+)"/g)]
  let clock = icons.find(([, , symbol]) => symbol.startsWith("icon-alarm-clock-"))
  assert.ok(clock)
  let linkedSprite = html.match(/<a href="\/([^"]+\.svg)" class="sprite-link"/)?.[1]
  assert.ok(linkedSprite)
  let gallerySprite = await fsp.readFile(new URL(linkedSprite, staticDir), "utf8")

  for (let icon of ["sprite-sunrise", "sprite-twilight", "beaker", "eye", "alarm-clock"]) {
    assert.ok(gallerySprite.includes(`id="icon-${icon}-`), `gallery sprite is missing ${icon}`)
  }

  assert.equal(icons.filter(([, , symbol]) => symbol.startsWith("icon-wrench-")).length, 2)

  let assetsDir = new URL("assets/", staticDir)
  let sprites = (await fsp.readdir(assetsDir)).filter((file) => /^sprite-[^.]+\.svg$/.test(file))

  let contents = await Promise.all(
    sprites.map((file) => fsp.readFile(new URL(file, assetsDir), "utf8")),
  )

  let clientSprite = contents.find(
    (sprite) => sprite.includes('id="icon-plus-') && !sprite.includes(`id="${clock[2]}"`),
  )

  assert.ok(clientSprite, "client sprite must contain the plus without the server-only clock")

  for (let [, path, symbol] of icons) {
    let sprite = await fsp.readFile(new URL(path, staticDir), "utf8")
    assert.ok(sprite.includes(`<symbol id="${symbol}"`), `${path} is missing ${symbol}`)
  }

  let entry = html.match(/<script type="module" src="\/([^"]+)"/)?.[1]
  assert.ok(entry)
  await fsp.readFile(new URL(entry, staticDir))
  await fsp.readFile(new URL("favicon.ico", staticDir))

  let missing = await handler.fetch(new Request("https://example.test/missing"), {})
  assert.equal(missing.status, 404)
})

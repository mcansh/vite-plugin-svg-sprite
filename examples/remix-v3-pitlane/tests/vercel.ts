import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import * as fsp from "node:fs/promises"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

test("the Vercel build serves the route sprite in the initial HTML", async () => {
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
  assert.match(html, /href="\/marks"/)
  assert.match(html, /href="\/stream"/)
  assert.match(html, /href="\/weather"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /id="sprite-readout"/)
  assert.match(html, /id="inline-svg-sprite"/)
  assert.doesNotMatch(html, /display:\s*none/)

  let sprite = html.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(sprite)

  for (let icon of ["sprite-sunrise", "sprite-twilight", "beaker", "eye", "alarm-clock", "plus"]) {
    assert.match(sprite, new RegExp(`id="icon-${icon}-`), `inline sprite is missing ${icon}`)
  }

  let lazyStar = `icon-star-${createHash("sha512")
    .update("app/actions/icons/lazy/star.svg")
    .digest("hex")
    .slice(0, 16)}`

  let staticStar = `icon-star-${createHash("sha512")
    .update("app/actions/icons/star.svg")
    .digest("hex")
    .slice(0, 16)}`

  assert.doesNotMatch(sprite, new RegExp(`id="${lazyStar}"`))
  assert.doesNotMatch(sprite, new RegExp(`id="${staticStar}"`))
  assert.equal([...html.matchAll(/<use href="#icon-wrench-/g)].length, 2)
  assert.equal([...sprite.matchAll(/id="icon-alarm-clock-/g)].length, 1)

  let staticDir = new URL("static/", output)
  let assetFiles = await fsp.readdir(new URL("assets/", staticDir))
  let lazySource = ""

  for (let file of assetFiles) {
    if (!file.endsWith(".js")) continue
    let source = await fsp.readFile(new URL(`assets/${file}`, staticDir), "utf8")

    if (source.includes(lazyStar)) lazySource = source
  }

  assert.match(lazySource, new RegExp(lazyStar))
  let staticSource = ""

  for (let file of assetFiles) {
    if (!file.endsWith(".js")) continue
    let source = await fsp.readFile(new URL(`assets/${file}`, staticDir), "utf8")

    if (source.includes(staticStar)) staticSource = source
  }

  assert.match(staticSource, new RegExp(staticStar))
  let entry = html.match(/<script type="module" src="\/([^"]+)"/)?.[1]
  assert.ok(entry)
  await fsp.readFile(new URL(entry, staticDir))
  await fsp.readFile(new URL("favicon.ico", staticDir))

  let marksResponse = await handler.fetch(new Request("https://example.test/marks"), {})
  assert.equal(marksResponse.status, 200)
  let marksHtml = await marksResponse.text()
  assert.match(marksHtml, /<h1>Field marks<\/h1>/)
  assert.match(marksHtml, /id="sprite-symbol-ids"/)
  assert.match(marksHtml, /href="\/"/)
  let marksSprite = marksHtml.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(marksSprite)
  assert.match(marksSprite, /id="icon-compass-/)
  assert.match(marksSprite, /id="icon-bookmark-/)
  assert.match(marksSprite, /id="icon-camera-/)
  assert.match(marksSprite, /id="icon-flag-/)
  assert.doesNotMatch(marksSprite, /id="icon-beaker-/)
  assert.doesNotMatch(sprite, /id="icon-compass-/)
  assert.doesNotMatch(sprite, /id="icon-flag-/)
  assert.doesNotMatch(sprite, /id="icon-moon-/)
  assert.doesNotMatch(sprite, /id="icon-bell-/)

  let streamStarted = Date.now()
  let streamResponse = await handler.fetch(new Request("https://example.test/stream"), {})
  assert.equal(streamResponse.status, 200)
  let streamReader = streamResponse.body?.getReader()
  assert.ok(streamReader)
  let streamDecoder = new TextDecoder()
  let streamFirst = await streamReader.read()
  let streamElapsed = Date.now() - streamStarted
  let streamText = streamDecoder.decode(streamFirst.value)
  assert.ok(streamElapsed < 700, `first stream chunk waited ${streamElapsed}ms`)
  assert.match(streamText, /href="#icon-sun-/)
  assert.doesNotMatch(streamText, /href="#icon-map-/)
  assert.doesNotMatch(streamText, /<\/body>/)
  let streamRest = ""

  while (true) {
    let chunk = await streamReader.read()

    if (chunk.done) break
    streamRest += streamDecoder.decode(chunk.value)
  }

  let streamHtml = streamText + streamRest
  assert.match(streamHtml, /href="#icon-map-/)
  assert.match(streamHtml, /id="sprite-readout"/)
  let streamSprite = streamHtml.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(streamSprite)
  assert.match(streamSprite, /id="icon-sun-/)
  assert.match(streamSprite, /id="icon-map-/)
  assert.doesNotMatch(streamSprite, /id="icon-beaker-/)
  assert.match(streamHtml, /<svg id="inline-svg-sprite"[\s\S]*?<\/svg>\s*<\/body>/)

  let weatherResponse = await handler.fetch(new Request("https://example.test/weather"), {})
  assert.equal(weatherResponse.status, 200)
  let weatherHtml = await weatherResponse.text()
  assert.match(weatherHtml, /<h1>Weather<\/h1>/)
  assert.match(weatherHtml, /href="#icon-moon-/)
  assert.match(weatherHtml, /href="#icon-cloud-/)
  let weatherSprite = weatherHtml.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(weatherSprite)
  assert.match(weatherSprite, /id="icon-moon-/)
  assert.match(weatherSprite, /id="icon-cloud-/)
  assert.doesNotMatch(weatherSprite, /id="icon-beaker-/)
  assert.doesNotMatch(weatherSprite, /id="icon-bell-/)

  let signalsResponse = await handler.fetch(new Request("https://example.test/signals"), {})
  assert.equal(signalsResponse.status, 200)
  let signalsHtml = await signalsResponse.text()
  assert.match(signalsHtml, /<h1>Signals<\/h1>/)
  assert.match(signalsHtml, /href="#icon-bell-/)
  assert.match(signalsHtml, /href="#icon-zap-/)
  let signalsSprite = signalsHtml.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(signalsSprite)
  assert.match(signalsSprite, /id="icon-bell-/)
  assert.match(signalsSprite, /id="icon-zap-/)
  assert.doesNotMatch(signalsSprite, /id="icon-moon-/)

  let missing = await handler.fetch(new Request("https://example.test/missing"), {})
  assert.equal(missing.status, 404)
})

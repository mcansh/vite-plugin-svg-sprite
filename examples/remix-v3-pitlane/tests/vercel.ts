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
  assert.match(html, /href="\/tools"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /href="\/stream"/)
  assert.match(html, /href="\/weather"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /id="sprite-readout"/)
  assert.match(html, /id="sprite-sheet-urls"/)
  assert.doesNotMatch(html, /id="inline-svg-sprite"/)
  assert.doesNotMatch(html, /display:\s*none/)

  let staticDir = new URL("static/", output)

  function iconHrefs(page: string) {
    return [...page.matchAll(/<use href="([^"]+)"/g)].map((match) => {
      let href = match[1] ?? ""
      assert.match(href, /^\/assets\/route-sprite-[a-f0-9]{16}\.svg#icon-/)

      return href
    })
  }

  async function sheetSource(href: string) {
    let file = href.split("#")[0]?.replace(/^\//, "")
    assert.ok(file)

    return fsp.readFile(new URL(file, staticDir), "utf8")
  }

  let homeHrefs = iconHrefs(html)
  let homeSheet = homeHrefs[0]?.split("#")[0]
  assert.ok(homeSheet)
  assert.ok(homeHrefs.every((href) => href.startsWith(`${homeSheet}#`)))
  let sprite = await sheetSource(homeHrefs[0] ?? "")

  for (let icon of ["sprite-sunrise", "sprite-twilight", "beaker", "eye", "alarm-clock", "plus"]) {
    assert.match(sprite, new RegExp(`id="icon-${icon}-`), `route sheet is missing ${icon}`)
    assert.match(html, new RegExp(`href="${homeSheet}#icon-${icon}-`))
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
  assert.match(sprite, new RegExp(`id="${staticStar}"`))
  assert.equal([...html.matchAll(/<use href="[^"]*#icon-wrench-/g)].length, 2)
  assert.equal([...sprite.matchAll(/id="icon-alarm-clock-/g)].length, 1)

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

  async function routeSheet(path: string, heading: string, icon: string) {
    let pageResponse = await handler.fetch(new Request(`https://example.test${path}`), {})
    assert.equal(pageResponse.status, 200, path)
    let page = await pageResponse.text()
    assert.match(page, new RegExp(heading))
    assert.match(page, /id="sprite-sheet-urls"/)
    assert.match(page, /href="\/"/)
    let hrefs = iconHrefs(page)
    let sheet = hrefs[0]?.split("#")[0]
    assert.ok(sheet)
    assert.notEqual(sheet, homeSheet)
    assert.ok(hrefs.every((href) => href.startsWith(`${sheet}#`)))
    let source = await sheetSource(hrefs[0] ?? "")
    assert.match(source, new RegExp(`id="icon-${icon}-`))
    assert.doesNotMatch(source, /id="icon-beaker-/)
    assert.doesNotMatch(sprite, new RegExp(`id="icon-${icon}-`))

    return source
  }

  let marksSprite = await routeSheet("/marks", "<h1>Field marks</h1>", "compass")
  assert.match(marksSprite, /id="icon-bookmark-/)
  assert.match(marksSprite, /id="icon-camera-/)
  assert.match(marksSprite, /id="icon-flag-/)
  await routeSheet("/tools", "<h1>Bench tools</h1>", "hammer")
  let weatherSprite = await routeSheet("/weather", "<h1>Weather</h1>", "moon")
  assert.match(weatherSprite, /id="icon-cloud-/)
  let signalsSprite = await routeSheet("/signals", "<h1>Signals</h1>", "bell")
  assert.match(signalsSprite, /id="icon-zap-/)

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
  assert.equal(streamResponse.headers.get("Content-Length"), null)
  assert.match(streamText, /href="\/assets\/route-sprite-[a-f0-9]{16}\.svg#icon-sun-/)
  assert.match(streamText, /id="sprite-sheet-url"/)
  assert.doesNotMatch(streamText, /icon-map-/)
  assert.doesNotMatch(streamText, /<\/body>/)
  assert.doesNotMatch(streamText, /id="inline-svg-sprite"/)
  let streamRest = ""

  while (true) {
    let chunk = await streamReader.read()

    if (chunk.done) break
    streamRest += streamDecoder.decode(chunk.value)
  }

  let streamHtml = streamText + streamRest
  let streamHrefs = iconHrefs(streamHtml)
  let streamSheet = streamHrefs[0]?.split("#")[0]
  assert.ok(streamSheet)
  assert.notEqual(streamSheet, homeSheet)
  assert.ok(streamHrefs.every((href) => href.startsWith(`${streamSheet}#`)))
  assert.match(streamHtml, /#icon-map-/)
  assert.match(streamHtml, /id="sprite-readout"/)
  let streamSprite = await sheetSource(streamHrefs[0] ?? "")
  assert.match(streamSprite, /id="icon-sun-/)
  assert.match(streamSprite, /id="icon-map-/)
  assert.doesNotMatch(streamSprite, /id="icon-beaker-/)
  assert.doesNotMatch(streamHtml, /id="inline-svg-sprite"/)

  let missing = await handler.fetch(new Request("https://example.test/missing"), {})
  assert.equal(missing.status, 404)
})

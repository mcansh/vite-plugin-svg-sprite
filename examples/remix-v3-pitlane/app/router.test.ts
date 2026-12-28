import assert from "node:assert/strict"
import { test } from "node:test"

import "../svg-module.js"

// The sprite hook has to be registered before the page's `.svg` imports load.
async function loadRouter() {
  let { router } = await import("./router.ts")

  return router
}

function sheetUrl(html: string, name: string) {
  let match = html.match(new RegExp(`href="(/__route_sheet/[a-f0-9]{8}\\.svg)#icon-${name}"`))

  assert.ok(match, name)

  return match[1]
}

test("the home page renders server and client sprite icons", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/"))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff")

  let html = await response.text()
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-alarm-clock"/)
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-beaker"/)
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-plus"/)
  assert.doesNotMatch(html, /id="inline-svg-sprite"/)
  assert.match(html, /href="\/marks"/)
  assert.match(html, /href="\/tools"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /href="\/stream"/)
  assert.match(html, /href="\/weather"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /id="sprite-readout"/)
  assert.match(html, /id="sprite-sheet-urls"/)
  assert.equal([...html.matchAll(/<strong>Wrench<\/strong>/g)].length, 2)
})

test("each route references a different external sheet", async () => {
  let router = await loadRouter()

  async function html(path: string) {
    let response = await router.fetch(new Request(`http://localhost${path}`))
    assert.equal(response.status, 200)

    return response.text()
  }

  let home = sheetUrl(await html("/"), "beaker")
  let marks = sheetUrl(await html("/marks"), "compass")
  let tools = sheetUrl(await html("/tools"), "hammer")
  let weather = sheetUrl(await html("/weather"), "moon")
  let signals = sheetUrl(await html("/signals"), "bell")

  assert.equal(new Set([home, marks, tools, weather, signals]).size, 5)
  let marksHtml = await html("/marks")
  assert.match(marksHtml, /<h1>Field marks<\/h1>/)
  assert.doesNotMatch(marksHtml, /#icon-beaker"/)
  assert.match(marksHtml, /#icon-flag"/)
  let toolsHtml = await html("/tools")
  assert.match(toolsHtml, /<h1>Bench tools<\/h1>/)
  assert.doesNotMatch(toolsHtml, /#icon-beaker"|#icon-compass"|#icon-bell"/)
  let signalsHtml = await html("/signals")
  assert.match(signalsHtml, /<h1>Signals<\/h1>/)
  assert.doesNotMatch(signalsHtml, /#icon-hammer"|#icon-beaker"/)
  assert.match(signalsHtml, /aria-current="page"/)
  assert.match(signalsHtml, /id="sprite-symbol-ids"/)
})

test("the weather page renders moon and cloud", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/weather"))
  assert.equal(response.status, 200)
  let html = await response.text()
  assert.match(html, /<h1>Weather<\/h1>/)
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-moon"/)
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-cloud"/)
  assert.doesNotMatch(html, /#icon-beaker"/)
  assert.doesNotMatch(html, /#icon-bell"/)
  assert.doesNotMatch(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="sprite-sheet-urls"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /aria-current="page"/)
})

test("the signals page renders bell and zap", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/signals"))
  assert.equal(response.status, 200)
  let html = await response.text()
  assert.match(html, /<h1>Signals<\/h1>/)
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-bell"/)
  assert.match(html, /<use href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-zap"/)
  assert.doesNotMatch(html, /#icon-moon"/)
  assert.doesNotMatch(html, /id="inline-svg-sprite"/)
  assert.match(html, /id="sprite-symbol-ids"/)
})

test("the stream route flushes the first chunk before the second chunk", async () => {
  let router = await loadRouter()
  let started = Date.now()
  let response = await router.fetch(new Request("http://localhost/stream"))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("Content-Type")?.includes("text/html"), true)
  assert.equal(response.headers.get("Content-Length"), null)
  let reader = response.body?.getReader()
  assert.ok(reader)
  let decoder = new TextDecoder()
  let first = await reader.read()
  let elapsed = Date.now() - started
  let text = decoder.decode(first.value)

  assert.ok(elapsed < 700, `first chunk waited ${elapsed}ms`)
  assert.match(text, /<h1>Streamed marks<\/h1>/)
  assert.match(text, /href="\/__route_sheet\/[a-f0-9]{8}\.svg#icon-sun"/)
  assert.match(text, /id="sprite-sheet-url"/)
  assert.match(text, /href="\/tools"/)
  assert.match(text, /href="\/signals"/)
  assert.doesNotMatch(text, /#icon-map/)
  assert.doesNotMatch(text, /<\/body>/)
  assert.doesNotMatch(text, /id="inline-svg-sprite"/)

  let rest = ""

  while (true) {
    let chunk = await reader.read()

    if (chunk.done) break
    rest += decoder.decode(chunk.value)
  }

  let html = text + rest
  assert.equal(sheetUrl(html, "sun"), sheetUrl(html, "map"))
  assert.match(html, /id="stream-second"/)
  assert.doesNotMatch(html, /id="inline-svg-sprite"/)
})

test("the stream readout stops when the symbol ids are unchanged", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/stream"))
  let html = ""
  let reader = response.body?.getReader()
  assert.ok(reader)
  let decoder = new TextDecoder()

  while (true) {
    let chunk = await reader.read()

    if (chunk.done) break
    html += decoder.decode(chunk.value)
  }

  let script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)
  let writes = 0
  let notifications = 0
  let observers: Array<() => void> = []

  function notify() {
    notifications += 1

    if (notifications > 20) throw new Error("the readout observer reentered")

    for (let observer of observers) observer()
  }

  let document = {
    querySelectorAll(selector: string) {
      if (selector !== "use") return []

      return [{ getAttribute: () => "/__route_sheet/sheet.svg#icon-sun" }]
    },
    getElementById(id: string) {
      if (id === "sprite-sheet-url") {
        return { getAttribute: () => "/__route_sheet/sheet.svg" }
      }

      if (id === "sprite-symbol-count") {
        return {
          set textContent(_value: string) {
            writes += 1
            notify()
          },
        }
      }

      if (id === "sprite-symbol-ids" || id === "sprite-file-symbols") {
        return {
          replaceChildren() {
            writes += 1
            notify()
          },
          append() {},
        }
      }

      return null
    },
    createElement() {
      return { textContent: "", append() {} }
    },
    documentElement: {},
  }

  let MutationObserver = class {
    #callback: () => void

    constructor(callback: () => void) {
      this.#callback = callback
    }

    observe() {
      observers.push(() => this.#callback())
    }
  }

  let previousFetch = globalThis.fetch

  globalThis.fetch = async () => new Response(null, { status: 404 })

  try {
    new Function("document", "MutationObserver", script)(document, MutationObserver)
  } finally {
    globalThis.fetch = previousFetch
  }

  assert.equal(writes, 2)
  assert.ok(notifications < 20)
})

test("an unknown path is not found", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/missing"))
  assert.equal(response.status, 404)
})

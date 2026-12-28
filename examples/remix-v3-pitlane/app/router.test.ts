import assert from "node:assert/strict"
import { test } from "node:test"

import "../svg-module.js"

// The sprite hook has to be registered before the page's `.svg` imports load.
async function loadRouter() {
  let { router } = await import("./router.ts")

  return router
}

test("the home page renders server and client sprite icons", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/"))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff")

  let html = await response.text()
  assert.match(html, /<use href="#icon-alarm-clock"/)
  assert.match(html, /<use href="#icon-beaker"/)
  assert.match(html, /<use href="#icon-plus"/)
  assert.match(html, /id="inline-svg-sprite"/)
  assert.match(html, /href="\/marks"/)
  assert.match(html, /href="\/stream"/)
  assert.match(html, /href="\/weather"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /id="sprite-readout"/)
  assert.equal([...html.matchAll(/<strong>Wrench<\/strong>/g)].length, 2)
})

test("the marks page renders a different icon set", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/marks"))
  assert.equal(response.status, 200)
  let html = await response.text()
  assert.match(html, /<h1>Field marks<\/h1>/)
  assert.match(html, /<use href="#icon-compass"/)
  assert.match(html, /<use href="#icon-bookmark"/)
  assert.match(html, /<use href="#icon-camera"/)
  assert.match(html, /<use href="#icon-flag"/)
  assert.doesNotMatch(html, /<use href="#icon-beaker"/)
  assert.match(html, /href="\/"/)
  assert.match(html, /aria-current="page"/)
  assert.match(html, /id="sprite-symbol-ids"/)
})

test("the weather page renders moon and cloud", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/weather"))
  assert.equal(response.status, 200)
  let html = await response.text()
  assert.match(html, /<h1>Weather<\/h1>/)
  assert.match(html, /<use href="#icon-moon"/)
  assert.match(html, /<use href="#icon-cloud"/)
  assert.doesNotMatch(html, /<use href="#icon-beaker"/)
  assert.doesNotMatch(html, /<use href="#icon-bell"/)
  let sprite = html.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(sprite)
  assert.match(sprite, /id="icon-moon"/)
  assert.match(sprite, /id="icon-cloud"/)
  assert.doesNotMatch(sprite, /id="icon-beaker"/)
  assert.match(html, /href="\/signals"/)
  assert.match(html, /aria-current="page"/)
})

test("the signals page renders bell and zap", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/signals"))
  assert.equal(response.status, 200)
  let html = await response.text()
  assert.match(html, /<h1>Signals<\/h1>/)
  assert.match(html, /<use href="#icon-bell"/)
  assert.match(html, /<use href="#icon-zap"/)
  assert.doesNotMatch(html, /<use href="#icon-moon"/)
  let sprite = html.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(sprite)
  assert.match(sprite, /id="icon-bell"/)
  assert.match(sprite, /id="icon-zap"/)
  assert.doesNotMatch(sprite, /id="icon-compass"/)
  assert.match(html, /id="sprite-symbol-ids"/)
})

test("the stream route flushes the first chunk before the second chunk", async () => {
  let router = await loadRouter()
  let started = Date.now()
  let response = await router.fetch(new Request("http://localhost/stream"))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("Content-Type")?.includes("text/html"), true)
  let reader = response.body?.getReader()
  assert.ok(reader)
  let decoder = new TextDecoder()
  let first = await reader.read()
  let elapsed = Date.now() - started
  let text = decoder.decode(first.value)

  assert.ok(elapsed < 700, `first chunk waited ${elapsed}ms`)
  assert.match(text, /<h1>Streamed marks<\/h1>/)
  assert.match(text, /href="#icon-sun"/)
  assert.match(text, /id="sprite-readout"/)
  assert.doesNotMatch(text, /href="#icon-map"/)
  assert.doesNotMatch(text, /<\/body>/)

  let rest = ""

  while (true) {
    let chunk = await reader.read()

    if (chunk.done) break
    rest += decoder.decode(chunk.value)
  }

  let html = text + rest
  assert.match(html, /href="#icon-map"/)
  assert.match(html, /id="stream-second"/)
  let sprite = html.match(/<svg id="inline-svg-sprite"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(sprite)
  assert.match(sprite, /id="icon-sun"/)
  assert.match(sprite, /id="icon-map"/)
  assert.match(html, /<svg id="inline-svg-sprite"[\s\S]*?<\/svg>\s*<\/body>/)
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
    getElementById(id: string) {
      if (id === "inline-svg-sprite") {
        return { querySelectorAll: () => [{ id: "icon-sun" }] }
      }

      if (id === "sprite-symbol-count") {
        return {
          set textContent(_value: string) {
            writes += 1
            notify()
          },
        }
      }

      if (id === "sprite-symbol-ids") {
        return {
          replaceChildren() {
            writes += 1
            notify()
          },
          append() {},
        }
      }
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

  new Function("document", "MutationObserver", script)(document, MutationObserver)
  assert.equal(writes, 2)
  assert.ok(notifications < 20)
})

test("an unknown path is not found", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/missing"))
  assert.equal(response.status, 404)
})

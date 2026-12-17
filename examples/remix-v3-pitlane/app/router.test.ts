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

test("an unknown path is not found", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/missing"))
  assert.equal(response.status, 404)
})

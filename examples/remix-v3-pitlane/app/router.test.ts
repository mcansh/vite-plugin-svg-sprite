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
  assert.equal([...html.matchAll(/<strong>Wrench<\/strong>/g)].length, 2)
})

test("an unknown path is not found", async () => {
  let router = await loadRouter()
  let response = await router.fetch(new Request("http://localhost/missing"))
  assert.equal(response.status, 404)
})

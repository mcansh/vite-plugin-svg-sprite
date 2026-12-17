import assert from "node:assert/strict"
import { test } from "node:test"

import { renderSprite } from "@mcansh/svg-sprite-assembler"
import { parseHTML } from "linkedom"

import { runtimeSource } from "./runtime-source.ts"
import { extractSymbols, renderInlineSpriteHtml } from "./sprite-html.ts"

type SymbolRecord = { id: string; markup: string }

type Runtime = {
  ensureSymbols: (symbols: readonly SymbolRecord[], doc?: unknown) => void
  replaceSymbol: (id: string, markup: string, doc?: unknown) => void
  removeSymbol: (id: string, doc?: unknown) => void
}

const icon = (pathData: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="${pathData}"/></svg>`

async function loadRuntime(): Promise<Runtime> {
  return import("data:text/javascript;charset=utf-8," + encodeURIComponent(runtimeSource))
}

function symbols() {
  let rendered = renderSprite(
    [
      ["icon-shared", icon("M4 0h1v1z")],
      ["icon-next", icon("M5 0h1v1z")],
    ],
    { isolateLocalIds: true },
  )

  return extractSymbols(rendered)
}

test("SSR markup and a later chunk leave one copy of a shared symbol", async () => {
  let extracted = symbols()
  let shared = extracted.get("icon-shared")
  let next = extracted.get("icon-next")
  assert.ok(shared && next)

  let html = renderInlineSpriteHtml([{ id: "icon-shared", markup: shared }])
  let { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`)
  let runtime = await loadRuntime()

  runtime.ensureSymbols([{ id: "icon-shared", markup: shared }], document)
  runtime.ensureSymbols(
    [
      { id: "icon-shared", markup: shared },
      { id: "icon-next", markup: next },
    ],
    document,
  )

  assert.equal(document.querySelectorAll("#icon-shared").length, 1)
  assert.equal(document.querySelectorAll("#icon-next").length, 1)
  assert.equal(document.querySelectorAll("#inline-svg-sprite").length, 1)
  assert.equal(document.getElementById("inline-svg-sprite")?.getAttribute("aria-hidden"), "true")
  assert.doesNotMatch(
    document.getElementById("inline-svg-sprite")?.getAttribute("style") ?? "",
    /display:\s*none/,
  )
})

test("replaceSymbol updates markup in place and removeSymbol drops that id", async () => {
  let { document } = parseHTML("<!doctype html><html><body></body></html>")
  let runtime = await loadRuntime()
  let extracted = symbols()
  let shared = extracted.get("icon-shared")
  assert.ok(shared)

  runtime.ensureSymbols([{ id: "icon-shared", markup: shared }], document)
  let updated = shared.replace("M4 0h1v1z", "M9 9h1v1z")
  runtime.replaceSymbol("icon-shared", updated, document)

  assert.equal(document.querySelectorAll("#icon-shared").length, 1)
  assert.match(document.getElementById("icon-shared")?.outerHTML ?? "", /M9 9h1v1z/)

  runtime.removeSymbol("icon-shared", document)
  assert.equal(document.getElementById("icon-shared"), null)
  assert.equal(runtime.ensureSymbols([], document), undefined)
})

test("ensureSymbols does nothing when there is no document", async () => {
  let runtime = await loadRuntime()
  let extracted = symbols()
  let shared = extracted.get("icon-shared")
  assert.ok(shared)

  assert.doesNotThrow(() => {
    runtime.ensureSymbols([{ id: "icon-shared", markup: shared }])
  })
})

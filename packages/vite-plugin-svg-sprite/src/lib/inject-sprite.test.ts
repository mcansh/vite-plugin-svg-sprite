import assert from "node:assert/strict"
import { test } from "node:test"

import fc from "fast-check"

import {
  injectAfterBody,
  injectInlineSpriteResponse,
  inlineSvgSpriteMiddleware,
  referencedSymbolIds,
} from "./inject-sprite.ts"
import type { InlineSpriteManifest } from "./sprite-html.ts"

const manifest: InlineSpriteManifest = {
  symbols: {
    "icon-sun": '<symbol id="icon-sun"></symbol>',
    "icon-map": '<symbol id="icon-map"></symbol>',
  },
  moduleSymbols: {},
  staticImports: {},
}

function htmlResponse(
  body: string | ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
) {
  return new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", ...headers } })
}

test("referenced ids include href and xlink:href", () => {
  let ids = referencedSymbolIds(
    '<use href="#icon-sun"></use><use xlink:href="#icon-map" /><use href="#icon-sun">',
  )

  assert.deepEqual(ids, ["icon-sun", "icon-map"])
})

test("an html response with no body passes through", async () => {
  let response = new Response(null, { headers: { "Content-Type": "text/html; charset=utf-8" } })
  let next = await injectInlineSpriteResponse(response, manifest)

  assert.equal(next, response)
  assert.equal(response.body, null)
})

test("non-html responses pass through", async () => {
  let response = new Response("plain", { headers: { "Content-Type": "text/plain" } })
  let next = await injectInlineSpriteResponse(response, manifest)

  assert.equal(next, response)
  assert.equal(await next.text(), "plain")
})

test("html that already contains the sprite is not modified", async () => {
  let body = '<body><svg id="inline-svg-sprite"></svg><use href="#icon-sun"></use></body>'
  let response = htmlResponse(body, { "content-length": String(body.length) })
  let next = await injectInlineSpriteResponse(response, manifest)
  let html = await next.text()

  assert.equal(html, body)
  assert.equal([...html.matchAll(/id="inline-svg-sprite"/g)].length, 1)
})

test("a buffered response inserts the matched symbols after the body tag", async () => {
  let body =
    '<html><body class="page"><use href="#icon-sun"></use><use href="#missing"></use></body></html>'

  let response = htmlResponse(body, { "content-length": String(Buffer.byteLength(body)) })
  let next = await injectInlineSpriteResponse(response, manifest)
  let html = await next.text()

  assert.match(html, /<body class="page"><svg id="inline-svg-sprite"/)
  assert.match(html, /<symbol id="icon-sun"/)
  assert.doesNotMatch(html, /icon-map/)
  assert.doesNotMatch(html, /<symbol id="missing"/)
  assert.equal(next.headers.get("Content-Length"), String(Buffer.byteLength(html)))
})

test("a stream flushes the first chunk and injects both symbols before the body close", async () => {
  let encoder = new TextEncoder()
  let released = false

  let stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode('<body><use href="#icon-sun"></use>'))
      await new Promise((resolve) => {
        setTimeout(resolve, 200)
      })
      released = true
      controller.enqueue(encoder.encode('<use href="#icon-map"></use></body>'))
      controller.close()
    },
  })

  let started = Date.now()
  let response = await injectInlineSpriteResponse(htmlResponse(stream), manifest)
  assert.equal(response.headers.get("Content-Length"), null)
  let reader = response.body?.getReader()
  assert.ok(reader)
  let first = await reader.read()
  let elapsed = Date.now() - started
  let text = new TextDecoder().decode(first.value)

  assert.equal(released, false)
  assert.ok(elapsed < 150, `first chunk waited ${elapsed}ms`)
  assert.match(text, /#icon-sun/)
  assert.doesNotMatch(text, /icon-map/)
  assert.doesNotMatch(text, /inline-svg-sprite/)

  let rest = ""

  while (true) {
    let chunk = await reader.read()

    if (chunk.done) break
    rest += new TextDecoder().decode(chunk.value)
  }

  let html = text + rest
  assert.match(
    html,
    /<svg id="inline-svg-sprite"[\s\S]*<symbol id="icon-map"[\s\S]*<symbol id="icon-sun"[\s\S]*<\/svg><\/body>/,
  )
})

test("a use tag and a body close split across chunks still inject one sprite", async () => {
  let encoder = new TextEncoder()
  let parts = ["<body><use hr", 'ef="#icon-sun"></use></bo', "dy></html>"]

  let stream = new ReadableStream({
    start(controller) {
      for (let part of parts) controller.enqueue(encoder.encode(part))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal([...html.matchAll(/<svg id="inline-svg-sprite"/g)].length, 1)
  assert.match(html, /<symbol id="icon-sun"/)
  assert.match(html, /<svg id="inline-svg-sprite"[\s\S]*<\/svg><\/body>/)
})

test("a streamed response that already contains the sprite is left unchanged", async () => {
  let encoder = new TextEncoder()
  let parts = ['<body><svg id="inline-svg-sprite"></svg><use href="#icon-sun"></use>', "</body>"]

  let stream = new ReadableStream({
    start(controller) {
      for (let part of parts) controller.enqueue(encoder.encode(part))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html, parts.join(""))
  assert.equal([...html.matchAll(/id="inline-svg-sprite"/g)].length, 1)
})

test("flush leaves a stream that never closed the body unchanged", async () => {
  let encoder = new TextEncoder()
  let body = "<body><p>hello</p>"

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(body))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html, body)
})

test("a streamed character that grows when lowercased still injects before the body close", async () => {
  let encoder = new TextEncoder()

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encoder.encode('<body><p>İstanbul</p><svg><use href="#icon-sun"></use></svg></body>'),
      )
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html.includes("</body>"), true)
  assert.equal(html.includes('id="inline-svg-sprite"'), true)
  assert.equal(html.indexOf("inline-svg-sprite") < html.indexOf("</body>"), true)
  assert.equal(html.includes("<</svg>"), false)
})

test("a split body close after a growing lowercase character still injects before that close", async () => {
  let encoder = new TextEncoder()

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encoder.encode('<body><p>İstanbul</p><svg><use href="#icon-sun"></use></svg></bo'),
      )
      controller.enqueue(encoder.encode("dy>"))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html.includes("</body>"), true)
  assert.equal(html.indexOf("inline-svg-sprite") < html.indexOf("</body>"), true)
})

test("streamed injection keeps the original document around the body close", async () => {
  await fc.assert(
    fc.asyncProperty(fc.stringMatching(/^[A-Za-zİı]{0,16}$/), async (title) => {
      let html = `<body><p>${title}</p><svg><use href="#icon-sun"></use></svg></body>`
      let encoder = new TextEncoder()

      let stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(html))
          controller.close()
        },
      })

      let out = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()
      let close = html.indexOf("</body>")

      assert.equal(out.startsWith(html.slice(0, close)), true)
      assert.equal(out.endsWith("</body>"), true)
      assert.equal(out.includes('id="inline-svg-sprite"'), true)
    }),
  )
})

test("flush writes a trailing incomplete tag after the stream ends", async () => {
  let encoder = new TextEncoder()

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("<body><p>hello</p><div"))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html, "<body><p>hello</p><div")
})

test("an empty html stream stays empty", async () => {
  let stream = new ReadableStream({
    start(controller) {
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html, "")
})

test("flush keeps a streamed sprite id that arrived without a closing body tag", async () => {
  let encoder = new TextEncoder()
  let body = '<body><svg id="inline-svg-sprite"></svg>'

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(body))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html, body)
})

test("flush writes decoder remainder after a streamed sprite id", async () => {
  let encoder = new TextEncoder()
  let prefix = encoder.encode('<body><svg id="inline-svg-sprite"></svg>')

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.of(...prefix, 0xc3))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.match(html, /id="inline-svg-sprite"/)
  assert.equal(html.startsWith('<body><svg id="inline-svg-sprite"></svg>'), true)
})

test("referenced ids skip use tags without a fragment and keep the first copy", () => {
  let ids = referencedSymbolIds(
    `<use href="#icon-sun"></use><use href="icon-map"></use><use href='#icon-map'></use><use></use>`,
  )

  assert.deepEqual(ids, ["icon-sun", "icon-map"])
})

test("injectAfterBody leaves html alone when the sprite is empty", () => {
  assert.equal(injectAfterBody("<body></body>", ""), "<body></body>")
})

test("injectAfterBody prefixes html that has no body tag", () => {
  assert.equal(injectAfterBody("<p>icon</p>", "<svg></svg>"), "<svg></svg><p>icon</p>")
})

test("a buffered html response with no known symbols is unchanged", async () => {
  let body = '<body><use href="#missing"></use></body>'
  let response = htmlResponse(body, { "content-length": String(Buffer.byteLength(body)) })
  let next = await injectInlineSpriteResponse(response, manifest)

  assert.equal(await next.text(), body)
})

test("a stream with no tags flushes the whole buffer", async () => {
  let encoder = new TextEncoder()

  let stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode("plain html"))
      controller.close()
    },
  })

  let html = await (await injectInlineSpriteResponse(htmlResponse(stream), manifest)).text()

  assert.equal(html, "plain html")
})

test("the middleware injects through the wrapped response", async () => {
  let middleware = inlineSvgSpriteMiddleware((response) =>
    injectInlineSpriteResponse(response, manifest),
  )

  let body = '<body><use xlink:href="#icon-map"></use></body>'

  let response = await middleware({}, async () =>
    htmlResponse(body, { "content-length": String(Buffer.byteLength(body)) }),
  )

  let html = await response.text()

  assert.match(html, /<symbol id="icon-map"/)
  assert.match(html, /<body><svg id="inline-svg-sprite"/)
})

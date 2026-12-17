import assert from "node:assert/strict"
import * as fsp from "node:fs/promises"
import { test } from "node:test"

import { preview } from "vite"

test("the built Worker serves the site and its agent documentation", async (t) => {
  let server = await preview({ preview: { host: "127.0.0.1", port: 0 } })
  t.after(() => server.close())
  let origin = server.resolvedUrls?.local[0]
  assert.ok(origin)

  async function fetchText(path: string, contentType: RegExp) {
    let response = await fetch(new URL(path, origin))
    assert.equal(response.status, 200, path)
    assert.match(response.headers.get("Content-Type") ?? "", contentType, path)

    return response.text()
  }

  let index = await fetchText("/llms.txt", /^text\/plain\b/)
  let full = await fetchText("/llms-full.txt", /^text\/plain\b/)
  assert.match(index, /^# @mcansh\/vite-plugin-inline-svg-sprite\n\n> /)
  assert.match(await fetchText("/styles.css", /^text\/css\b/), /\.layout/)

  for (let [page, markdown, file, heading] of [
    ["/", "/index.md", "../content/integration.md", "Import an SVG. Render a symbol."],
    [
      "/reference",
      "/reference.md",
      "../../packages/vite-plugin-svg-sprite/README.md",
      "@mcansh/vite-plugin-inline-svg-sprite",
    ],
    [
      "/assembler",
      "/assembler.md",
      "../../packages/svg-sprite-assembler/README.md",
      "@mcansh/svg-sprite-assembler",
    ],
  ]) {
    let response: Response = await fetch(new URL(`${page}?utm_source=test`, origin))
    assert.equal(response.status, 200, page)
    assert.match(response.headers.get("Content-Type") ?? "", /^text\/html\b/)
    assert.ok(response.headers.get("Link")?.includes(`<${markdown}>; rel="alternate"`))
    let html = await response.text()
    let canonical: string = new URL(page, process.env.VITE_DOCS_ORIGIN || origin).href
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}"`), page)
    assert.ok(html.includes(`<meta property="og:url" content="${canonical}"`), page)
    let jsonLd = html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)?.[1]
    assert.ok(jsonLd, page)
    let schema = JSON.parse(jsonLd)
    assert.equal(schema["@type"], "WebPage", page)
    assert.equal(schema.url, canonical, page)
    assert.ok(html.includes(`<h1>${heading}</h1>`), page)
    assert.ok(html.includes(`href="${page}" aria-current="page"`), page)
    assert.ok(html.includes(`href="${markdown}"`), page)
    assert.ok(index.includes(`(${markdown.slice(1)})`), markdown)

    let source = await fsp.readFile(new URL(file, import.meta.url), "utf8")
    assert.equal(await fetchText(markdown, /^text\/markdown\b/), source)
    assert.ok(full.includes(source.trimEnd()), markdown)
  }

  let reference = await fetchText("/reference", /^text\/html\b/)
  assert.match(reference, /<h2 id="server-rendering">Server rendering<\/h2>/)
  assert.match(reference, /<details class="mobile-outline"><summary>On this page<\/summary>/)
  assert.match(reference, /href="#server-rendering"/)
  assert.match(reference, /<table\b/)
  assert.match(reference, /<pre\b[^>]*class="[^"]*language-ts/)
  let missing = await fetch(new URL("/missing", origin))
  assert.equal(missing.status, 404)
  let missingHtml = await missing.text()
  assert.match(missingHtml, /href="\/">Back to the docs<\/a>/)
  assert.match(missingHtml, /name="robots" content="noindex, follow"/)
  assert.doesNotMatch(missingHtml, /rel="canonical"/)
})

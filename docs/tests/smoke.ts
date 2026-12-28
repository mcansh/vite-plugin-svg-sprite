import assert from "node:assert/strict"
import * as fsp from "node:fs/promises"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

import { preview } from "vite"

const repoRoot = fileURLToPath(new URL("../..", import.meta.url))

const repoLinkPattern =
  /^https:\/\/github\.com\/mcansh\/vite-plugin-svg-sprite\/(blob|tree)\/dev\/([^#]+?)(?:#(.+))?$/

function headingSlug(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
}

function markdownHeadingSlugs(source: string) {
  let slugs = new Set<string>()
  let inFence = false

  for (let line of source.split(/\r?\n/)) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence
      continue
    }

    if (inFence) continue

    let match = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)

    if (match?.[1]) {
      slugs.add(headingSlug(match[1]))
    }
  }

  return slugs
}

function extractMarkdownLinks(source: string) {
  let links: string[] = []
  let inFence = false

  for (let line of source.split(/\r?\n/)) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence
      continue
    }

    if (inFence) continue

    for (let match of line.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (match[1]) links.push(match[1])
    }
  }

  return links
}

function extractBacktickedNames(text: string) {
  return [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "")
}

function readStringMap(value: unknown, label: string) {
  assert.ok(
    typeof value === "object" && value !== null && !Array.isArray(value),
    `${label} must be an object`,
  )
  let result = new Map<string, string>()

  for (let [key, entry] of Object.entries(value)) {
    assert.equal(typeof entry, "string", `${label}.${key} must be a string`)

    if (typeof entry === "string") result.set(key, entry)
  }

  return result
}

function readManifestSection(
  raw: unknown,
  field: "dependencies" | "engines" | "peerDependencies",
  label: string,
) {
  assert.ok(
    typeof raw === "object" && raw !== null && !Array.isArray(raw),
    `${label} must be an object`,
  )

  if (field === "dependencies" && "dependencies" in raw) {
    return readStringMap(raw.dependencies, `${label}.dependencies`)
  }

  if (field === "engines" && "engines" in raw) {
    return readStringMap(raw.engines, `${label}.engines`)
  }

  if (field === "peerDependencies" && "peerDependencies" in raw) {
    return readStringMap(raw.peerDependencies, `${label}.peerDependencies`)
  }

  assert.fail(`${label} is missing ${field}`)
}

async function assertRepoLink(href: string, sourceLabel: string, baseDir?: string) {
  let repoMatch = href.match(repoLinkPattern)
  let targetPath: string | undefined
  let expectedKind: "blob" | "tree" | undefined
  let anchor: string | undefined

  if (repoMatch) {
    let kind = repoMatch[1]

    if (kind === "blob" || kind === "tree") expectedKind = kind
    targetPath = path.join(repoRoot, repoMatch[2] ?? "")
    anchor = repoMatch[3]
  } else if (baseDir && (href.startsWith("./") || href.startsWith("../"))) {
    let [relativeTarget, hash] = href.split("#")
    targetPath = path.resolve(baseDir, relativeTarget ?? "")
    anchor = hash
  }

  if (!targetPath) return

  let stats = await fsp.stat(targetPath).catch(() => undefined)
  assert.ok(stats, `${sourceLabel} links to missing path ${href}`)

  if (expectedKind === "blob") {
    assert.ok(stats.isFile(), `${sourceLabel} blob link ${href} must point to a file`)
  } else if (expectedKind === "tree") {
    assert.ok(stats.isDirectory(), `${sourceLabel} tree link ${href} must point to a directory`)
  }

  if (anchor && targetPath.endsWith(".md")) {
    let targetSource = await fsp.readFile(targetPath, "utf8")
    let slugs = markdownHeadingSlugs(targetSource)
    assert.ok(
      slugs.has(anchor),
      `${sourceLabel} links to missing heading anchor #${anchor} in ${href}`,
    )
  }
}

test("documentation claims and repository links match the workspace", async () => {
  let pluginPkgRaw: unknown = JSON.parse(
    await fsp.readFile(path.join(repoRoot, "packages/vite-plugin-svg-sprite/package.json"), "utf8"),
  )

  let pluginDeps = readManifestSection(pluginPkgRaw, "dependencies", "plugin package.json")
  let pluginEngines = readManifestSection(pluginPkgRaw, "engines", "plugin package.json")
  let pluginPeers = readManifestSection(pluginPkgRaw, "peerDependencies", "plugin package.json")

  let assemblerPkgRaw: unknown = JSON.parse(
    await fsp.readFile(path.join(repoRoot, "packages/svg-sprite-assembler/package.json"), "utf8"),
  )

  let assemblerEngines = readManifestSection(assemblerPkgRaw, "engines", "assembler package.json")
  let workspaceYaml = await fsp.readFile(path.join(repoRoot, "pnpm-workspace.yaml"), "utf8")

  let docsFiles = [
    "docs/README.md",
    "docs/content/integration.md",
    "packages/vite-plugin-svg-sprite/README.md",
    "packages/svg-sprite-assembler/README.md",
  ]

  let contents = new Map<string, string>()

  for (let relPath of docsFiles) {
    let source = await fsp.readFile(path.join(repoRoot, relPath), "utf8")
    contents.set(relPath, source)

    for (let href of extractMarkdownLinks(source)) {
      await assertRepoLink(href, relPath, path.dirname(path.join(repoRoot, relPath)))
    }
  }

  let pluginReadme = contents.get("packages/vite-plugin-svg-sprite/README.md") ?? ""
  let assemblerReadme = contents.get("packages/svg-sprite-assembler/README.md") ?? ""
  let integrationGuide = contents.get("docs/content/integration.md") ?? ""

  let depsSentence = pluginReadme.match(/Its runtime dependencies are ([^.\n]+)\./)?.[1]
  assert.ok(depsSentence, "plugin README must list runtime dependencies")
  assert.deepEqual(
    extractBacktickedNames(depsSentence).toSorted(),
    [...pluginDeps.keys()].toSorted(),
    "plugin README runtime dependencies must match packages/vite-plugin-svg-sprite/package.json",
  )

  let pluginMinNode = (pluginEngines.get("node") ?? "").replace(/^>=/, "")
  let assemblerMinNode = (assemblerEngines.get("node") ?? "").replace(/^>=/, "")
  let vitePeer = pluginPeers.get("vite")
  assert.ok(pluginMinNode, "plugin engines.node must be defined")
  assert.ok(assemblerMinNode, "assembler engines.node must be defined")
  assert.ok(vitePeer, "plugin peerDependencies.vite must be defined")
  assert.ok(
    pluginReadme.includes(`Node.js ${pluginMinNode}`),
    `plugin README must document Node.js ${pluginMinNode}`,
  )
  assert.ok(
    pluginReadme.includes(`\`${vitePeer}\``),
    `plugin README must document Vite peer range ${vitePeer}`,
  )
  assert.ok(
    assemblerReadme.includes(`Node.js ${assemblerMinNode}`),
    `assembler README must document Node.js ${assemblerMinNode}`,
  )
  assert.ok(
    integrationGuide.includes(`Node.js ${pluginMinNode}`),
    `integration guide must document Node.js ${pluginMinNode}`,
  )

  let catalogBlock = workspaceYaml.match(/^catalog:\n((?:  .*\n)+)/m)?.[1] ?? ""
  let remixVersion = catalogBlock.match(/^\s+"remix":\s+"([^"]+)"/m)?.[1]
  let pitlaneVersion = catalogBlock.match(/^\s+"pitlane":\s+"([^"]+)"/m)?.[1]
  assert.ok(remixVersion, "pnpm-workspace.yaml catalog must pin remix")
  assert.ok(pitlaneVersion, "pnpm-workspace.yaml catalog must pin pitlane")
  assert.ok(
    pluginReadme.includes(`Remix ${remixVersion}`),
    `plugin README must match catalog Remix version ${remixVersion}`,
  )
  assert.ok(
    pluginReadme.includes(`Pitlane \`${pitlaneVersion}\``),
    `plugin README must match catalog Pitlane version ${pitlaneVersion}`,
  )
})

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
  assert.match(index, /^# @mcansh\/vite-plugin-svg-sprite\n\n> /)

  for (let href of extractMarkdownLinks(index)) {
    if (href.startsWith("https://")) {
      await assertRepoLink(href, "/llms.txt")
    } else {
      let response: Response = await fetch(new URL(`/${href.replace(/^\/+/, "")}`, origin))
      assert.equal(response.status, 200, `/llms.txt link ${href}`)
    }
  }

  assert.match(await fetchText("/styles.css", /^text\/css\b/), /\.layout/)

  for (let [page, markdown, file, heading] of [
    ["/", "/index.md", "../content/integration.md", "Import an SVG. Render a symbol."],
    [
      "/reference",
      "/reference.md",
      "../../packages/vite-plugin-svg-sprite/README.md",
      "@mcansh/vite-plugin-svg-sprite",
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

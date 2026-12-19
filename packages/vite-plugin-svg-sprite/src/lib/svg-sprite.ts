import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs"
import * as fsp from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import type { SpriteOptions } from "@mcansh/svg-sprite-assembler"
import { renderSymbolMarkup } from "@mcansh/svg-sprite-assembler"
import { init, parse } from "es-module-lexer"
import type { IndexHtmlTransformContext, Plugin, ResolvedConfig, ViteDevServer } from "vite"
import { normalizePath } from "vite"

import { fileOps } from "./file-ops.ts"
import { injectAfterBody } from "./inject-sprite.ts"
import { runtimeSource } from "./runtime-source.ts"
import { assertIndependentSymbolOptions, resolveSpriteOptions } from "./sprite-config.ts"
import { INLINE_SPRITE_ID, renderInlineSpriteFromManifest } from "./sprite-html.ts"
import type { InlineSpriteManifest } from "./sprite-html.ts"
import { isPlainSvgModule } from "./svg-module.ts"
import { relativePosixPath, symbolDigest } from "./symbol-id.ts"
import { duplicateSymbolWarning, escapeStringContent, fillSymbolId } from "./symbol-pattern.ts"

const PLUGIN_NAME = "@mcansh/vite-plugin-svg-sprite"
const RUNTIME_ID = "virtual:@mcansh/vite-plugin-svg-sprite/runtime"
const SSR_ID = "virtual:@mcansh/vite-plugin-svg-sprite/ssr"
const RESOLVED_RUNTIME = `\0${RUNTIME_ID}`
const RESOLVED_SSR = `\0${SSR_ID}`
const MANIFEST_KEY = "__viteInlineSvgSpriteManifests"
const MANIFEST_TOKEN = "__INLINE_SVG_MANIFEST__"
const HASH_LENGTH = 16

function scriptOpenTags(html: string) {
  let tags: string[] = []
  let index = 0
  let open = /<script/gi

  while (index < html.length) {
    open.lastIndex = index
    let match = open.exec(html)

    if (!match) break

    let start = match.index
    let next = html[start + 7]

    if (next && !/[\s/>]/.test(next)) {
      index = start + 7
      continue
    }

    let cursor = start + 7
    let quote = ""

    while (cursor < html.length) {
      let char = html.charAt(cursor)

      if (quote) {
        if (char === quote) quote = ""
      } else if (char === '"' || char === "'") quote = char
      else if (char === ">") break

      cursor += 1
    }

    tags.push(html.slice(start + 7, cursor))
    index = cursor + 1
  }

  return tags
}

function readAttribute(attrs: string, name: string) {
  let index = 0

  while (index < attrs.length) {
    while (index < attrs.length && /\s/.test(attrs.charAt(index))) index += 1

    let start = index

    while (index < attrs.length && !/[\s=]/.test(attrs.charAt(index))) index += 1

    let attr = attrs.slice(start, index).toLowerCase()

    if (!attr) {
      index += 1
      continue
    }

    while (index < attrs.length && /\s/.test(attrs.charAt(index))) index += 1

    if (attrs[index] !== "=") {
      if (attr === name) return ""
      continue
    }

    index += 1

    while (index < attrs.length && /\s/.test(attrs.charAt(index))) index += 1

    let quote = attrs.charAt(index)
    let value: string

    if (quote === '"' || quote === "'") {
      index += 1
      let end = attrs.indexOf(quote, index)

      value = end === -1 ? attrs.slice(index) : attrs.slice(index, end)
      index = end === -1 ? attrs.length : end + 1
    } else {
      let end = index

      while (end < attrs.length && !/\s/.test(attrs.charAt(end))) end += 1

      value = attrs.slice(index, end)
      index = end
    }

    if (attr === name) return value
  }
}

type SpriteIcon = {
  relativePath: string
  digest: string
  content: string
}

type DevIcon = {
  symbolId: string
  content: string
  relativePath: string
  markup: string
  optionsKey: string | undefined
}

type BuildOutput = {
  replacements: Map<string, string>
  manifest?: InlineSpriteManifest
}

export type InlineSvgSpriteOptions = Partial<{
  symbolId: string
  svgstoreOptions: SpriteOptions
}>

function moduleKey(root: string, id: string) {
  let value = id.startsWith("\0") ? id.slice(1) : id

  if (value.startsWith("virtual:")) return value

  let separator = value.search(/[?#]/)
  let file = separator === -1 ? value : value.slice(0, separator)
  let suffix = separator === -1 ? "" : value.slice(separator)

  return (path.isAbsolute(file) ? relativePosixPath(root, file) : normalizePath(file)) + suffix
}

function idToken(digest: string) {
  return `__INLINE_SVG_ID_${digest}__`
}

function hrefToken(digest: string) {
  return `__INLINE_SVG_HREF_${digest}__`
}

function markupToken(digest: string) {
  return `__INLINE_SVG_MARKUP_${digest}__`
}

function siblingSpecifier(name: string) {
  let source = fileURLToPath(new URL(`./${name}.ts`, import.meta.url))

  if (existsSync(source)) return source

  return fileURLToPath(new URL(`./${name}.js`, import.meta.url))
}

function iconModule(symbolId: string, href: string, markup: string) {
  return [
    `import { ensureSymbols, replaceSymbol } from ${JSON.stringify(RUNTIME_ID)};`,
    `export const symbolId = ${JSON.stringify(symbolId)};`,
    `export default ${JSON.stringify(href)};`,
    `const markup = ${JSON.stringify(markup)};`,
    `if (import.meta.hot) {`,
    `  if (import.meta.hot.data.seen) replaceSymbol(symbolId, markup);`,
    `  import.meta.hot.accept();`,
    `  import.meta.hot.dispose((data) => { data.seen = true });`,
    `}`,
    `ensureSymbols([{ id: symbolId, markup }]);`,
  ].join("\n")
}

function clientSsrModule() {
  return [
    'export function renderInlineSprite() { return ""; }',
    "export function injectInlineSprite(response) { return response; }",
    "export function inlineSvgSpriteMiddleware() {",
    "  return (_context, next) => next();",
    "}",
  ].join("\n")
}

function ssrModule(bakeManifest: boolean, cacheDir: string) {
  let read = bakeManifest
    ? "  let manifest = baked;"
    : [
        "  let manifest = null;",
        "  try {",
        '    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));',
        "  } catch {",
        "    manifest = null;",
        "  }",
      ].join("\n")

  return [
    bakeManifest ? "" : 'import { readFileSync } from "node:fs";',
    `import { renderInlineSpriteFromManifest } from ${JSON.stringify(siblingSpecifier("sprite-html"))};`,
    `import { injectInlineSpriteResponse, inlineSvgSpriteMiddleware as createInlineSvgSpriteMiddleware } from ${JSON.stringify(siblingSpecifier("inject-sprite"))};`,
    bakeManifest ? `const baked = ${MANIFEST_TOKEN};` : "",
    bakeManifest
      ? ""
      : `const manifestPath = ${JSON.stringify(path.join(cacheDir, "inline-svg-sprite-manifest.json"))};`,
    "function currentManifest() {",
    read,
    "  return manifest;",
    "}",
    "export function renderInlineSprite(moduleIds) {",
    "  let manifest = currentManifest();",
    '  if (!manifest) return "";',
    "  return renderInlineSpriteFromManifest(manifest, moduleIds);",
    "}",
    "export function injectInlineSprite(response) {",
    "  return injectInlineSpriteResponse(response, currentManifest());",
    "}",
    "export function inlineSvgSpriteMiddleware() {",
    "  return createInlineSvgSpriteMiddleware(injectInlineSprite);",
    "}",
  ]
    .filter((line) => line.length > 0)
    .join("\n")
}

export function inlineSvgSprite(configOptions?: InlineSvgSpriteOptions): Plugin[] {
  let config: ResolvedConfig

  let options: Required<Pick<InlineSvgSpriteOptions, "symbolId">> & InlineSvgSpriteOptions = {
    symbolId: "icon-[name]-[hash]",
    ...configOptions,
  }

  let svgstoreOptions: SpriteOptions = {
    ...resolveSpriteOptions(options.svgstoreOptions),
    isolateLocalIds: true,
  }

  assertIndependentSymbolOptions(PLUGIN_NAME, svgstoreOptions)

  let devSymbolOwners = new Map<string, string>()
  let devIcons = new Map<string, DevIcon>()
  let devSymbols = new Map<string, DevIcon>()
  let devModuleSymbols = new Map<string, string>()
  let devImports = new Map<string, string[]>()
  let pendingDevReads = new Map<string, { active: number; started: number; published: number }>()
  let devServer: ViteDevServer | undefined
  let builds = new WeakMap<object, BuildOutput>()
  let clientManifest: InlineSpriteManifest | undefined

  function symbolIdFor(file: string, hash: string) {
    return fillSymbolId(options.symbolId, file, hash)
  }

  function installManifestReader() {
    let holder = globalThis as typeof globalThis & {
      [MANIFEST_KEY]?: Map<string, () => InlineSpriteManifest>
    }

    let registries = holder[MANIFEST_KEY] ?? new Map()
    holder[MANIFEST_KEY] = registries
    registries.set(config.root, () => currentDevManifest())
    writeDevManifest()
  }

  function currentDevManifest(): InlineSpriteManifest {
    return {
      symbols: Object.fromEntries(Array.from(devSymbols, ([id, icon]) => [id, icon.markup])),
      moduleSymbols: Object.fromEntries(devModuleSymbols),
      staticImports: Object.fromEntries(devImports),
    }
  }

  function writeDevManifest() {
    let file = path.join(config.cacheDir, "inline-svg-sprite-manifest.json")
    let temp = `${file}.${process.pid}.tmp`

    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(temp, JSON.stringify(currentDevManifest()))
    renameSync(temp, file)
  }

  function publishDevSymbol(id: string, icon: DevIcon | undefined) {
    let previous = devSymbols.get(id)

    if (icon) {
      devSymbols.set(id, icon)

      if (previous && previous.markup !== icon.markup) {
        devServer?.ws.send({
          type: "custom",
          event: "inline-svg-sprite:replace",
          data: { id, markup: icon.markup },
        })
      }
    } else {
      devSymbols.delete(id)
      devServer?.ws.send({ type: "custom", event: "inline-svg-sprite:remove", data: { id } })
    }

    writeDevManifest()
  }

  function dropDevIcon(file: string) {
    let key = normalizePath(path.resolve(file))
    pendingDevReads.delete(key)
    let icon = devIcons.get(key)

    if (!icon) return

    let { relativePath, symbolId } = icon
    devIcons.delete(key)
    devModuleSymbols.delete(relativePath)

    if (devSymbolOwners.get(symbolId) === key) devSymbolOwners.delete(symbolId)

    if (devSymbols.get(symbolId) === icon) {
      let fallback = Array.from(devIcons.values())
        .reverse()
        .find((candidate) => candidate.symbolId === symbolId)

      publishDevSymbol(symbolId, fallback)
    } else {
      writeDevManifest()
    }
  }

  async function readDevIcon(id: string) {
    let file = normalizePath(path.resolve(id))
    let pending = pendingDevReads.get(file) ?? { active: 0, started: 0, published: 0 }
    pendingDevReads.set(file, pending)
    let read = ++pending.started
    pending.active++

    try {
      let content = await fileOps.readFile(file, "utf-8")
      let relativePath = relativePosixPath(config.root, file)
      let previous = devIcons.get(file)

      let symbolId =
        previous?.symbolId ?? symbolIdFor(file, symbolDigest(relativePath).slice(0, HASH_LENGTH))

      let { symbolAttrs, cleanDefs, cleanSymbols, copyAttrs, renameDefs, isolateLocalIds } =
        svgstoreOptions

      let optionsKey =
        typeof symbolAttrs === "object"
          ? undefined
          : JSON.stringify([cleanDefs, cleanSymbols, copyAttrs, renameDefs, isolateLocalIds])

      let icon =
        previous &&
        optionsKey !== undefined &&
        previous.optionsKey === optionsKey &&
        previous.content === content
          ? previous
          : {
              symbolId,
              content,
              relativePath,
              optionsKey,
              markup: renderSymbolMarkup(symbolId, content, svgstoreOptions),
            }

      if (pendingDevReads.get(file) === pending && read > pending.published) {
        pending.published = read
        devIcons.delete(file)
        devIcons.set(file, icon)
        devModuleSymbols.set(relativePath, symbolId)
        publishDevSymbol(symbolId, icon)
      }

      return devSymbols.get(symbolId) ?? icon
    } finally {
      pending.active--

      if (pending.active === 0 && pendingDevReads.get(file) === pending)
        pendingDevReads.delete(file)
    }
  }

  async function rememberStaticImports(
    resolve: (
      specifier: string,
      importer: string,
    ) => Promise<{ id: string; external?: boolean | "absolute" } | null | undefined>,
    code: string,
    id: string,
  ) {
    await init
    let key = moduleKey(config.root, id)
    let specifiers: string[] = []

    try {
      let [imports] = parse(code)

      for (let item of imports) {
        if (!item.n || item.d > -1) continue
        specifiers.push(item.n)
      }
    } catch {
      devImports.set(key, [])
      writeDevManifest()

      return
    }

    let resolvedKeys: string[] = []

    for (let specifier of specifiers) {
      let resolved = await resolve(specifier, id)

      if (!resolved || resolved.external === true) continue
      resolvedKeys.push(moduleKey(config.root, resolved.id))
    }

    devImports.set(key, resolvedKeys)
    writeDevManifest()
  }

  function readDevManifest() {
    let holder = globalThis as typeof globalThis & {
      [MANIFEST_KEY]?: Map<string, () => InlineSpriteManifest>
    }

    let live = holder[MANIFEST_KEY]?.get(config.root)

    return typeof live === "function" ? live() : null
  }

  function scriptSources(html: string) {
    let sources: string[] = []

    for (let attrs of scriptOpenTags(html)) {
      let type = readAttribute(attrs, "type")

      if (type?.toLowerCase() !== "module") continue

      let src = readAttribute(attrs, "src")

      if (!src || /^(?:[a-z]+:)?\/\//i.test(src)) continue
      src = withoutBase(src.replaceAll("&amp;", "&"))
      sources.push(src.startsWith("/") ? src : `/${src.replace(/^\.\//, "")}`)
    }

    return sources
  }

  function withoutBase(src: string) {
    let base = config.base === "./" ? "/" : config.base

    if (base === "/" || !src.startsWith(base)) return src

    let rest = src.slice(base.length)

    return rest.startsWith("/") ? rest : `/${rest}`
  }

  async function spriteForDevIndex(server: ViteDevServer, html: string) {
    let pending = scriptSources(html)
    let seen = new Set<string>()
    let keys: string[] = []

    while (pending.length > 0) {
      let url = pending.pop()

      if (!url || seen.has(url)) continue
      seen.add(url)

      try {
        await server.transformRequest(url)
      } catch {
        continue
      }

      let mod = await server.moduleGraph.getModuleByUrl(url)

      if (!mod?.id) continue

      let key = moduleKey(config.root, mod.id)
      keys.push(key)
      let staticKeys = new Set(readDevManifest()?.staticImports[key] ?? [])

      for (let child of mod.importedModules) {
        if (!child.url || !child.id) continue

        if (!staticKeys.has(moduleKey(config.root, child.id))) continue
        pending.push(child.url)
      }
    }

    let manifest = readDevManifest()

    if (!manifest) return ""

    return renderInlineSpriteFromManifest(manifest, keys)
  }

  function spriteForBuiltIndex(bundle: IndexHtmlTransformContext["bundle"], html: string) {
    let manifest = clientManifest

    if (!manifest || !bundle) return ""

    let keys: string[] = []

    for (let src of scriptSources(html)) {
      let fileName = src.replace(/^\//, "").split(/[?#]/, 1)[0] ?? src
      let output = bundle[fileName]

      if (!output) {
        for (let candidate of Object.values(bundle)) {
          if (candidate.fileName === fileName) output = candidate
        }
      }

      if (!output || output.type !== "chunk" || !output.facadeModuleId) continue
      keys.push(moduleKey(config.root, output.facadeModuleId))
    }

    return renderInlineSpriteFromManifest(manifest, keys)
  }

  return [
    {
      name: PLUGIN_NAME,
      sharedDuringBuild: true,

      resolveId(id) {
        let bare = id.split("?", 1)[0]?.replace(/^\//, "")

        if (bare === RUNTIME_ID) return RESOLVED_RUNTIME

        if (bare === SSR_ID) return RESOLVED_SSR
      },

      load(id) {
        if (id === RESOLVED_RUNTIME) return runtimeSource

        if (id !== RESOLVED_SSR) return

        if (this.environment.config.consumer !== "server") return clientSsrModule()

        return ssrModule(config.command === "build", config.cacheDir)
      },

      configResolved(resolved) {
        config = resolved

        if (config.command !== "build") installManifestReader()
      },

      configureServer(server) {
        devServer = server
        installManifestReader()
        let watchCwd = server.config.server.watch?.cwd ?? process.cwd()

        server.watcher.on("unlink", (file) => {
          dropDevIcon(normalizePath(path.resolve(watchCwd, file)))
        })
      },

      async hotUpdate({ file }) {
        if (!isPlainSvgModule(file)) return

        let exists = await fsp
          .stat(file)
          .then((stat) => stat.isFile())
          .catch(() => false)

        if (!exists) {
          dropDevIcon(file)

          return []
        }
      },

      async transform(code, id) {
        if (!isPlainSvgModule(id)) return

        if (config.command === "build") {
          let content = await fileOps.readFile(id, "utf-8")
          let relativePath = relativePosixPath(config.root, id)
          let digest = symbolDigest(relativePath)
          let icon: SpriteIcon = { relativePath, digest, content }

          return {
            code: iconModule(idToken(digest), hrefToken(digest), markupToken(digest)),
            map: { mappings: "" },
            meta: { [PLUGIN_NAME]: icon },
          }
        }

        let { symbolId, markup } = await readDevIcon(id)
        let owner = devSymbolOwners.get(symbolId)

        if (owner === undefined) devSymbolOwners.set(symbolId, id)
        else if (owner !== id) this.warn(duplicateSymbolWarning(PLUGIN_NAME, symbolId, id, owner))

        return {
          code: iconModule(symbolId, `#${symbolId}`, markup),
          map: { mappings: "" },
        }
      },
      async renderStart(output) {
        if (config.command !== "build") return

        let collected: SpriteIcon[] = []

        for (let moduleId of this.getModuleIds()) {
          if (!isPlainSvgModule(moduleId)) continue
          let icon: SpriteIcon | undefined = this.getModuleInfo(moduleId)?.meta[PLUGIN_NAME]

          if (icon) collected.push(icon)
        }

        let entries = new Map<string, string>()
        let moduleSymbols = new Map<string, string>()
        let owners = new Map<string, string>()

        for (let icon of collected) {
          let symbolId = symbolIdFor(icon.relativePath, icon.digest.slice(0, HASH_LENGTH))
          let owner = owners.get(symbolId)

          if (owner !== undefined && owner !== icon.relativePath) {
            this.warn(
              duplicateSymbolWarning(
                PLUGIN_NAME,
                symbolId,
                path.resolve(config.root, icon.relativePath),
                path.resolve(config.root, owner),
              ),
            )
          }

          owners.set(symbolId, icon.relativePath)
          entries.set(symbolId, icon.content)
          moduleSymbols.set(icon.relativePath, symbolId)
        }

        let markupById = new Map<string, string>()

        for (let [id, content] of entries) {
          markupById.set(id, renderSymbolMarkup(id, content, svgstoreOptions))
        }

        let replacements = new Map<string, string>()

        for (let icon of collected) {
          let symbolId = moduleSymbols.get(icon.relativePath)

          if (!symbolId) continue
          replacements.set(idToken(icon.digest), symbolId)
          replacements.set(hrefToken(icon.digest), `#${symbolId}`)
          replacements.set(markupToken(icon.digest), markupById.get(symbolId) ?? "")
        }

        let staticImports = new Map<string, string[]>()

        for (let moduleId of this.getModuleIds()) {
          let info = this.getModuleInfo(moduleId)

          if (!info || info.code === null) continue
          let key = moduleKey(config.root, moduleId)

          let imports = info.importedIds
            .filter((imported) => {
              let importedInfo = this.getModuleInfo(imported)

              return importedInfo != null && importedInfo.code !== null
            })
            .map((imported) => moduleKey(config.root, imported))

          staticImports.set(key, imports)
        }

        let manifest: InlineSpriteManifest = {
          symbols: Object.fromEntries(markupById),
          moduleSymbols: Object.fromEntries(moduleSymbols),
          staticImports: Object.fromEntries(staticImports),
        }

        if (this.environment.config.consumer !== "server") clientManifest = manifest

        builds.set(output, {
          replacements,
          manifest: this.environment.config.consumer === "server" ? manifest : undefined,
        })
      },

      transformIndexHtml: {
        order: "post",
        async handler(html, ctx) {
          if (html.includes(`id="${INLINE_SPRITE_ID}"`)) return

          let sprite = ctx.server
            ? await spriteForDevIndex(ctx.server, html)
            : spriteForBuiltIndex(ctx.bundle, html)

          if (!sprite) return

          return injectAfterBody(html, sprite)
        },
      },

      renderChunk(code, _chunk, output) {
        let state = builds.get(output)

        if (!state) return

        let next = code

        for (let [token, value] of state.replacements) {
          if (!next.includes(token)) continue
          let escaped = escapeStringContent(value)
          next = next.replaceAll(token, () => escaped)
        }

        if (state.manifest && next.includes(MANIFEST_TOKEN)) {
          let manifest = `JSON.parse(${JSON.stringify(JSON.stringify(state.manifest))})`
          next = next.replaceAll(MANIFEST_TOKEN, () => manifest)
        }

        if (next !== code) return { code: next, map: null }
      },
    },
    {
      name: `${PLUGIN_NAME}:dev-imports`,
      apply: "serve",
      enforce: "post",
      async transform(code, id) {
        if (isPlainSvgModule(id)) return
        await rememberStaticImports(
          (specifier, importer) => this.resolve(specifier, importer),
          code,
          id,
        )
      },
    },
  ]
}

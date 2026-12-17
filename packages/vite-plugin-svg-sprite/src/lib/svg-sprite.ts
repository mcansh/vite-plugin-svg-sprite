import { existsSync } from "node:fs"
import * as fsp from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import type { SpriteOptions } from "@mcansh/svg-sprite-assembler"
import { renderSprite, SpriteRenderCache } from "@mcansh/svg-sprite-assembler"
import { init, parse } from "es-module-lexer"
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite"
import { normalizePath } from "vite"

import { DEFAULT_COPY_ATTRS } from "./default-copy-attrs.ts"
import { fileOps } from "./file-ops.ts"
import { runtimeSource } from "./runtime-source.ts"
import { extractSymbols } from "./sprite-html.ts"
import type { InlineSpriteManifest } from "./sprite-html.ts"
import { relativePosixPath, symbolDigest } from "./symbol-id.ts"

const svgFile = /\.svg(?:$|\?)/
const PLUGIN_NAME = "@mcansh/vite-plugin-inline-svg-sprite"
const RUNTIME_ID = "virtual:@mcansh/vite-plugin-inline-svg-sprite/runtime"
const SSR_ID = "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr"
const RESOLVED_RUNTIME = `\0${RUNTIME_ID}`
const RESOLVED_SSR = `\0${SSR_ID}`
const MANIFEST_KEY = "__viteInlineSvgSpriteManifests"
const MANIFEST_TOKEN = "__INLINE_SVG_MANIFEST__"
const HASH_LENGTH = 16

type EnvironmentName = "client" | "ssr"

type SpriteIcon = {
  relativePath: string
  digest: string
  content: string
}

type DevIcon = {
  symbolId: string
  content: string
  relativePath: string
}

type BuildOutput = {
  replacements: Map<string, string>
  manifest: InlineSpriteManifest
}

export type InlineSvgSpriteOptions = Partial<{
  symbolId: string
  svgstoreOptions: SpriteOptions
}>

function escapeStringContent(value: string) {
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(
      /['`\u007f-\uffff]|\$(?=\{)/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    )
}

function cleanModuleId(id: string) {
  let value = id.startsWith("\0") ? id.slice(1) : id
  let end = value.length
  let query = value.indexOf("?")
  let hash = value.indexOf("#")

  if (query !== -1) end = Math.min(end, query)

  if (hash !== -1) end = Math.min(end, hash)

  return value.slice(0, end)
}

function isSvgModule(id: string) {
  return svgFile.test(cleanModuleId(id))
}

function moduleKey(root: string, id: string) {
  let clean = cleanModuleId(id)

  if (clean.startsWith("virtual:")) return clean

  if (path.isAbsolute(clean)) return relativePosixPath(root, clean)

  return clean.replaceAll("\\", "/")
}

function environmentName(
  environment: { config?: { consumer?: string } } | undefined,
): EnvironmentName {
  return environment?.config?.consumer === "server" ? "ssr" : "client"
}

function duplicateSymbolWarning(symbolId: string, id: string, owner: string) {
  return `[${PLUGIN_NAME}] duplicate symbol id "${symbolId}" for ${id} and ${owner}`
}

function sameSources(left: Map<string, string>, right: Map<string, string>) {
  if (left.size !== right.size) return false

  for (let [id, content] of left) {
    if (right.get(id) !== content) return false
  }

  return true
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

function spriteHtmlSpecifier() {
  let source = fileURLToPath(new URL("./sprite-html.ts", import.meta.url))

  if (existsSync(source)) return source

  return fileURLToPath(new URL("./sprite-html.js", import.meta.url))
}

function iconModule(symbolId: string, href: string, markup: string) {
  return [
    `import { ensureSymbols, replaceSymbol } from ${JSON.stringify(RUNTIME_ID)};`,
    `export const symbolId = ${JSON.stringify(symbolId)};`,
    `export const href = ${JSON.stringify(href)};`,
    `const markup = ${JSON.stringify(markup)};`,
    `if (import.meta.hot) {`,
    `  if (import.meta.hot.data.seen) replaceSymbol(symbolId, markup);`,
    `  else ensureSymbols([{ id: symbolId, markup }]);`,
    `  import.meta.hot.accept();`,
    `  import.meta.hot.dispose((data) => { data.seen = true });`,
    `} else {`,
    `  ensureSymbols([{ id: symbolId, markup }]);`,
    `}`,
  ].join("\n")
}

function ssrModule(root: string, bakeManifest: boolean) {
  let read = bakeManifest
    ? "  let manifest = baked;"
    : [
        `  let registries = globalThis[${JSON.stringify(MANIFEST_KEY)}];`,
        "  let live = registries && registries.get(spriteRoot);",
        '  let manifest = typeof live === "function" ? live(Boolean(import.meta.env.SSR)) : null;',
      ].join("\n")

  return [
    `import { renderInlineSpriteFromManifest } from ${JSON.stringify(spriteHtmlSpecifier())};`,
    bakeManifest ? `const baked = ${MANIFEST_TOKEN};` : "",
    `const spriteRoot = ${JSON.stringify(root)};`,
    "export function renderInlineSprite(moduleIds) {",
    read,
    '  if (!manifest) return "";',
    "  return renderInlineSpriteFromManifest(manifest, moduleIds);",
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
    copyAttrs: DEFAULT_COPY_ATTRS,
    ...options.svgstoreOptions,
    isolateLocalIds: true,
  }

  let devSymbolOwners = new Map<string, string>()
  let devIdsByPath = new Map<string, string>()
  let devIcons = new Map<string, DevIcon>()
  let devModuleSymbols = new Map<string, string>()

  let devImports = new Map<EnvironmentName, Map<string, string[]>>([
    ["client", new Map()],
    ["ssr", new Map()],
  ])

  let pendingDevReads = new Map<string, { active: number; started: number; published: number }>()
  let devRenderCache = new SpriteRenderCache()
  let devSymbols: Map<string, string> | undefined
  let devSymbolEntries = new Map<string, string>()
  let devOptionsKey: string | undefined
  let devSpriteDirty = true
  let devMarkupReady = false
  let previousMarkup = new Map<string, string>()
  let devServer: ViteDevServer | undefined
  let builds = new WeakMap<object, BuildOutput>()

  function symbolIdFor(file: string, hash: string) {
    let replaced = new Set<string>()

    return options.symbolId.replace(/\[(?:name|hash)\]/g, (token) => {
      if (replaced.has(token)) return token
      replaced.add(token)

      return token === "[name]" ? path.basename(file, ".svg") : hash
    })
  }

  function installManifestReader() {
    let holder = globalThis as typeof globalThis & {
      [MANIFEST_KEY]?: Map<string, (ssr: boolean) => InlineSpriteManifest>
    }

    let registries = holder[MANIFEST_KEY] ?? new Map()
    holder[MANIFEST_KEY] = registries
    registries.set(config.root, (ssr: boolean) => devManifest(ssr))
  }

  function devManifest(ssr: boolean): InlineSpriteManifest {
    let symbols = Object.fromEntries(getDevSymbols())
    let imports = devImports.get(ssr ? "ssr" : "client") ?? new Map<string, string[]>()

    return {
      symbols,
      moduleSymbols: Object.fromEntries(devModuleSymbols),
      staticImports: Object.fromEntries(imports),
    }
  }

  function publishMarkup(next: Map<string, string>) {
    if (devMarkupReady && devServer) {
      for (let [id, markup] of next) {
        if (previousMarkup.has(id) && previousMarkup.get(id) !== markup) {
          devServer.ws.send({
            type: "custom",
            event: "inline-svg-sprite:replace",
            data: { id, markup },
          })
        }
      }

      for (let id of previousMarkup.keys()) {
        if (!next.has(id)) {
          devServer.ws.send({ type: "custom", event: "inline-svg-sprite:remove", data: { id } })
        }
      }
    }

    previousMarkup = new Map(next)
    devMarkupReady = true
  }

  function getDevSymbols() {
    if (devSymbols && !devSpriteDirty) return devSymbols

    let entries = new Map<string, string>()

    for (let icon of devIcons.values()) entries.set(icon.symbolId, icon.content)

    let { svgAttrs, symbolAttrs, cleanDefs, cleanSymbols, copyAttrs, renameDefs, isolateLocalIds } =
      svgstoreOptions

    let optionsKey =
      svgAttrs || symbolAttrs
        ? undefined
        : JSON.stringify([cleanDefs, cleanSymbols, copyAttrs, renameDefs, isolateLocalIds])

    let unchanged =
      devSymbols &&
      optionsKey !== undefined &&
      devOptionsKey === optionsKey &&
      sameSources(devSymbolEntries, entries)

    if (!unchanged) {
      let body = entries.size === 0 ? "" : renderSprite(entries, svgstoreOptions, devRenderCache)
      devSymbols = extractSymbols(body)
      devSymbolEntries = entries
      devOptionsKey = optionsKey
      publishMarkup(devSymbols)
    }

    devSpriteDirty = false

    return devSymbols ?? new Map()
  }

  function dropDevIcon(file: string) {
    let key = normalizePath(path.resolve(file))
    pendingDevReads.delete(key)
    let icon = devIcons.get(key)

    if (!icon) return
    devIcons.delete(key)

    for (let [moduleId, symbolId] of devModuleSymbols) {
      if (symbolId === icon.symbolId) devModuleSymbols.delete(moduleId)
    }

    devSpriteDirty = true
    getDevSymbols()
  }

  async function readDevIcon(id: string) {
    let file = normalizePath(path.resolve(cleanModuleId(id)))
    let pending = pendingDevReads.get(file) ?? { active: 0, started: 0, published: 0 }
    pendingDevReads.set(file, pending)
    let read = ++pending.started
    pending.active++

    try {
      let content = await fileOps.readFile(file, "utf-8")
      let relativePath = relativePosixPath(config.root, cleanModuleId(id))
      let symbolId = devIdsByPath.get(relativePath)

      if (symbolId === undefined) {
        symbolId = symbolIdFor(cleanModuleId(id), symbolDigest(relativePath).slice(0, HASH_LENGTH))
        devIdsByPath.set(relativePath, symbolId)
      }

      if (pendingDevReads.get(file) === pending && read > pending.published) {
        pending.published = read
        devIcons.delete(file)
        devIcons.set(file, { symbolId, content, relativePath })
        devSpriteDirty = true
      }

      return symbolId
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
    environment: EnvironmentName,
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
      devImports.get(environment)?.set(key, [])

      return
    }

    let resolvedKeys: string[] = []

    for (let specifier of specifiers) {
      let resolved = await resolve(specifier, id)

      if (!resolved || resolved.external === true) continue
      resolvedKeys.push(moduleKey(config.root, resolved.id))
    }

    devImports.get(environment)?.set(key, resolvedKeys)
  }

  return [
    {
      name: PLUGIN_NAME,
      sharedDuringBuild: true,

      resolveId(id) {
        if (id === RUNTIME_ID) return RESOLVED_RUNTIME

        if (id === SSR_ID) return RESOLVED_SSR
      },

      load(id) {
        if (id === RESOLVED_RUNTIME) return runtimeSource

        if (id === RESOLVED_SSR) return ssrModule(config.root, config.command === "build")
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
        if (!isSvgModule(file)) return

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
        if (!isSvgModule(id)) {
          if (config.command !== "build") {
            await rememberStaticImports(
              (specifier, importer) => this.resolve(specifier, importer),
              environmentName(this.environment),
              code,
              id,
            )
          }

          return
        }

        let kind = environmentName(this.environment)
        devImports
          .get(kind)
          ?.set(moduleKey(config.root, id), [moduleKey(config.root, RESOLVED_RUNTIME)])

        if (config.command === "build") {
          let content = await fileOps.readFile(cleanModuleId(id), "utf-8")
          let relativePath = relativePosixPath(config.root, cleanModuleId(id))
          let digest = symbolDigest(relativePath)
          let icon: SpriteIcon = { relativePath, digest, content }

          return {
            code: iconModule(idToken(digest), hrefToken(digest), markupToken(digest)),
            map: { mappings: "" },
            meta: { [PLUGIN_NAME]: icon },
          }
        }

        let symbolId = await readDevIcon(id)
        let fileId = cleanModuleId(id)
        let owner = devSymbolOwners.get(symbolId)

        if (owner === undefined) devSymbolOwners.set(symbolId, fileId)
        else if (owner !== fileId) this.warn(duplicateSymbolWarning(symbolId, fileId, owner))

        devModuleSymbols.set(moduleKey(config.root, id), symbolId)
        let markup = getDevSymbols().get(symbolId) ?? ""

        return {
          code: iconModule(symbolId, `#${symbolId}`, markup),
          map: { mappings: "" },
        }
      },

      async renderStart(output) {
        if (config.command !== "build") return

        let collected: SpriteIcon[] = []

        for (let moduleId of this.getModuleIds()) {
          if (!isSvgModule(moduleId)) continue
          let icon: SpriteIcon | undefined = this.getModuleInfo(moduleId)?.meta[PLUGIN_NAME]

          if (icon) collected.push(icon)
        }

        let entries = new Map<string, string>()
        let moduleSymbols: Record<string, string> = {}
        let owners = new Map<string, string>()

        for (let icon of collected) {
          let symbolId = symbolIdFor(icon.relativePath, icon.digest.slice(0, HASH_LENGTH))
          let owner = owners.get(symbolId)

          if (owner !== undefined && owner !== icon.relativePath) {
            this.warn(
              duplicateSymbolWarning(
                symbolId,
                path.resolve(config.root, icon.relativePath),
                path.resolve(config.root, owner),
              ),
            )
          }

          owners.set(symbolId, icon.relativePath)
          entries.set(symbolId, icon.content)
          moduleSymbols[icon.relativePath] = symbolId
        }

        let rendered = entries.size === 0 ? "" : renderSprite(entries, svgstoreOptions)
        let markupById = extractSymbols(rendered)
        let symbols: Record<string, string> = {}
        let replacements = new Map<string, string>()

        for (let [symbolId, markup] of markupById) symbols[symbolId] = markup

        for (let icon of collected) {
          let symbolId = moduleSymbols[icon.relativePath]

          if (!symbolId) continue
          replacements.set(idToken(icon.digest), symbolId)
          replacements.set(hrefToken(icon.digest), `#${symbolId}`)
          replacements.set(markupToken(icon.digest), markupById.get(symbolId) ?? "")
        }

        let staticImports: Record<string, string[]> = {}

        for (let moduleId of this.getModuleIds()) {
          let info = this.getModuleInfo(moduleId)

          if (!info || info.code === null) continue
          let key = moduleKey(config.root, moduleId)
          staticImports[key] = info.importedIds
            .filter((imported) => {
              let importedInfo = this.getModuleInfo(imported)

              return importedInfo != null && importedInfo.code !== null
            })
            .map((imported) => moduleKey(config.root, imported))
        }

        builds.set(output, {
          replacements,
          manifest: { symbols, moduleSymbols, staticImports },
        })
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

        if (next.includes(MANIFEST_TOKEN)) {
          let manifest = JSON.stringify(state.manifest)
          next = next.replaceAll(MANIFEST_TOKEN, () => manifest)
        }

        if (next !== code) return { code: next, map: null }
      },
    },
  ]
}

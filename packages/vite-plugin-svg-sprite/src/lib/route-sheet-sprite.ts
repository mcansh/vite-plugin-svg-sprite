import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import * as fsp from "node:fs/promises"
import path from "node:path"

import type { SpriteOptions } from "@mcansh/svg-sprite-assembler"
import { renderSprite, SpriteRenderCache } from "@mcansh/svg-sprite-assembler"
import { init, parse } from "es-module-lexer"
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite"
import { normalizePath } from "vite"

import { fileOps } from "./file-ops.ts"
import type { RouteSheetManifest } from "./route-sheet-manifest.ts"
import { sheetsFromGraph } from "./route-sheet-manifest.ts"
import { resolveSpriteOptions } from "./sprite-config.ts"
import { isPlainSvgModule } from "./svg-module.ts"
import { relativePosixPath, symbolDigest } from "./symbol-id.ts"
import { duplicateSymbolWarning, escapeStringContent, fillSymbolId } from "./symbol-pattern.ts"

const PLUGIN_NAME = "@mcansh/vite-plugin-route-sheet"
const ROUTE_SHEET_ID = "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet"
const RESOLVED_ROUTE_SHEET = `\0${ROUTE_SHEET_ID}`
const ROUTE_SHEET_MANIFEST_ID = "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet-manifest"
const RESOLVED_ROUTE_SHEET_MANIFEST = `\0${ROUTE_SHEET_MANIFEST_ID}`
const ICON_PREFIX = "\0virtual:@mcansh/vite-plugin-svg-sprite/route-icon/"
const iconQueries = new Map<string, IconQuery>()
const MANIFEST_KEY = "__viteRouteSheetManifests"
const BROWSER_MANIFEST_KEY = "__viteRouteSheetBrowserManifest"
const MANIFEST_TOKEN = "__ROUTE_SHEET_MANIFEST__"
const DYNAMIC_PREFIX = "\0route-sheet-dynamic:"
const HASH_LENGTH = 16
const spritesByRoot = new Map<string, Map<string, string>>()

const scriptImporter = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|mdx?)$/

type SpriteIcon = {
  relativePath: string
  digest: string
  content: string
}

type IconQuery = {
  scope: string
  icon: string
  file: string
}

type DevIcon = {
  symbolId: string
  content: string
  relativePath: string
}

type BuildOutput = {
  urlTokens: Map<string, string>
  idTokens: Map<string, string>
  fileNames: string[]
  manifest: RouteSheetManifest
  relative: boolean
}

export type RouteSheetSpriteOptions = Partial<{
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

function iconVirtualId(query: IconQuery) {
  let key = scopeHash(JSON.stringify([query.scope, query.icon, query.file]))

  iconQueries.set(key, query)

  return ICON_PREFIX + key
}

function parseIconId(id: string) {
  if (!id.startsWith(ICON_PREFIX)) return

  return iconQueries.get(id.slice(ICON_PREFIX.length))
}

function stripQuery(value: string) {
  let end = value.search(/[?#]/)

  return end === -1 ? value : value.slice(0, end)
}

function canWrap(importer: string | undefined): importer is string {
  if (!importer || importer.startsWith("\0")) return false

  return scriptImporter.test(stripQuery(importer))
}

function svgImportPath(id: string) {
  let file = stripQuery(id)

  if (!file.endsWith(".svg") || id.includes("#")) return

  let query = id.includes("?") ? id.slice(id.indexOf("?") + 1) : ""
  let params = new URLSearchParams(query)

  if (params.has("raw") || params.has("url") || params.has("inline")) return

  return file
}

function scopeHash(scope: string) {
  return createHash("sha256").update(scope).digest("hex")
}

function dynamicScope(moduleId: string) {
  return `${DYNAMIC_PREFIX}${moduleId}`
}

function urlToken(scope: string) {
  return `__RS_URL_${scopeHash(scope)}__`
}

function idToken(digest: string) {
  return `__RS_ID_${digest}__`
}

function publicUrl(base: string, fileName: string) {
  let normalized = base === "./" ? "/" : base

  return `${normalized}${fileName.replace(/^\//, "")}`
}

function siblingSpecifier(name: string) {
  let current = import.meta.filename

  return path.join(path.dirname(current), `${name}${path.extname(current)}`)
}

function isWorkerRequest(id: string) {
  let query = id.includes("?") ? id.slice(id.indexOf("?") + 1) : ""

  return /(?:^|&)(?:worker|worker_file|sharedworker|sharedworker_file)(?:&|=|$)/.test(query)
}

function browserManifestPublish(base: string) {
  let manifestUrl = publicUrl(base, `@id/__x00__${ROUTE_SHEET_MANIFEST_ID}`)

  return [
    `await import(/* @vite-ignore */ ${JSON.stringify(`${manifestUrl}?t=`)} + Date.now()).then((loaded) => {`,
    `  globalThis[${JSON.stringify(BROWSER_MANIFEST_KEY)}] = loaded.routeSheetManifest;`,
    `});`,
  ].join("\n")
}

function routeSheetModule(
  root: string,
  bake: boolean,
  manifest?: RouteSheetManifest,
  relative = false,
  live = false,
) {
  if (live) {
    return [
      `import { routeSpriteUrlForManifest } from ${JSON.stringify(siblingSpecifier("route-sheet-manifest"))};`,
      `import { routeSheetManifest } from ${JSON.stringify(ROUTE_SHEET_MANIFEST_ID)};`,
      "export function routeSpriteUrl(moduleIds) {",
      `  let manifest = globalThis[${JSON.stringify(BROWSER_MANIFEST_KEY)}] ?? routeSheetManifest;`,
      "  return routeSpriteUrlForManifest(manifest, moduleIds || []);",
      "}",
    ].join("\n")
  }

  let read = bake
    ? "  return baked;"
    : [
        `  let registries = globalThis[${JSON.stringify(MANIFEST_KEY)}];`,
        "  let live = registries && registries.get(spriteRoot);",
        '  return typeof live === "function" ? live() : { moduleUrls: {} };',
      ].join("\n")

  let baked = "const baked = null;"

  if (bake && manifest) baked = `const baked = ${JSON.stringify(manifest)};`
  else if (bake) baked = `const baked = ${MANIFEST_TOKEN};`

  let resolved = relative
    ? '  let url = routeSpriteUrlForManifest(currentManifest(), moduleIds || []);\n  return url ? new URL(url, import.meta.url).href : "";'
    : "  return routeSpriteUrlForManifest(currentManifest(), moduleIds || []);"

  return [
    `import { routeSpriteUrlForManifest } from ${JSON.stringify(siblingSpecifier("route-sheet-manifest"))};`,
    baked,
    `const spriteRoot = ${JSON.stringify(root)};`,
    "function currentManifest() {",
    read,
    "}",
    "export function routeSpriteUrl(moduleIds) {",
    resolved,
    "}",
  ].join("\n")
}

function iconModule(file: string, href: string, accept: boolean) {
  return [
    `import { symbolId } from ${JSON.stringify(file)};`,
    `export { symbolId };`,
    `export default ${href};`,
    accept ? "if (import.meta.hot) import.meta.hot.accept();" : "",
  ]
    .filter((line) => line.length > 0)
    .join("\n")
}

function publishSprites(root: string, outDir: string, sprites?: ReadonlyMap<string, string>) {
  let bin = sprites ?? spritesByRoot.get(root)

  if (!bin) return

  let dest = path.isAbsolute(outDir) ? outDir : path.resolve(root, outDir)

  for (let [fileName, source] of bin) {
    let file = path.join(dest, fileName)

    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, source)
  }
}

function recordPath(cacheDir: string, name: string) {
  return path.join(cacheDir, PLUGIN_NAME, name)
}

function readRecord(file: string) {
  let parsed: unknown

  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return
  }

  if (!parsed || typeof parsed !== "object") return

  return parsed
}

function clientOutDirFromRecord(root: string, cacheDir: string) {
  let record = readRecord(recordPath(cacheDir, "route-sheet-client.json"))

  if (!record) return

  let outDir = "outDir" in record ? record.outDir : undefined
  let recordedRoot = "root" in record ? record.root : undefined

  if (recordedRoot !== root || typeof outDir !== "string" || outDir.length === 0) return

  return outDir
}

function spritesFromRecord(root: string, cacheDir: string) {
  let record = readRecord(recordPath(cacheDir, "route-sheet-server.json"))

  if (!record) return

  let recordedRoot = "root" in record ? record.root : undefined
  let sprites = "sprites" in record ? record.sprites : undefined

  if (recordedRoot !== root || !sprites || typeof sprites !== "object") return

  let bin = new Map<string, string>()

  for (let [fileName, source] of Object.entries(sprites)) {
    if (typeof source === "string") bin.set(fileName, source)
  }

  return bin
}

function writeRecord(cacheDir: string, name: string, value: unknown) {
  let file = recordPath(cacheDir, name)

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value)}\n`)
}

function rememberSprite(root: string, fileName: string, source: string) {
  let bin = spritesByRoot.get(root)

  if (!bin) {
    bin = new Map()
    spritesByRoot.set(root, bin)
  }

  bin.set(fileName, source)
}

function rememberChunkAssets(
  chunk: { viteMetadata?: { importedAssets: Set<string> } },
  files: Iterable<string>,
) {
  let assets = chunk.viteMetadata?.importedAssets

  if (!assets) return

  for (let fileName of files) assets.add(fileName)
}

export function routeSheetSprite(configOptions?: RouteSheetSpriteOptions): Plugin[] {
  let config: ResolvedConfig

  let options: Required<Pick<RouteSheetSpriteOptions, "symbolId">> & RouteSheetSpriteOptions = {
    symbolId: "icon-[name]-[hash]",
    ...configOptions,
  }

  let symbolAttrs = options.svgstoreOptions?.symbolAttrs

  if (typeof symbolAttrs === "object" && symbolAttrs.id !== undefined) {
    throw new Error(`[${PLUGIN_NAME}] set the symbolId option instead of symbolAttrs.id`)
  }

  let svgstoreOptions: SpriteOptions = {
    ...resolveSpriteOptions(options.svgstoreOptions),
    isolateLocalIds: true,
  }

  let devIcons = new Map<string, DevIcon>()
  let devIdsByPath = new Map<string, string>()
  let devSymbolOwners = new Map<string, string>()
  let devIconsByModule = new Map<string, Set<string>>()
  let devImports = new Map<string, string[]>()
  let devDynamicImports = new Map<string, string[]>()
  let devScopeByHash = new Map<string, string>()
  let devVersion = 0
  let pendingDevReads = new Map<string, { active: number; started: number; published: number }>()
  let devRenderCache = new SpriteRenderCache()
  let builds = new WeakMap<object, BuildOutput>()
  let patchedAssetPlugins = new WeakSet<object>()

  let devServer: ViteDevServer | undefined

  let publishedManifest = ""
  let manifestReload = Promise.resolve()

  function refreshClientManifest() {
    let client = devServer?.environments.client
    let mod = client?.moduleGraph.getModuleById(RESOLVED_ROUTE_SHEET_MANIFEST)

    if (!client || !mod) return

    let next = JSON.stringify(devModuleUrls())

    if (next === publishedManifest) return

    publishedManifest = next
    client.moduleGraph.invalidateModule(mod)

    if (devServer?.config.server.hmr === false) return

    manifestReload = manifestReload.then(() => client.reloadModule(mod)).catch(() => {})
  }

  function symbolIdFor(relativePath: string) {
    return fillSymbolId(
      options.symbolId,
      relativePath,
      symbolDigest(relativePath).slice(0, HASH_LENGTH),
    )
  }

  function devSpritePath(hash: string) {
    return `${publicUrl(config.base, `__route_sheet/${hash}.svg`)}`
  }

  function devDynamicRoots() {
    let roots = new Set<string>()

    for (let children of devDynamicImports.values()) {
      for (let child of children) roots.add(child)
    }

    return roots
  }

  function currentSheets() {
    let iconsByModule = new Map<string, string[]>()

    for (let [moduleId, icons] of devIconsByModule) iconsByModule.set(moduleId, [...icons])

    return sheetsFromGraph(devImports, iconsByModule, devDynamicRoots())
  }

  function devModuleUrls() {
    let { scopeByModule, iconsByScope } = currentSheets()
    let moduleUrls: Record<string, string> = {}

    for (let [moduleId, scope] of scopeByModule) {
      let icons = iconsByScope.get(scope) ?? []

      if (icons.length === 0) {
        moduleUrls[moduleId] = ""
        continue
      }

      let hash = scopeHash(scope)

      devScopeByHash.set(hash, scope)
      moduleUrls[moduleId] = stripQuery(devSpritePath(hash))
    }

    return moduleUrls
  }

  function installManifestReader() {
    let holder = globalThis as typeof globalThis & {
      [MANIFEST_KEY]?: Map<string, () => RouteSheetManifest>
    }

    let registries = holder[MANIFEST_KEY] ?? new Map()

    holder[MANIFEST_KEY] = registries
    registries.set(config.root, () => ({ moduleUrls: devModuleUrls() }))
  }

  function registerScope(scope: string) {
    devScopeByHash.set(scopeHash(scope), scope)
  }

  function recordIconImport(scope: string, icon: string) {
    let icons = devIconsByModule.get(scope)

    if (!icons) {
      icons = new Set()
      devIconsByModule.set(scope, icons)
    }

    icons.add(icon)
    registerScope(scope)
    refreshClientManifest()
  }

  async function iconIsDynamic(
    scope: string,
    file: string,
    resolve: (specifier: string, importer: string) => Promise<{ id: string } | null | undefined>,
  ) {
    await init
    let importer = path.resolve(config.root, scope)
    let code = await fsp.readFile(importer, "utf8").catch(() => "")
    let specifiers: string[] = []

    try {
      let [imports] = parse(code)

      for (let item of imports) {
        if (item.n && item.d > -1) specifiers.push(item.n)
      }
    } catch {
      return false
    }

    for (let specifier of specifiers) {
      let resolved = await resolve(specifier, importer)
      let resolvedId = resolved?.id

      if (resolvedId && !parseIconId(resolvedId) && canWrap(importer)) {
        let file = stripQuery(resolvedId)

        if (isPlainSvgModule(file)) {
          resolvedId = iconVirtualId({
            scope,
            icon: relativePosixPath(config.root, file),
            file: normalizePath(file),
          })
        }
      }

      let parsed = resolvedId ? parseIconId(resolvedId) : undefined
      let resolvedFile = parsed?.file

      if (resolvedFile && normalizePath(resolvedFile) === file) return true
    }

    return false
  }

  async function readDevIcon(file: string) {
    let pending = pendingDevReads.get(file) ?? { active: 0, started: 0, published: 0 }

    pendingDevReads.set(file, pending)
    let read = ++pending.started

    pending.active++

    try {
      let content = await fileOps.readFile(file, "utf8")
      let relativePath = relativePosixPath(config.root, file)
      let symbolId = devIdsByPath.get(relativePath) ?? symbolIdFor(relativePath)

      devIdsByPath.set(relativePath, symbolId)
      let previous = devIcons.get(relativePath)
      let icon = { symbolId, content, relativePath }

      if (pendingDevReads.get(file) === pending && read > pending.published) {
        pending.published = read

        if (previous && previous.content !== content) devVersion++
        devIcons.set(relativePath, icon)
      }

      return icon
    } finally {
      pending.active--

      if (pending.active === 0 && pendingDevReads.get(file) === pending)
        pendingDevReads.delete(file)
    }
  }

  function dropDevIcon(file: string) {
    pendingDevReads.delete(file)
    let relativePath = relativePosixPath(config.root, file)
    let icon = devIcons.get(relativePath)

    if (!icon) return

    devIcons.delete(relativePath)

    if (devSymbolOwners.get(icon.symbolId) === file) devSymbolOwners.delete(icon.symbolId)
    devVersion++
  }

  function devSheet(importer: string) {
    let { scopeByModule, iconsByScope } = currentSheets()
    let scope = scopeByModule.get(importer) ?? importer
    let entries = new Map<string, string>()

    for (let iconKey of iconsByScope.get(scope) ?? []) {
      let icon = devIcons.get(iconKey)

      if (!icon || entries.has(icon.symbolId)) continue
      entries.set(icon.symbolId, icon.content)
    }

    let body = renderSprite(entries, svgstoreOptions, devRenderCache)

    return {
      body,
      etag: `"${createHash("sha256").update(body).digest("hex")}"`,
    }
  }

  function activeRoot(environment: { config: ResolvedConfig } | undefined) {
    return environment?.config.root ?? config.root
  }

  return [
    {
      name: PLUGIN_NAME,
      sharedDuringBuild: true,
      enforce: "pre",

      async resolveId(id, importer) {
        if (id === ROUTE_SHEET_ID) return RESOLVED_ROUTE_SHEET

        if (stripQuery(id) === ROUTE_SHEET_MANIFEST_ID) {
          let query = id.slice(ROUTE_SHEET_MANIFEST_ID.length)

          return `${RESOLVED_ROUTE_SHEET_MANIFEST}${query}`
        }

        let svgPath = svgImportPath(id)

        if (!svgPath || !canWrap(importer)) return

        let resolved = await this.resolve(svgPath, importer, { skipSelf: true })

        if (!resolved || resolved.external) return

        let file = stripQuery(resolved.id)

        if (!isPlainSvgModule(file)) return

        let root = activeRoot(this.environment)
        let scope = moduleKey(root, importer)
        let icon = relativePosixPath(root, file)
        let query = { scope, icon, file: normalizePath(file) }

        return iconVirtualId(query)
      },

      async load(id) {
        if (stripQuery(id) === RESOLVED_ROUTE_SHEET_MANIFEST) {
          let moduleUrls = devModuleUrls()

          publishedManifest = JSON.stringify(moduleUrls)

          return [
            `let routeSheetManifest = ${JSON.stringify({ moduleUrls })};`,
            `globalThis[${JSON.stringify(BROWSER_MANIFEST_KEY)}] = routeSheetManifest;`,
            "export { routeSheetManifest };",
            "if (import.meta.hot) {",
            "  import.meta.hot.accept((next) => {",
            "    if (!next) return;",
            "    routeSheetManifest = next.routeSheetManifest;",
            `    globalThis[${JSON.stringify(BROWSER_MANIFEST_KEY)}] = routeSheetManifest;`,
            "  });",
            "}",
          ].join("\n")
        }

        if (id === RESOLVED_ROUTE_SHEET) {
          if (config.command === "build") {
            let relative = config.base === "./" && this.environment.config.consumer !== "server"

            return routeSheetModule(config.root, true, undefined, relative)
          }

          if (this.environment.config.consumer === "client")
            return routeSheetModule(config.root, false, undefined, false, true)

          return routeSheetModule(config.root, false)
        }

        let query = parseIconId(id)

        if (!query) return

        if (config.command === "build") {
          let relative = config.base === "./" && this.environment.config.consumer !== "server"

          let href = relative
            ? `new URL(/* @vite-ignore */ ${JSON.stringify(urlToken(id))}, import.meta.url).href + "#" + symbolId`
            : `${JSON.stringify(`${urlToken(id)}#`)} + symbolId`

          return iconModule(query.file, href, false)
        }

        let dynamic = await iconIsDynamic(query.scope, query.file, (specifier, importer) =>
          this.resolve(specifier, importer),
        )

        let scope = dynamic ? dynamicScope(query.scope) : query.scope
        let symbolId = devIdsByPath.get(query.icon) ?? symbolIdFor(query.icon)
        let href = `${devSpritePath(scopeHash(scope))}?v=${devVersion}#${symbolId}`

        recordIconImport(scope, query.icon)

        return iconModule(query.file, JSON.stringify(href), true)
      },

      buildStart() {
        if (config.command !== "build" || !config.build.write) return

        let name =
          this.environment.config.consumer === "server"
            ? "route-sheet-server.json"
            : "route-sheet-client.json"

        try {
          unlinkSync(recordPath(config.cacheDir, name))
        } catch {
          return
        }
      },

      configResolved(resolved) {
        config = resolved

        if (config.command !== "build") {
          installManifestReader()

          return
        }

        let assetPlugin = config.plugins.find((plugin) => plugin.name === "vite:asset")
        let hook = assetPlugin?.generateBundle

        if (!assetPlugin || !hook || patchedAssetPlugins.has(assetPlugin)) return

        patchedAssetPlugins.add(assetPlugin)

        let assetHook = "handler" in hook ? hook : { handler: hook }

        assetPlugin.generateBundle = {
          ...assetHook,
          handler(output, bundle, isWrite) {
            let state = builds.get(output)

            if (state && this.environment.config.build.emitAssets === false) {
              let keep = new Set(state.fileNames)

              bundle = new Proxy(bundle, {
                deleteProperty(target, fileName) {
                  return (
                    (typeof fileName === "string" && keep.has(fileName)) ||
                    Reflect.deleteProperty(target, fileName)
                  )
                },
              })
            }

            return assetHook.handler.call(this, output, bundle, isWrite)
          },
        }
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

        let absolute = normalizePath(path.resolve(file))

        let exists = await fsp
          .stat(absolute)
          .then((stat) => stat.isFile())
          .catch(() => false)

        if (!exists) {
          dropDevIcon(absolute)

          return []
        }

        await readDevIcon(absolute)
        let affected = []

        for (let mod of this.environment.moduleGraph.idToModuleMap.values()) {
          if (mod.id?.startsWith(ICON_PREFIX)) affected.push(mod)
        }

        return affected
      },

      async transform(_code, id) {
        if (!isPlainSvgModule(id)) return

        let file = normalizePath(stripQuery(id))

        if (config.command === "build") {
          let content = await fileOps.readFile(file, "utf8")
          let relativePath = relativePosixPath(config.root, file)
          let digest = symbolDigest(relativePath)
          let icon: SpriteIcon = { relativePath, digest, content }
          let token = idToken(digest)

          return {
            code: `export const symbolId = ${JSON.stringify(token)};\nexport default ${JSON.stringify(`#${token}`)};`,
            map: { mappings: "" },
            meta: { [PLUGIN_NAME]: icon },
          }
        }

        this.addWatchFile(file)
        let { symbolId } = await readDevIcon(file)
        let owner = devSymbolOwners.get(symbolId)

        if (owner === undefined) devSymbolOwners.set(symbolId, file)
        else if (owner !== file)
          this.warn(duplicateSymbolWarning(PLUGIN_NAME, symbolId, file, owner))

        return {
          code: `export const symbolId = ${JSON.stringify(symbolId)};\nexport default ${JSON.stringify(`#${symbolId}`)};`,
          map: { mappings: "" },
        }
      },

      async renderStart(output) {
        if (config.command !== "build") return

        let root = activeRoot(this.environment)
        let icons = new Map<string, SpriteIcon>()
        let imports = new Map<string, string[]>()
        let iconsByModule = new Map<string, string[]>()
        let dynamicRoots = new Set<string>()
        let urlOwnerByVirtualId = new Map<string, string>()

        function addIcon(scope: string, icon: string) {
          let list = iconsByModule.get(scope)

          if (!list) {
            list = []
            iconsByModule.set(scope, list)
          }

          if (!list.includes(icon)) list.push(icon)
        }

        for (let moduleId of this.getModuleIds()) {
          if (parseIconId(moduleId)) continue

          let info = this.getModuleInfo(moduleId)

          if (!info) continue

          if (isPlainSvgModule(moduleId)) {
            let icon: SpriteIcon | undefined = info.meta[PLUGIN_NAME]

            if (icon) icons.set(icon.relativePath, icon)
            continue
          }

          let key = moduleKey(root, moduleId)
          let jsChildren: string[] = []
          let iconChildren: string[] = []
          let dynamicChildren: string[] = []

          for (let imported of info.importedIds) {
            let parsed = parseIconId(imported)

            if (parsed) {
              iconChildren.push(parsed.icon)
              urlOwnerByVirtualId.set(imported, key)
              continue
            }

            if (isPlainSvgModule(imported) || imported.startsWith("\0")) continue

            let importedInfo = this.getModuleInfo(imported)

            if (!importedInfo || importedInfo.code === null) continue
            jsChildren.push(moduleKey(root, imported))
          }

          let dynamicIcons: string[] = []

          for (let imported of info.dynamicallyImportedIds ?? []) {
            let parsed = parseIconId(imported)

            if (parsed) {
              if (urlOwnerByVirtualId.has(imported)) continue
              dynamicIcons.push(parsed.icon)
              urlOwnerByVirtualId.set(imported, dynamicScope(key))
              continue
            }

            if (isPlainSvgModule(imported) || imported.startsWith("\0")) continue

            let importedInfo = this.getModuleInfo(imported)

            if (!importedInfo || importedInfo.code === null) continue
            dynamicChildren.push(moduleKey(root, imported))
          }

          imports.set(key, jsChildren)

          for (let child of dynamicChildren) dynamicRoots.add(child)

          if (iconChildren.length > 0) iconsByModule.set(key, iconChildren)

          if (dynamicIcons.length > 0) {
            let scope = dynamicScope(key)

            for (let icon of dynamicIcons) addIcon(scope, icon)
          }
        }

        let { scopeByModule, iconsByScope } = sheetsFromGraph(imports, iconsByModule, dynamicRoots)
        let symbolByIcon = new Map<string, string>()
        let owners = new Map<string, string>()

        let orderedIcons = [...icons.values()].sort((left, right) =>
          left.relativePath < right.relativePath
            ? -1
            : left.relativePath > right.relativePath
              ? 1
              : 0,
        )

        for (let icon of orderedIcons) {
          let symbolId = symbolIdFor(icon.relativePath)
          let owner = owners.get(symbolId)

          symbolByIcon.set(icon.relativePath, symbolId)

          if (owner !== undefined && owner !== icon.relativePath) {
            this.warn(
              duplicateSymbolWarning(
                PLUGIN_NAME,
                symbolId,
                path.resolve(root, icon.relativePath),
                path.resolve(root, owner),
              ),
            )
            continue
          }

          owners.set(symbolId, icon.relativePath)
        }

        let base = this.environment?.config.base ?? config.base
        let assetsDir = this.environment?.config.build.assetsDir ?? config.build.assetsDir
        let emitted = new Map<string, string>()
        let urlByScope = new Map<string, string>()
        let fileNames: string[] = []

        for (let [scope, iconKeys] of iconsByScope) {
          let entries = new Map<string, string>()

          for (let iconKey of iconKeys) {
            let icon = icons.get(iconKey)
            let symbolId = symbolByIcon.get(iconKey)

            if (!icon || !symbolId || entries.has(symbolId)) continue
            entries.set(symbolId, icon.content)
          }

          if (entries.size === 0) continue

          let source = renderSprite(entries, svgstoreOptions)
          let hash = createHash("sha256").update(source).digest("hex").slice(0, HASH_LENGTH)
          let fileName = emitted.get(hash)

          if (!fileName) {
            fileName = path.posix.join(assetsDir, `route-sprite-${hash}.svg`)
            this.emitFile({
              type: "asset",
              name: "route-sprite.svg",
              fileName,
              source,
            })
            rememberSprite(root, fileName, source)
            emitted.set(hash, fileName)
            fileNames.push(fileName)
          }

          urlByScope.set(scope, publicUrl(base, fileName))
        }

        let moduleUrls: Record<string, string> = {}

        for (let moduleId of scopeByModule.keys()) {
          if (moduleId.startsWith("\0") || moduleId.startsWith("virtual:")) continue

          let scope = scopeByModule.get(moduleId) ?? moduleId
          let url = urlByScope.get(scope) ?? ""

          if (!url && !iconsByModule.has(moduleId)) continue

          moduleUrls[moduleId] = url
        }

        let urlTokens = new Map<string, string>()

        for (let [virtualId, owner] of urlOwnerByVirtualId) {
          let scope = owner.startsWith(DYNAMIC_PREFIX) ? owner : (scopeByModule.get(owner) ?? owner)

          urlTokens.set(urlToken(virtualId), urlByScope.get(scope) ?? "")
        }

        let idTokens = new Map<string, string>()

        for (let [relativePath, symbolId] of symbolByIcon) {
          let icon = icons.get(relativePath)

          if (icon) idTokens.set(idToken(icon.digest), symbolId)
        }

        builds.set(output, {
          urlTokens,
          idTokens,
          fileNames,
          manifest: { moduleUrls },
          relative: config.base === "./" && this.environment.config.consumer !== "server",
        })
      },

      renderChunk(code, chunk, output) {
        let state = builds.get(output)

        if (!state) return

        let next = code

        for (let [token, value] of state.idTokens) {
          if (!next.includes(token)) continue
          let escaped = escapeStringContent(value)

          next = next.replaceAll(token, () => escaped)
        }

        for (let [token, value] of state.urlTokens) {
          if (!next.includes(token)) continue

          let fileName = value.startsWith("/") ? value.slice(1) : value

          let rendered =
            state.relative && fileName
              ? path.posix.relative(path.posix.dirname(chunk.fileName), fileName)
              : value

          let escaped = escapeStringContent(rendered)

          next = next.replaceAll(token, () => escaped)
        }

        if (next.includes(MANIFEST_TOKEN)) {
          let manifest = state.manifest

          if (state.relative) {
            let moduleUrls: Record<string, string> = {}

            for (let [moduleId, url] of Object.entries(state.manifest.moduleUrls)) {
              let fileName = url.startsWith("/") ? url.slice(1) : url

              moduleUrls[moduleId] = fileName
                ? path.posix.relative(path.posix.dirname(chunk.fileName), fileName)
                : ""
            }

            manifest = { moduleUrls }
          }

          let baked = `JSON.parse(${JSON.stringify(JSON.stringify(manifest))})`

          next = next.replaceAll(MANIFEST_TOKEN, () => baked)
        }

        let referenced: string[] = []

        for (let fileName of state.fileNames) {
          let baseName = path.posix.basename(fileName)

          if (next.includes(fileName) || next.includes(baseName)) referenced.push(fileName)
        }

        if (referenced.length > 0) rememberChunkAssets(chunk, referenced)

        if (next !== code) return { code: next, map: null }
      },

      generateBundle(_output, bundle) {
        if (this.environment.config.build.emitAssets !== true) return

        let bin = spritesByRoot.get(this.environment.config.root)

        if (!bin) return

        for (let [fileName, source] of bin) {
          if (fileName in bundle) continue

          this.emitFile({
            type: "asset",
            name: "route-sprite.svg",
            fileName,
            source,
          })
        }
      },

      closeBundle() {
        if (config.command !== "build" || !config.build.write) return

        let root = this.environment.config.root
        let cacheDir = config.cacheDir
        let outDir = this.environment.config.build.outDir
        let server = this.environment.config.consumer === "server"

        if (server) {
          let sprites = spritesByRoot.get(root)

          if (sprites)
            writeRecord(cacheDir, "route-sheet-server.json", {
              root,
              sprites: Object.fromEntries(sprites),
            })

          let recordedClient = clientOutDirFromRecord(root, cacheDir)

          if (recordedClient) publishSprites(root, recordedClient)
        } else if (config.build.write) {
          writeRecord(cacheDir, "route-sheet-client.json", {
            root,
            outDir: path.isAbsolute(outDir) ? outDir : path.resolve(root, outDir),
          })

          let recordedSprites = spritesFromRecord(root, cacheDir)

          if (recordedSprites) publishSprites(root, outDir, recordedSprites)
        }

        let clientOut = this.environment.getTopLevelConfig().environments.client?.build.outDir

        if (!clientOut) return

        publishSprites(root, clientOut)
      },
    },
    {
      name: `${PLUGIN_NAME}:dev-server`,
      apply: "serve",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          let pathname = req.url?.split("?")[0] ?? ""
          let base = config.base === "./" ? "/" : config.base

          if (base !== "/" && pathname.startsWith(base))
            pathname = `/${pathname.slice(base.length)}`

          let match = /^\/__route_sheet\/([a-f0-9]{64})\.svg$/.exec(pathname)

          if (!match) return next()

          let importer = devScopeByHash.get(match[1] ?? "")

          if (!importer) return next()

          let sheet = devSheet(importer)

          res.setHeader("Content-Type", "image/svg+xml")
          res.setHeader("Cache-Control", "no-cache")
          res.setHeader("ETag", sheet.etag)
          let ifNoneMatch = [req.headers["if-none-match"]].flat().join(",").trim()

          if (
            ifNoneMatch === "*" ||
            ifNoneMatch.split(",").some((part) => part.trim().replace(/^W\//, "") === sheet.etag)
          ) {
            res.statusCode = req.method === "GET" || req.method === "HEAD" ? 304 : 412

            return res.end()
          }

          return res.end(sheet.body)
        })
      },
    },
    {
      name: `${PLUGIN_NAME}:dev-imports`,
      apply: "serve",
      enforce: "post",
      async transform(code, id) {
        if (isPlainSvgModule(id) || id.startsWith(ICON_PREFIX)) return

        await init
        let root = activeRoot(this.environment)
        let key = moduleKey(root, id)
        let specifiers: string[] = []
        let dynamicSpecifiers: string[] = []

        try {
          let [imports] = parse(code)

          for (let item of imports) {
            if (!item.n) continue

            if (item.d > -1) dynamicSpecifiers.push(item.n)
            else specifiers.push(item.n)
          }
        } catch {
          devImports.set(key, [])
          devDynamicImports.set(key, [])
          refreshClientManifest()

          return
        }

        let children: string[] = []
        let importsIcon = false
        let childAlreadyLoaded = false

        for (let specifier of specifiers) {
          let resolved = await this.resolve(specifier, id)

          if (!resolved || resolved.external === true) continue

          if (resolved.id.startsWith(ICON_PREFIX) || isPlainSvgModule(resolved.id)) {
            importsIcon = true
            continue
          }

          children.push(moduleKey(root, resolved.id))

          let loaded = devServer?.environments.client.moduleGraph.getModuleById(resolved.id)

          if (loaded?.transformResult) childAlreadyLoaded = true
        }

        let dynamicChildren: string[] = []

        for (let specifier of dynamicSpecifiers) {
          let resolved = await this.resolve(specifier, id)

          if (!resolved || resolved.external === true) continue

          if (resolved.id.startsWith(ICON_PREFIX) || isPlainSvgModule(resolved.id)) continue

          if (resolved.id.startsWith("\0")) continue

          dynamicChildren.push(moduleKey(root, resolved.id))
        }

        devImports.set(key, children)
        devDynamicImports.set(key, dynamicChildren)
        refreshClientManifest()

        if (this.environment.config.consumer !== "client") return

        let file = stripQuery(id)

        if (!file.startsWith(root) || !scriptImporter.test(file)) return

        if (isWorkerRequest(id)) return

        if (!importsIcon && !(childAlreadyLoaded && devModuleUrls()[key])) return

        return `${code}\n${browserManifestPublish(config.base)}\n`
      },
    },
  ]
}

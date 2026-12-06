import { createHash, randomUUID } from "node:crypto"
import * as fs from "node:fs/promises"
import path from "node:path"

import type { SpriteOptions } from "@mcansh/svg-sprite-assembler"
import { renderSprite, SpriteRenderCache, symbolIdsInSprite } from "@mcansh/svg-sprite-assembler"
import type { Plugin, ResolvedConfig } from "vite"
import { normalizePath } from "vite"

import { fileOps } from "./file-ops.ts"
import {
  MIN_HASH_PREFIX_LENGTH,
  relativePosixPath,
  symbolDigest,
  uniqueHashPrefix,
  uniqueHashPrefixes,
} from "./symbol-id.ts"

const svgRegex = /\.svg$/
const PLUGIN_NAME = "@mcansh/vite-plugin-svg-sprite"

const virtualModuleId = `virtual:${PLUGIN_NAME}`
const resolvedVirtualModuleId = "\0" + virtualModuleId
const iconUrlPlaceholder = /__VITE_SVG_SPRITE_([a-f0-9]{128})__/g

const js = String.raw

// The bundler may place a URL placeholder inside any JavaScript string delimiter.
function escapeStringContent(value: string) {
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(
      /['`\u007f-\uffff]|\$(?=\{)/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    )
}

async function outputFile(file: string, content: string) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, content)
}

async function publishServerSprite(outDir: string, fileName: string, source: string) {
  let target = path.join(outDir, fileName)
  if ((await fs.readFile(target, "utf8").catch(() => null)) === source) return
  await outputFile(target, source)
}

export type Config = Partial<{
  spriteOutputName: string
  symbolId: string
  svgstoreOptions: SpriteOptions
}>

/**
 * Written by a client build so that server builds of the same project can
 * point at the client sprite and only add the icons it doesn't have.
 */
type ClientBuildRecord = {
  root: string
  outDir: string
  spriteFileName: string
  symbolIds: Array<string>
  symbolIdsByPath?: Record<string, string>
}

type SpriteIcon = {
  relativePath: string
  digest: string
  content: string
}

type EmittedSprite = {
  fileName: string
}

type BuildMode =
  | { kind: "client"; icons: Array<[string, string]> }
  | { kind: "server-standalone"; icons: Array<[string, string]> }
  | { kind: "server-reuses-client"; client: ClientBuildRecord }
  | { kind: "server-extends-client"; client: ClientBuildRecord; icons: Array<[string, string]> }

type BuildState = {
  rewrite: (content: string, chunkFileName: string) => string
} & (
  | { kind: "client"; sprite: EmittedSprite; symbolIdsByPath: Map<string, string> }
  | { kind: "server-standalone"; sprite: EmittedSprite; publish?: string }
  | { kind: "server-reuses-client"; client: ClientBuildRecord }
  | { kind: "server-extends-client"; client: ClientBuildRecord; sprite: EmittedSprite }
)

function planSprite(
  isServer: boolean,
  icons: Array<[string, string]>,
  client: ClientBuildRecord | null,
): BuildMode {
  if (!isServer) return { kind: "client", icons }
  if (!client) return { kind: "server-standalone", icons }

  if (icons.length === 0) return { kind: "server-reuses-client", client }

  return { kind: "server-extends-client", client, icons }
}

type EnvironmentLike =
  | {
      name: string
      config: { consumer?: string; build: { outDir: string; write: boolean } }
    }
  | undefined

type BuildSession = {
  inlineConfig: ResolvedConfig["inlineConfig"]
  environments: Set<string>
  hasClient: boolean
  clientOutDir?: string
  serverSprites: Map<string, Map<string, string>>
}

export const DEFAULT_COPY_ATTRS = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
]

/* oxlint-disable anti-slop/no-unknown-parameters, anti-slop/no-runtime-typeof -- Validate the JSON cache record before using it. */
function isClientBuildRecord(value: unknown): value is ClientBuildRecord {
  if (
    typeof value !== "object" ||
    value === null ||
    !("root" in value) ||
    typeof value.root !== "string" ||
    !("outDir" in value) ||
    typeof value.outDir !== "string" ||
    !("spriteFileName" in value) ||
    typeof value.spriteFileName !== "string" ||
    !("symbolIds" in value) ||
    !Array.isArray(value.symbolIds) ||
    !value.symbolIds.every((id) => typeof id === "string")
  )
    return false
  if (!("symbolIdsByPath" in value)) return true

  let byPath = value.symbolIdsByPath
  if (typeof byPath !== "object" || byPath === null || Array.isArray(byPath)) return false
  let ids = Object.values(byPath)
  return ids.every((id) => typeof id === "string") && new Set(ids).size === ids.length
}
/* oxlint-enable anti-slop/no-unknown-parameters, anti-slop/no-runtime-typeof */

// what an id that isn't known can contain. A known id only matches where an unknown one would
// end, so it can't claim the start of a longer id that is completed at runtime.
const unknownIdCharacter = /[^"'`\s\\)]/

/**
 * Reads the symbol id of the `#symbolId` at `index`. Ids come from file names, so they can contain
 * any character: look for the known ids first, longest first, and only guess where an unknown id
 * ends.
 */
function readSymbolId(
  content: string,
  index: number,
  knownIds: Set<string>,
  knownIdLengths: Array<number>,
) {
  if (content[index] !== "#") return undefined

  let start = index + 1
  for (let length of knownIdLengths) {
    let symbolId = content.slice(start, start + length)
    if (knownIds.has(symbolId) && !unknownIdCharacter.test(content.charAt(start + length))) {
      return symbolId
    }
  }

  let unknownId = new RegExp(`${unknownIdCharacter.source}+`, "y")
  unknownId.lastIndex = start
  return unknownId.exec(content)?.[0]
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

export function svgSprite(configOptions?: Config): Array<Plugin> {
  let config: ResolvedConfig
  let options: Required<Config> = {
    spriteOutputName: "sprite.svg",
    symbolId: "icon-[name]-[hash]",
    svgstoreOptions: {},
    ...configOptions,
  }

  let svgstoreOptions: SpriteOptions = {
    copyAttrs: DEFAULT_COPY_ATTRS,
    ...options.svgstoreOptions,
  }

  // Content is keyed by file so a deleted file can leave the sprite.
  let devSymbolOwners = new Map<string, string>()
  let devIdsByPath = new Map<string, string>()
  let devDigestsByPrefix = new Map<string, string[]>()
  let devIcons = new Map<string, { symbolId: string; content: string }>()
  let pendingDevReads = new Map<string, { active: number; started: number; published: number }>()
  let devRenderCache = new SpriteRenderCache()
  let devSprite:
    | {
        body: string
        etag: string
        entries: Map<string, string>
        optionsKey: string | undefined
      }
    | undefined
  let devSpriteDirty = true
  // The normalized output options are shared by the hooks for a single output.
  let builds = new WeakMap<object, BuildState>()
  let initializingBuilds = new WeakMap<ResolvedConfig["inlineConfig"], BuildSession>()
  let sessions = new WeakMap<object, BuildSession>()

  function spriteAssetUrl(base: string, fileName: string) {
    return `${base}${fileName.replace(/^\//, "")}`
  }

  function getSpriteUrlPlaceholder() {
    let base = config.command === "build" ? config.base : "/"
    return spriteAssetUrl(base, `${config.build.assetsDir}/${options.spriteOutputName}`)
  }

  function getBuildTarget(environment: EnvironmentLike) {
    let { outDir, write } = (environment?.config ?? config).build
    return {
      isServer: environment ? environment.config.consumer === "server" : Boolean(config.build.ssr),
      outDir: path.resolve(config.root, outDir),
      write,
    }
  }

  function usesRelativeSpriteUrl(environment: EnvironmentLike) {
    return (
      config.command === "build" && config.base === "./" && !getBuildTarget(environment).isServer
    )
  }

  function getClientBuildRecordPath() {
    return path.join(config.cacheDir, PLUGIN_NAME, "client-build.json")
  }

  async function readClientBuildRecord(): Promise<ClientBuildRecord | null> {
    let recordPath = getClientBuildRecordPath()
    let record: unknown
    try {
      record = JSON.parse(await fs.readFile(recordPath, "utf-8"))
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        config.logger.warn(`[${PLUGIN_NAME}] ignoring unreadable ${recordPath}: ${String(error)}`)
      }
      return null
    }

    if (!isClientBuildRecord(record)) {
      config.logger.warn(`[${PLUGIN_NAME}] ignoring invalid ${recordPath}`)
      return null
    }

    if (record.root !== config.root) return null
    let clientSprite = path.join(record.outDir, record.spriteFileName)
    let spriteStat = await fs.stat(clientSprite).catch(() => null)
    if (!spriteStat) return null
    if (!spriteStat.isFile()) {
      config.logger.warn(
        `[${PLUGIN_NAME}] ignoring invalid ${recordPath}: expected a regular file at ${clientSprite}`,
      )
      return null
    }

    let sprite: string
    try {
      sprite = await fileOps.readFile(clientSprite, "utf8")
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        config.logger.warn(`[${PLUGIN_NAME}] ignoring unreadable ${clientSprite}: ${String(error)}`)
      }
      return null
    }

    // The file can outlive the build that wrote the record. Only symbol ids
    // that are actually in it are safe to reuse; the server emits the rest.
    let present = symbolIdsInSprite(sprite)
    let symbolIds = record.symbolIds.filter((symbolId) => present.has(symbolId))
    if (symbolIds.length !== record.symbolIds.length) {
      config.logger.warn(
        `[${PLUGIN_NAME}] ignoring symbol ids missing from ${clientSprite} in ${recordPath}`,
      )
    }
    return { ...record, symbolIds }
  }

  function symbolIdFor(id: string, hash: string) {
    let replaced = new Set<string>()
    return options.symbolId.replace(/\[(?:name|hash)\]/g, (token) => {
      if (replaced.has(token)) return token
      replaced.add(token)
      return token === "[name]" ? path.basename(id, ".svg") : hash
    })
  }

  async function readDevIcon(id: string) {
    let file = normalizePath(path.resolve(id))
    let pending = pendingDevReads.get(file) ?? { active: 0, started: 0, published: 0 }
    pendingDevReads.set(file, pending)
    let read = ++pending.started
    pending.active++
    try {
      let content = await fileOps.readFile(id, "utf-8")
      let relativePath = relativePosixPath(config.root, id)
      let symbolId = devIdsByPath.get(relativePath)
      if (symbolId === undefined) {
        let digest = symbolDigest(relativePath)
        let prefix = digest.slice(0, MIN_HASH_PREFIX_LENGTH)
        let others = devDigestsByPrefix.get(prefix) ?? []
        symbolId = symbolIdFor(id, uniqueHashPrefix(digest, others))
        others.push(digest)
        devDigestsByPrefix.set(prefix, others)
        devIdsByPath.set(relativePath, symbolId)
      }
      if (pendingDevReads.get(file) === pending && read > pending.published) {
        pending.published = read
        // Move this file to the end so the last transform wins when IDs collide.
        devIcons.delete(file)
        devIcons.set(file, { symbolId, content })
        devSpriteDirty = true
      }
      return symbolId
    } finally {
      pending.active--
      if (pending.active === 0 && pendingDevReads.get(file) === pending)
        pendingDevReads.delete(file)
    }
  }

  function getDevSprite() {
    if (devSprite && !devSpriteDirty) return devSprite

    let entries = new Map<string, string>()
    for (let icon of devIcons.values()) entries.set(icon.symbolId, icon.content)
    let { svgAttrs, symbolAttrs, cleanDefs, cleanSymbols, copyAttrs, renameDefs } = svgstoreOptions
    let optionsKey =
      svgAttrs || symbolAttrs
        ? undefined
        : JSON.stringify([cleanDefs, cleanSymbols, copyAttrs, renameDefs])
    if (
      !devSprite ||
      optionsKey === undefined ||
      devSprite.optionsKey !== optionsKey ||
      !sameSources(devSprite.entries, entries)
    ) {
      let body = renderSprite(entries, svgstoreOptions, devRenderCache)
      devSprite = {
        body,
        etag: `"${createHash("sha256").update(body).digest("hex")}"`,
        entries,
        optionsKey,
      }
    }
    devSpriteDirty = false
    return devSprite
  }

  function createSpriteUrlRewriter(
    knownIds: Set<string>,
    resolveFileName: (symbolId: string | undefined) => string,
    relative: boolean,
  ) {
    let placeholder = getSpriteUrlPlaceholder()
    let base = config.base === "./" ? "/" : config.base
    let knownIdLengths = Array.from(new Set(Array.from(knownIds, (id) => id.length))).sort(
      (a, b) => b - a,
    )

    return (content: string, chunkFileName: string) =>
      content.replaceAll(placeholder, (url: string, index: number) => {
        let symbolId = readSymbolId(content, index + url.length, knownIds, knownIdLengths)
        let fileName = resolveFileName(symbolId)
        let spriteUrl = relative
          ? path.posix.relative(path.posix.dirname(chunkFileName), fileName)
          : spriteAssetUrl(base, fileName)
        return escapeStringContent(spriteUrl)
      })
  }

  return [
    {
      name: PLUGIN_NAME,
      sharedDuringBuild: true,

      resolveId(id) {
        if (id === virtualModuleId) {
          return resolvedVirtualModuleId
        }
      },

      async load(id) {
        if (id === resolvedVirtualModuleId) {
          let spritePath = JSON.stringify(getSpriteUrlPlaceholder())
          if (usesRelativeSpriteUrl(this.environment)) {
            // Keep the path in a variable so Vite leaves it for our chunk-relative rewrite.
            return js`const spritePath = ${spritePath}; export default new URL(spritePath, import.meta.url).href;`
          }
          return js`export default ${spritePath}`
        }
      },

      configResolved(resolvedConfig) {
        config = resolvedConfig
        if (config.command !== "build") return

        let { createEnvironment } = resolvedConfig.build
        if (createEnvironment) {
          // Vite creates all the environments in an app builder before building
          // any of them. The standalone build API creates just one, even when its
          // config declares builder options and other environments.
          let { inlineConfig } = resolvedConfig
          resolvedConfig.build.createEnvironment = async (name, environmentConfig) => {
            let session = initializingBuilds.get(inlineConfig)
            if (!session || session.environments.has(name)) {
              session = {
                inlineConfig,
                environments: new Set(),
                hasClient: false,
                serverSprites: new Map(),
              }
              initializingBuilds.set(inlineConfig, session)
            }
            session.environments.add(name)
            let environment = await createEnvironment(name, environmentConfig)
            if (name === "client" && environment.config.consumer === "client") {
              session.hasClient = true
            }
            sessions.set(environment, session)
            return environment
          }
        }

        let assetPlugin = config.plugins.find((plugin) => plugin.name === "vite:asset")
        let hook = assetPlugin?.generateBundle
        if (!assetPlugin || !hook) return

        let assetHook = "handler" in hook ? hook : { handler: hook }
        assetPlugin.generateBundle = {
          ...assetHook,
          handler(output, bundle, isWrite) {
            let state = builds.get(output)
            if (state?.kind === "server-standalone" || state?.kind === "server-extends-client") {
              let spriteFileName = state.sprite.fileName
              // Keep the sprite through Vite's SSR asset filtering so it can be served or
              // copied to the client. The bundler already registered this file in renderStart.
              bundle = new Proxy(bundle, {
                deleteProperty(target, fileName) {
                  return fileName === spriteFileName || Reflect.deleteProperty(target, fileName)
                },
              })
            }
            return assetHook.handler.call(this, output, bundle, isWrite)
          },
        }
      },

      async buildStart() {
        if (config.command !== "build") return
        let session = this.environment && sessions.get(this.environment)
        if (session && initializingBuilds.get(session.inlineConfig) === session) {
          initializingBuilds.delete(session.inlineConfig)
        }
        let { isServer, write } = getBuildTarget(this.environment)
        if (session && this.environment.name === "client") session.clientOutDir = undefined
        if (!isServer && write) {
          await fs.rm(getClientBuildRecordPath(), { force: true })
        }
        if (session && isServer) session.serverSprites.delete(this.environment.name)
      },

      async transform(_code, id) {
        if (!svgRegex.test(id)) return
        if (config.command === "build") {
          let content = await fileOps.readFile(id, "utf-8")
          let relativePath = relativePosixPath(config.root, id)
          let digest = symbolDigest(relativePath)
          let icon: SpriteIcon = { relativePath, digest, content }
          let marker = JSON.stringify(`__VITE_SVG_SPRITE_${digest}__`)
          let code = usesRelativeSpriteUrl(this.environment)
            ? js`import spriteUrl from ${JSON.stringify(virtualModuleId)}; export default spriteUrl + ${marker};`
            : js`export default ${marker};`
          return { code, map: { mappings: "" }, meta: { [PLUGIN_NAME]: icon } }
        }

        let symbolId = await readDevIcon(id)
        let owner = devSymbolOwners.get(symbolId)
        if (owner === undefined) devSymbolOwners.set(symbolId, id)
        else if (owner !== id) this.warn(duplicateSymbolWarning(symbolId, id, owner))
        let url = `${getSpriteUrlPlaceholder()}#${symbolId}`
        return { code: js`export default ${JSON.stringify(url)};`, map: { mappings: "" } }
      },

      // Emit the sprite before rendering so its URL can participate in chunk hashes.
      async renderStart(output) {
        let { isServer } = getBuildTarget(this.environment)
        let collected: Array<SpriteIcon> = []
        // Include imports used only to register icons, even if tree shaking removes their code.
        for (let moduleId of this.getModuleIds()) {
          if (!svgRegex.test(moduleId)) continue
          let icon: SpriteIcon | undefined = this.getModuleInfo(moduleId)?.meta[PLUGIN_NAME]
          if (icon) collected.push(icon)
        }

        let session = this.environment && sessions.get(this.environment)
        let serverFirst = isServer && session?.hasClient && !session.clientOutDir
        let mayReuseClient = isServer && !serverFirst
        let client = mayReuseClient ? await readClientBuildRecord() : null
        let clientIds = new Set(client?.symbolIds)
        let clientIdsByPath = new Map(Object.entries(client?.symbolIdsByPath ?? {}))
        let clientOwners = new Map(Array.from(clientIdsByPath, ([file, id]) => [id, file]))
        let digests = collected.map((icon) => icon.digest)
        let prefixes = uniqueHashPrefixes(digests)
        let spriteIcons = new Map<string, { relativePath: string; content: string }>()
        let resolvedIcons = collected.map((icon, index) => {
          let clientId = clientIdsByPath.get(icon.relativePath)
          if (clientId !== undefined && clientIds.has(clientId)) {
            return { digest: icon.digest, symbolId: clientId, inClient: true }
          }
          let symbolId = symbolIdFor(icon.relativePath, prefixes[index] ?? icon.digest)
          let owner = spriteIcons.get(symbolId)?.relativePath ?? clientOwners.get(symbolId)
          if (owner !== undefined && owner !== icon.relativePath) {
            this.warn(
              duplicateSymbolWarning(
                symbolId,
                path.resolve(config.root, icon.relativePath),
                path.resolve(config.root, owner),
              ),
            )
          }
          spriteIcons.set(symbolId, icon)
          return { digest: icon.digest, symbolId, inClient: false }
        })
        let covered = new Set(Array.from(clientIds).filter((id) => !spriteIcons.has(id)))
        let entries = Array.from(spriteIcons, ([id, icon]): [string, string] => [id, icon.content])
        let plan = planSprite(isServer, entries, client)
        let knownIds = new Set(spriteIcons.keys())
        if (plan.kind === "server-reuses-client" || plan.kind === "server-extends-client") {
          for (let symbolId of plan.client.symbolIds) knownIds.add(symbolId)
        }

        let relative = usesRelativeSpriteUrl(this.environment)
        let state: BuildState
        if (plan.kind === "server-reuses-client") {
          state = {
            kind: "server-reuses-client",
            client: plan.client,
            rewrite: createSpriteUrlRewriter(knownIds, () => plan.client.spriteFileName, relative),
          }
        } else {
          let source = renderSprite(plan.icons, svgstoreOptions)
          let explicitFileName: string | undefined
          if (
            serverFirst &&
            // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Vite accepts a pattern or a callback.
            (typeof output.assetFileNames !== "string" ||
              !/\[hash(?::\d+)?\]/.test(output.assetFileNames))
          ) {
            // A fixed asset filename can refer to different sprites in each
            // bundle. Give the server sprite its own content-addressed path.
            let { name, ext } = path.posix.parse(options.spriteOutputName)
            let hash = createHash("sha256").update(source).digest("hex")
            explicitFileName = path.posix.join(
              this.environment.config.build.assetsDir,
              "svg-sprite-ssr",
              `${name}-${hash}${ext}`,
            )
          }
          let referenceId = this.emitFile({
            type: "asset",
            source,
            name: options.spriteOutputName,
            fileName: explicitFileName,
          })
          let fileName = this.getFileName(referenceId)
          let sprite = { fileName }
          if (plan.kind === "server-extends-client") {
            state = {
              kind: "server-extends-client",
              client: plan.client,
              sprite,
              rewrite: createSpriteUrlRewriter(
                knownIds,
                (symbolId) =>
                  symbolId === undefined || covered.has(symbolId)
                    ? plan.client.spriteFileName
                    : fileName,
                relative,
              ),
            }
          } else if (plan.kind === "client") {
            state = {
              kind: "client",
              sprite,
              symbolIdsByPath: new Map(
                Array.from(spriteIcons, ([id, icon]) => [icon.relativePath, id]),
              ),
              rewrite: createSpriteUrlRewriter(knownIds, () => fileName, relative),
            }
          } else {
            state = {
              kind: "server-standalone",
              sprite,
              publish: serverFirst ? source : undefined,
              rewrite: createSpriteUrlRewriter(knownIds, () => fileName, relative),
            }
          }
        }

        let base = config.base === "./" ? "/" : config.base
        let defaultFileName =
          "sprite" in state ? state.sprite.fileName : state.client.spriteFileName
        let iconUrls = new Map<string, string>()
        for (let { digest, symbolId, inClient } of resolvedIcons) {
          let fragment = `#${symbolId}`
          let fileName = inClient && client ? client.spriteFileName : defaultFileName
          let url = relative ? fragment : spriteAssetUrl(base, fileName) + fragment
          iconUrls.set(digest, escapeStringContent(url))
        }
        let rewriteSpriteUrl = state.rewrite
        state.rewrite = (content, chunkFileName) =>
          rewriteSpriteUrl(content, chunkFileName).replace(
            iconUrlPlaceholder,
            (marker: string, digest: string) => iconUrls.get(digest) ?? marker,
          )

        builds.set(output, state)
      },

      renderChunk(code, chunk, output) {
        let state = builds.get(output)
        if (!state) this.error("missing sprite state for this output")
        let content = state.rewrite(code, chunk.fileName)
        if (content !== code) return { code: content, map: null }
      },

      async writeBundle(output) {
        let { outDir } = getBuildTarget(this.environment)
        let session = this.environment && sessions.get(this.environment)
        let build = builds.get(output)
        if (!build) {
          this.warn(`no sprite found for ${outDir}, skipping`)
          return
        }
        builds.delete(output)

        if (build.kind === "client") {
          let record: ClientBuildRecord = {
            root: config.root,
            outDir,
            spriteFileName: build.sprite.fileName,
            symbolIds: Array.from(new Set(build.symbolIdsByPath.values())),
            symbolIdsByPath: Object.fromEntries(build.symbolIdsByPath),
          }
          await outputFile(getClientBuildRecordPath(), `${JSON.stringify(record)}\n`)
          if (session && this.environment.name === "client") {
            session.clientOutDir = outDir
            // Vite may have emptied the public directory while writing the client.
            for (let sprites of session.serverSprites.values()) {
              for (let [fileName, source] of sprites) {
                await publishServerSprite(outDir, fileName, source)
              }
            }
          }
          return
        }

        if (build.kind === "server-standalone" && build.publish !== undefined && session) {
          let sprites = session.serverSprites.get(this.environment.name)
          if (!sprites) {
            sprites = new Map()
            session.serverSprites.set(this.environment.name, sprites)
          }
          let { fileName } = build.sprite
          sprites.set(fileName, build.publish)
          if (session.clientOutDir) {
            await publishServerSprite(session.clientOutDir, fileName, build.publish)
          }
          return
        }

        // The server-only sprite has to be served by the client build. Its
        // name is content hashed, so another server build that already copied
        // these bytes can keep its file. A file at that path with different
        // bytes is the old sprite reused under the same hash, and has to be
        // replaced. Other client files are left alone.
        if (build.kind === "server-extends-client") {
          let source = path.join(outDir, build.sprite.fileName)
          let target = path.join(build.client.outDir, build.sprite.fileName)
          let buffer = await fs.readFile(source)
          let sourceBytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
          let existing = await fs.readFile(target).catch(() => null)
          if (!existing?.equals(sourceBytes)) {
            let temp = `${target}.${randomUUID()}.tmp`
            try {
              await fs.mkdir(path.dirname(temp), { recursive: true })
              await fileOps.copyFile(source, temp)
              await fileOps.rename(temp, target)
              this.debug(`copied ${build.sprite.fileName} to the client build`)
            } catch (error) {
              // Windows can refuse to replace a file another build just put
              // there. Keep it when it is the sprite we emitted.
              let published = await fs.readFile(target).catch(() => null)
              if (!published?.equals(sourceBytes)) throw error
            } finally {
              await fs.rm(temp, { force: true })
            }
          }
        }
      },
    },
    {
      name: `${PLUGIN_NAME}:dev-server`,
      sharedDuringBuild: true,
      apply(config, env) {
        return env.command === "serve"
      },
      configureServer(server) {
        let watchCwd = server.config.server.watch?.cwd ?? process.cwd()
        server.watcher.on("unlink", (file) => {
          let key = normalizePath(path.resolve(watchCwd, file))
          // Forget pending reads so completions from before unlink cannot publish.
          pendingDevReads.delete(key)
          if (devIcons.delete(key)) devSpriteDirty = true
        })

        server.middlewares.use((req, res, next) => {
          let url = req.url?.split("?")[0]
          if (url !== getSpriteUrlPlaceholder()) return next()

          let sprite = getDevSprite()
          res.setHeader("Content-Type", "image/svg+xml")
          res.setHeader("ETag", sprite.etag)
          let ifNoneMatch = [req.headers["if-none-match"]].flat().join(",").trim()
          if (
            ifNoneMatch === "*" ||
            ifNoneMatch.split(",").some((part) => part.trim().replace(/^W\//, "") === sprite.etag)
          ) {
            res.statusCode = req.method === "GET" || req.method === "HEAD" ? 304 : 412
            return res.end()
          }
          return res.end(sprite.body)
        })
      },
    },
  ]
}

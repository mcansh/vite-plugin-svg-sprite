import { createHash, randomUUID } from "node:crypto"
import path from "node:path"

import fse from "fs-extra"
import * as svgo from "svgo"
import type { Options as SVGStoreOptions } from "svgstore"
import svgstore from "svgstore"
import type { Plugin, ResolvedConfig } from "vite"
import { createLogger } from "vite"

const svgRegex = /\.svg$/
const PLUGIN_NAME = "@mcansh/vite-plugin-svg-sprite"

const virtualModuleId = `virtual:${PLUGIN_NAME}`
const resolvedVirtualModuleId = "\0" + virtualModuleId
const symbolMarker = "~vite-svg-sprite:"

const js = String.raw

export type Config = Partial<{
  spriteOutputName: string
  symbolId: string
  /**
   * @deprecated - use Vite's built in --logLevel instead
   * @see https://vite.dev/config/shared-options.html#loglevel
   */
  logging: boolean
  svgstoreOptions: SVGStoreOptions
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
  symbolOwners?: Array<[string, string]>
}

type SpriteIcon = {
  symbolId: string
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
  /** output file name -> content with the sprite url replaced */
  rewrites: Map<string, string>
} & (
  | { kind: "client"; sprite: EmittedSprite; symbolOwners: Array<[string, string]> }
  | { kind: "server-standalone"; sprite: EmittedSprite }
  | { kind: "server-reuses-client"; client: ClientBuildRecord }
  | { kind: "server-extends-client"; client: ClientBuildRecord; sprite: EmittedSprite }
)

function planSprite(
  isServer: boolean,
  icons: Array<[string, string]>,
  client: ClientBuildRecord | null,
  covered: Set<string>,
): BuildMode {
  if (!isServer) return { kind: "client", icons }
  if (!client) return { kind: "server-standalone", icons }

  let extra = icons.filter(([symbolId]) => !covered.has(symbolId))
  if (extra.length === 0) return { kind: "server-reuses-client", client }

  return { kind: "server-extends-client", client, icons: extra }
}

type EnvironmentLike =
  | {
      name: string
      config: { consumer?: string; build: { outDir: string } }
    }
  | undefined

export function createSvgSpritePlugin(configOptions?: Config): Array<Plugin> {
  let logger = createLogger(configOptions?.logging ? "info" : undefined)
  return [
    {
      name: `${PLUGIN_NAME}:deprecation`,
      buildStart() {
        logger.warnOnce(
          `createSvgSpritePlugin has been renamed to svgSprite, please update your imports as this will be removed in a future release.`,
        )
      },
    },
    ...svgSprite(configOptions),
  ]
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
  if (typeof value !== "object" || value === null) return false
  return (
    "root" in value &&
    typeof value.root === "string" &&
    "outDir" in value &&
    typeof value.outDir === "string" &&
    "spriteFileName" in value &&
    typeof value.spriteFileName === "string" &&
    "symbolIds" in value &&
    Array.isArray(value.symbolIds) &&
    value.symbolIds.every((symbolId) => typeof symbolId === "string") &&
    (!("symbolOwners" in value) ||
      (Array.isArray(value.symbolOwners) &&
        value.symbolOwners.every(
          (entry) =>
            Array.isArray(entry) &&
            entry.length === 2 &&
            entry.every((part) => typeof part === "string"),
        )))
  )
}
/* oxlint-enable anti-slop/no-unknown-parameters, anti-slop/no-runtime-typeof */

function symbolIdsInSprite(sprite: string) {
  let ids = new Set<string>()
  try {
    svgo.optimize(sprite, {
      plugins: [
        {
          name: "collectSymbolIds",
          fn: () => ({
            element: {
              enter(node) {
                if (node.name === "symbol" && node.attributes.id) ids.add(node.attributes.id)
              },
            },
          }),
        },
      ],
    })
  } catch {
    // A malformed sprite cannot supply any reusable symbols.
    ids.clear()
  }
  return ids
}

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

export function svgSprite(configOptions?: Config): Array<Plugin> {
  let config: ResolvedConfig
  let options: Required<Config> = {
    spriteOutputName: "sprite.svg",
    symbolId: "icon-[name]-[hash]",
    logging: false,
    svgstoreOptions: {},
    ...configOptions,
  }

  let logger = createLogger(options.logging ? "info" : undefined)

  if (options.logging) {
    logger.warnOnce(
      `[${PLUGIN_NAME}]: the \`logging\` has been deprecated and will be removed in a future release. Please use Vite's built-in logLevel instead.`,
    )
  }

  let svgstoreOptions: SVGStoreOptions = {
    renameDefs: true,
    copyAttrs: DEFAULT_COPY_ATTRS,
    ...options.svgstoreOptions,
  }

  // Every icon and its original owner seen so far by the dev server.
  let icons = new Map<string, string>()
  let devSymbolOwners = new Map<string, string>()
  // state handed from generateBundle to writeBundle, keyed by outDir
  let builds = new Map<string, BuildState>()

  function spriteAssetUrl(base: string, fileName: string) {
    return `${base}${fileName.replace(/^\//, "")}`
  }

  function getSpriteUrlPlaceholder() {
    let base = config.command === "build" ? config.base : "/"
    return spriteAssetUrl(base, `${config.build.assetsDir}/${options.spriteOutputName}`)
  }

  function getBuildTarget(environment: EnvironmentLike) {
    return {
      isServer: environment ? environment.config.consumer === "server" : Boolean(config.build.ssr),
      outDir: path.resolve(config.root, (environment?.config ?? config).build.outDir),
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
      record = await fse.readJson(recordPath)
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

    // only use a record from a client build of this project whose output is
    // still there
    if (record.root !== config.root) return null
    let clientSprite = path.join(record.outDir, record.spriteFileName)
    let spriteStat = await fse.stat(clientSprite).catch(() => null)
    if (!spriteStat) return null
    if (!spriteStat.isFile()) {
      config.logger.warn(
        `[${PLUGIN_NAME}] ignoring invalid ${recordPath}: expected a regular file at ${clientSprite}`,
      )
      return null
    }

    let sprite: string
    try {
      sprite = await fse.readFile(clientSprite, "utf8")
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

  async function readIcon(id: string): Promise<SpriteIcon> {
    let content = await fse.readFile(id, "utf-8")
    let replaced = new Set<string>()
    let symbolId = options.symbolId.replace(/\[(?:name|hash)\]/g, (token) => {
      if (replaced.has(token)) return token
      replaced.add(token)
      return token === "[name]"
        ? path.basename(id, ".svg")
        : createHash("sha512").update(id).digest("hex")
    })
    return { symbolId, content }
  }

  function renderSprite(entries: Iterable<[string, string]>) {
    let store = svgstore(svgstoreOptions)
    let sorted = Array.from(entries).sort((a, b) => a[0].localeCompare(b[0]))

    for (let [id, content] of sorted) {
      store.add(id, content)
    }

    let optimized = svgo.optimize(store.toString(), {
      plugins: [
        {
          name: "preset-default",
          params: {
            overrides: {
              removeHiddenElems: false,
              removeUselessDefs: false,
              cleanupIds: false,
            },
          },
        },
      ],
    })

    return optimized.data
  }

  /**
   * Replaces the sprite url placeholder (with or without a `#symbolId`) with
   * the file name returned by `resolveFileName`.
   */
  function createSpriteUrlRewriter(
    knownIds: Set<string>,
    resolveFileName: (symbolId: string | undefined) => string,
    relative: boolean,
  ) {
    let placeholder = getSpriteUrlPlaceholder().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    let spriteUrl = new RegExp(`${placeholder}(?:${symbolMarker}([\\w-]*)~(?=#))?`, "g")
    let base = config.base === "./" ? "/" : config.base
    let knownIdLengths = Array.from(new Set(Array.from(knownIds, (id) => id.length))).sort(
      (a, b) => b - a,
    )

    // The SSR marker identifies generated imports even if the bundler changes the
    // fragment's JS escaping. The fragment is kept verbatim in the output code.
    return (content: string, chunkFileName: string) =>
      content.replaceAll(spriteUrl, (url: string, encodedId: string | undefined, index: number) => {
        let symbolId =
          encodedId === undefined
            ? readSymbolId(content, index + url.length, knownIds, knownIdLengths)
            : Buffer.from(encodedId, "base64url").toString("utf16le")
        let fileName = resolveFileName(symbolId)
        if (relative) return path.posix.relative(path.posix.dirname(chunkFileName), fileName)
        return spriteAssetUrl(base, fileName)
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
            // The actual file name is only known in generateBundle. Keep the path in a
            // variable so Vite leaves it for our chunk-relative rewrite.
            return js`const spritePath = ${spritePath}; export default new URL(spritePath, import.meta.url).href;`
          }
          return js`export default ${spritePath}`
        }
      },

      configResolved(resolvedConfig) {
        config = resolvedConfig
      },

      async buildStart() {
        if (config.command !== "build") return
        // a new client build replaces whatever an earlier one recorded
        if (!getBuildTarget(this.environment).isServer) {
          await fse.remove(getClientBuildRecordPath())
        }
      },

      async transform(_code, id) {
        if (svgRegex.test(id)) {
          let icon = await readIcon(id)
          let spriteUrl = getSpriteUrlPlaceholder()
          if (config.command === "serve") {
            let owner = devSymbolOwners.get(icon.symbolId)
            if (owner === undefined) devSymbolOwners.set(icon.symbolId, id)
            else if (owner !== id) this.warn(duplicateSymbolWarning(icon.symbolId, id, owner))
            icons.set(icon.symbolId, icon.content)
          } else if (getBuildTarget(this.environment).isServer) {
            spriteUrl += `${symbolMarker}${Buffer.from(icon.symbolId, "utf16le").toString("base64url")}~`
          }

          let fragment = `#${icon.symbolId}`
          let code = usesRelativeSpriteUrl(this.environment)
            ? js`import spriteUrl from ${JSON.stringify(virtualModuleId)}; export default spriteUrl + ${JSON.stringify(fragment)};`
            : js`export default ${JSON.stringify(spriteUrl + fragment)};`

          return {
            code,
            map: { mappings: "" },
            meta: { [PLUGIN_NAME]: icon },
          }
        }
      },

      async generateBundle(_, bundle) {
        let { isServer, outDir } = getBuildTarget(this.environment)

        let buildIcons = new Map<string, { moduleId: string; content: string }>()
        // The current module graph includes imports used only to register
        // icons, even when tree shaking removes them from the output chunks.
        for (let moduleId of this.getModuleIds()) {
          if (!svgRegex.test(moduleId)) continue
          let icon: SpriteIcon | undefined = this.getModuleInfo(moduleId)?.meta[PLUGIN_NAME]
          if (!icon) continue
          let owner = buildIcons.get(icon.symbolId)?.moduleId
          if (owner !== undefined) this.warn(duplicateSymbolWarning(icon.symbolId, moduleId, owner))
          buildIcons.set(icon.symbolId, { moduleId, content: icon.content })
        }

        // The client is built before the server, so its sprite can't contain
        // icons that are only imported by server code (e.g. in a loader). A
        // server build points at the client sprite for the icons it has and
        // emits a second sprite with the rest, which is copied into the
        // client build in writeBundle.
        let client = isServer ? await readClientBuildRecord() : null
        let covered = new Set(client?.symbolIds)
        let clientOwners = new Map(client?.symbolOwners)
        for (let [symbolId, { moduleId }] of buildIcons) {
          let owner = clientOwners.get(symbolId)
          if (covered.has(symbolId) && owner !== undefined && owner !== moduleId) {
            this.warn(duplicateSymbolWarning(symbolId, moduleId, owner))
            covered.delete(symbolId)
          }
        }
        let entries = Array.from(buildIcons, ([id, icon]): [string, string] => [id, icon.content])
        let plan = planSprite(isServer, entries, client, covered)
        let knownIds = new Set(buildIcons.keys())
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
            rewrites: new Map(),
          }
        } else {
          let referenceId = this.emitFile({
            type: "asset",
            source: renderSprite(plan.icons),
            name: options.spriteOutputName,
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
              rewrites: new Map(),
            }
          } else if (plan.kind === "client") {
            state = {
              kind: "client",
              sprite,
              symbolOwners: Array.from(buildIcons, ([id, icon]) => [id, icon.moduleId]),
              rewrite: createSpriteUrlRewriter(knownIds, () => fileName, relative),
              rewrites: new Map(),
            }
          } else {
            state = {
              kind: "server-standalone",
              sprite,
              rewrite: createSpriteUrlRewriter(knownIds, () => fileName, relative),
              rewrites: new Map(),
            }
          }
        }

        for (let chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue
          let content = state.rewrite(chunk.code, chunk.fileName)
          if (content === chunk.code) continue
          state.rewrites.set(chunk.fileName, content)
          this.debug(`found sprite url in ${chunk.fileName}`)
        }

        builds.set(outDir, state)
      },

      async writeBundle() {
        let { outDir } = getBuildTarget(this.environment)
        let build = builds.get(outDir)
        if (!build) {
          this.warn(`no sprite found for ${outDir}, skipping`)
          return
        }
        builds.delete(outDir)

        // compare what was written with what generateBundle saw before
        // replacing the sprite url, so changes made by other plugins in
        // between aren't overwritten
        for (let [fileName, content] of build.rewrites) {
          let filePath = path.join(outDir, fileName)
          let written = await fse.readFile(filePath, "utf-8")

          if (build.rewrite(written, fileName) !== content) {
            this.error(`${filePath} changed after the sprite url was found, not replacing it`)
          }

          await fse.outputFile(filePath, content)
          this.debug(`replaced sprite url in ${filePath}`)
        }

        if (build.kind === "client") {
          let record: ClientBuildRecord = {
            root: config.root,
            outDir,
            spriteFileName: build.sprite.fileName,
            symbolIds: build.symbolOwners.map(([id]) => id),
            symbolOwners: build.symbolOwners,
          }
          await fse.outputJson(getClientBuildRecordPath(), record)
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
          let buffer = await fse.readFile(source)
          let sourceBytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
          let existing = await fse.readFile(target).catch(() => null)
          if (!existing?.equals(sourceBytes)) {
            let temp = `${target}.${randomUUID()}.tmp`
            try {
              await fse.copy(source, temp)
              // not fse.move, which deletes the target before replacing it
              await fse.rename(temp, target)
              this.debug(`copied ${build.sprite.fileName} to the client build`)
            } catch (error) {
              // Windows can refuse to replace a file another build just put
              // there. Keep it when it is the sprite we emitted.
              let published = await fse.readFile(target).catch(() => null)
              if (!published?.equals(sourceBytes)) throw error
            } finally {
              await fse.remove(temp)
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
        server.middlewares.use(async (req, res, next) => {
          if (req.url === getSpriteUrlPlaceholder()) {
            res.setHeader("Content-Type", "image/svg+xml")
            return res.end(renderSprite(icons))
          }

          return next()
        })
      },
    },
  ]
}

import { createHash, randomUUID } from "node:crypto"
import * as fs from "node:fs/promises"
import path from "node:path"

import * as csstree from "css-tree"
import * as svgo from "svgo"
import type { Options as SVGStoreOptions } from "svgstore"
import svgstore from "svgstore"
import type { Plugin, ResolvedConfig } from "vite"
import { createLogger, normalizePath } from "vite"

import { fileOps } from "./file-ops.ts"
import { relativePosixPath, symbolDigest, uniqueHashPrefix } from "./symbol-id.ts"

const svgRegex = /\.svg$/
const PLUGIN_NAME = "@mcansh/vite-plugin-svg-sprite"

const virtualModuleId = `virtual:${PLUGIN_NAME}`
const resolvedVirtualModuleId = "\0" + virtualModuleId
const iconUrlPlaceholder = /__VITE_SVG_SPRITE_([a-f0-9]{128})__/g

const js = String.raw

async function outputFile(file: string, content: string) {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, content)
}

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
  /** output file name -> content with the sprite url replaced */
  rewrites: Map<string, string>
} & (
  | { kind: "client"; sprite: EmittedSprite; symbolIdsByPath: Map<string, string> }
  | { kind: "server-standalone"; sprite: EmittedSprite }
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
    (!("symbolIdsByPath" in value) ||
      (typeof value.symbolIdsByPath === "object" &&
        value.symbolIdsByPath !== null &&
        !Array.isArray(value.symbolIdsByPath) &&
        Object.values(value.symbolIdsByPath).every((symbolId) => typeof symbolId === "string")))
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

/**
 * Spells out every character other than an ASCII letter, digit or `-` as `_<hex code point>_`, and
 * with `start` a first character that can't start an id. `_` only ever starts one of those, so
 * `__` can join two encoded names without two different pairs giving the same result.
 */
function encodeName(name: string, start = false) {
  return name.replace(
    start ? /^[^A-Za-z]|[^A-Za-z0-9-]/gu : /[^A-Za-z0-9-]/gu,
    (character) => `_${character.codePointAt(0)?.toString(16)}_`,
  )
}

// attributes that hold a space separated list of ids
const idListAttributes = new Set([
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
])

// `url(#id)`, with the whitespace and quotes CSS allows around the fragment
const fragmentUrl = /\burl\(\s*(?:(["'])#(.*?)\1|#([^\s"'()\\]*))\s*\)/giu

/**
 * Renames every id and class name in an icon to `<symbol id>__<name>`, both spelled out with
 * `encodeName`, along with the references to them (`href`, `url()` in attributes, `style` and
 * `<style>`, aria id lists, `begin` and `end`, and id, class and attribute selectors), so icons
 * can't use each other's.
 */
function prefixIds(symbolId: string, content: string) {
  let prefix = `${encodeName(symbolId, true)}__`
  let rename = (name: string) => prefix + encodeName(name)

  // `$=` and `*=` can match the middle of a name, which doesn't start with the prefix
  let renameSelectorValue = (matcher: string | null, value: string) =>
    value.replace(/\S+/g, (name, index: number) =>
      index === 0 && (matcher === "$=" || matcher === "*=") ? encodeName(name) : rename(name),
    )

  let renameStyle = (css: string) => {
    let ast = csstree.parse(css, { parseValue: true, parseCustomProperty: false })
    csstree.walk(ast, (node) => {
      if (node.type === "IdSelector" || node.type === "ClassSelector") {
        node.name = rename(node.name)
      } else if (
        node.type === "AttributeSelector" &&
        (node.name.name === "id" || node.name.name === "class") &&
        node.value
      ) {
        let value = node.value.type === "String" ? node.value.value : node.value.name
        node.value = { type: "String", value: renameSelectorValue(node.matcher, value) }
      } else if (node.type === "Url" && node.value.startsWith("#")) {
        node.value = `#${rename(node.value.slice(1))}`
      }
    })
    return csstree.generate(ast)
  }

  let renameAttribute = (name: string, value: string) => {
    if (name === "id") return value && rename(value)
    if (name === "class") return value.replace(/\S+/g, (className) => rename(className))
    if (name === "href" || name === "xlink:href") {
      return value.length > 1 && value.startsWith("#") ? `#${rename(value.slice(1))}` : value
    }
    if (idListAttributes.has(name)) return value.replace(/\S+/g, (id) => rename(id))
    if (name === "begin" || name === "end") {
      // `id.begin`, `id.end`, `id.click`... in a `;` separated list
      return value.replace(
        /(^|;)(\s*)([A-Za-z_]\w*)\.(?=[A-Za-z])/g,
        (_, separator: string, space: string, id: string) => `${separator}${space}${rename(id)}.`,
      )
    }
    return value.replace(fragmentUrl, (url, _quote, quoted?: string, unquoted?: string) => {
      let id = quoted ?? unquoted
      return id ? `url(#${rename(id)})` : url
    })
  }

  return svgo.optimize(content, {
    plugins: [
      {
        name: "prefixIconIds",
        fn: () => ({
          element: {
            enter(node) {
              if (node.name === "style") {
                for (let child of node.children) {
                  if (child.type === "text" || child.type === "cdata") {
                    child.value = renameStyle(child.value)
                  }
                }
              }
              for (let [name, value] of Object.entries(node.attributes)) {
                node.attributes[name] = renameAttribute(name, value)
              }
            },
          },
        }),
      },
    ],
  }).data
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
    copyAttrs: DEFAULT_COPY_ATTRS,
    ...options.svgstoreOptions,
    // renderSprite prefixes every id, renaming them again would break the references
    renameDefs: false,
  }

  // Every icon and its original owner seen so far by the dev server.
  // Content is keyed by file so a deleted file can leave the sprite.
  let devSymbolOwners = new Map<string, string>()
  let devIconsByPath = new Map<string, { digest: string; symbolId: string }>()
  let devIcons = new Map<string, { symbolId: string; content: string }>()
  let pendingDevReads = new Map<string, { count: number }>()
  let devSprite: { body: string; etag: string } | undefined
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

    // only use a record from a client build of this project whose output is
    // still there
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
    let pending = pendingDevReads.get(file) ?? { count: 0 }
    pendingDevReads.set(file, pending)
    pending.count++
    try {
      let content = await fileOps.readFile(id, "utf-8")
      let relativePath = relativePosixPath(config.root, id)
      let digest = symbolDigest(relativePath)
      let known = devIconsByPath.get(relativePath)
      if (!known) {
        let others = Array.from(devIconsByPath.values(), (entry) => entry.digest)
        known = { digest, symbolId: symbolIdFor(id, uniqueHashPrefix(digest, others)) }
        devIconsByPath.set(relativePath, known)
      }
      if (pendingDevReads.get(file) === pending) {
        // Move this file to the end so the last transform wins when IDs collide.
        devIcons.delete(file)
        devIcons.set(file, { symbolId: known.symbolId, content })
        devSprite = undefined
      }
      return { symbolId: known.symbolId, content }
    } finally {
      pending.count--
      if (pending.count === 0 && pendingDevReads.get(file) === pending) {
        pendingDevReads.delete(file)
      }
    }
  }

  function getDevSprite() {
    if (!devSprite) {
      let entries = new Map<string, string>()
      for (let icon of devIcons.values()) entries.set(icon.symbolId, icon.content)
      let body = renderSprite(entries)
      devSprite = {
        body,
        etag: `"${createHash("sha256").update(body).digest("hex")}"`,
      }
    }
    return devSprite
  }

  function renderSprite(entries: Iterable<[string, string]>) {
    let store = svgstore(svgstoreOptions)
    let sorted = Array.from(entries).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))

    for (let [id, content] of sorted) {
      store.add(id, prefixIds(id, content))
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
    let placeholder = getSpriteUrlPlaceholder()
    let base = config.base === "./" ? "/" : config.base
    let knownIdLengths = Array.from(new Set(Array.from(knownIds, (id) => id.length))).sort(
      (a, b) => b - a,
    )

    return (content: string, chunkFileName: string) =>
      content.replaceAll(placeholder, (url: string, index: number) => {
        let symbolId = readSymbolId(content, index + url.length, knownIds, knownIdLengths)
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
        let { isServer, write } = getBuildTarget(this.environment)
        if (!isServer && write) {
          await fs.rm(getClientBuildRecordPath(), { force: true })
        }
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

        let icon = await readDevIcon(id)
        let owner = devSymbolOwners.get(icon.symbolId)
        if (owner === undefined) devSymbolOwners.set(icon.symbolId, id)
        else if (owner !== id) this.warn(duplicateSymbolWarning(icon.symbolId, id, owner))
        let url = `${getSpriteUrlPlaceholder()}#${icon.symbolId}`
        return { code: js`export default ${JSON.stringify(url)};`, map: { mappings: "" } }
      },

      async generateBundle(_, bundle) {
        let { isServer, outDir, write } = getBuildTarget(this.environment)
        let collected: Array<SpriteIcon> = []
        // Include imports used only to register icons, even if tree shaking removes their code.
        for (let moduleId of this.getModuleIds()) {
          if (!svgRegex.test(moduleId)) continue
          let icon: SpriteIcon | undefined = this.getModuleInfo(moduleId)?.meta[PLUGIN_NAME]
          if (icon) collected.push(icon)
        }

        let client = isServer ? await readClientBuildRecord() : null
        let clientIds = new Set(client?.symbolIds)
        let clientIdsByPath = new Map(Object.entries(client?.symbolIdsByPath ?? {}))
        let clientOwners = new Map(Array.from(clientIdsByPath, ([file, id]) => [id, file]))
        let digests = collected.map((icon) => icon.digest)
        let spriteIcons = new Map<string, { relativePath: string; content: string }>()
        let resolvedIcons = collected.map((icon) => {
          let clientId = clientIdsByPath.get(icon.relativePath)
          if (clientId !== undefined && clientIds.has(clientId)) {
            return { digest: icon.digest, symbolId: clientId, inClient: true }
          }
          let symbolId = symbolIdFor(icon.relativePath, uniqueHashPrefix(icon.digest, digests))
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
              symbolIdsByPath: new Map(
                Array.from(spriteIcons, ([id, icon]) => [icon.relativePath, id]),
              ),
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

        let base = config.base === "./" ? "/" : config.base
        let defaultFileName =
          "sprite" in state ? state.sprite.fileName : state.client.spriteFileName
        let iconUrls = new Map<string, string>()
        for (let { digest, symbolId, inClient } of resolvedIcons) {
          let fragment = `#${symbolId}`
          let fileName = inClient && client ? client.spriteFileName : defaultFileName
          let url = relative ? fragment : spriteAssetUrl(base, fileName) + fragment
          // The bundler may place the marker inside any JavaScript string delimiter.
          let escapedUrl = JSON.stringify(url)
            .slice(1, -1)
            .replace(
              /['`\u007f-\uffff]|\$(?=\{)/g,
              (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
            )
          iconUrls.set(digest, escapedUrl)
        }
        let rewriteSpriteUrl = state.rewrite
        state.rewrite = (content, chunkFileName) =>
          rewriteSpriteUrl(content, chunkFileName).replace(
            iconUrlPlaceholder,
            (marker: string, digest: string) => iconUrls.get(digest) ?? marker,
          )

        for (let chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue
          let content = state.rewrite(chunk.code, chunk.fileName)
          if (content === chunk.code) continue
          if (write) state.rewrites.set(chunk.fileName, content)
          else chunk.code = content
          this.debug(`found sprite url in ${chunk.fileName}`)
        }

        if (write) builds.set(outDir, state)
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
          let written = await fs.readFile(filePath, "utf-8")

          if (build.rewrite(written, fileName) !== content) {
            this.error(`${filePath} changed after the sprite url was found, not replacing it`)
          }

          await outputFile(filePath, content)
          this.debug(`replaced sprite url in ${filePath}`)
        }

        if (build.kind === "client") {
          let record: ClientBuildRecord = {
            root: config.root,
            outDir,
            spriteFileName: build.sprite.fileName,
            symbolIds: Array.from(new Set(build.symbolIdsByPath.values())),
            symbolIdsByPath: Object.fromEntries(build.symbolIdsByPath),
          }
          await outputFile(getClientBuildRecordPath(), `${JSON.stringify(record)}\n`)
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
              // not fse.move, which deletes the target before replacing it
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
          if (devIcons.delete(key)) devSprite = undefined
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

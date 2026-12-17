import { existsSync } from "node:fs"
import * as fsp from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import type { SpriteOptions } from "@mcansh/svg-sprite-assembler"
import { renderSprite } from "@mcansh/svg-sprite-assembler"
import { init, parse } from "es-module-lexer"
import { optimize } from "svgo"
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite"
import { normalizePath } from "vite"

import { DEFAULT_COPY_ATTRS } from "./default-copy-attrs.ts"
import { fileOps } from "./file-ops.ts"
import { runtimeSource } from "./runtime-source.ts"
import type { InlineSpriteManifest } from "./sprite-html.ts"
import { relativePosixPath, symbolDigest } from "./symbol-id.ts"

const svgFile = /\.svg$/
const PLUGIN_NAME = "@mcansh/vite-plugin-inline-svg-sprite"
const RUNTIME_ID = "virtual:@mcansh/vite-plugin-inline-svg-sprite/runtime"
const SSR_ID = "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr"
const RESOLVED_RUNTIME = `\0${RUNTIME_ID}`
const RESOLVED_SSR = `\0${SSR_ID}`
const MANIFEST_KEY = "__viteInlineSvgSpriteManifests"
const MANIFEST_TOKEN = "__INLINE_SVG_MANIFEST__"
const HASH_LENGTH = 16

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

function escapeStringContent(value: string) {
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(
      /['`\u007f-\uffff]|\$(?=\{)/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    )
}

function isSvgModule(id: string) {
  return svgFile.test(id) && !/[?#]/.test(id)
}

function moduleKey(root: string, id: string) {
  let value = id.startsWith("\0") ? id.slice(1) : id

  if (value.startsWith("virtual:")) return value

  let separator = value.search(/[?#]/)
  let file = separator === -1 ? value : value.slice(0, separator)
  let suffix = separator === -1 ? "" : value.slice(separator)

  return (path.isAbsolute(file) ? relativePosixPath(root, file) : normalizePath(file)) + suffix
}

function duplicateSymbolWarning(symbolId: string, id: string, owner: string) {
  return `[${PLUGIN_NAME}] duplicate symbol id "${symbolId}" for ${id} and ${owner}`
}

function renderSymbol(id: string, content: string, options: SpriteOptions) {
  let sprite = renderSprite([[id, content]], options)

  return optimize(sprite, {
    plugins: [
      {
        name: "extractTopLevelSymbol",
        fn(root) {
          let svg = root.children.find((node) => node.type === "element" && node.name === "svg")
          root.children =
            svg?.type === "element"
              ? svg.children.filter((node) => node.type === "element" && node.name === "symbol")
              : []
        },
      },
    ],
  }).data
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
    `  import.meta.hot.accept();`,
    `  import.meta.hot.dispose((data) => { data.seen = true });`,
    `}`,
    `ensureSymbols([{ id: symbolId, markup }]);`,
  ].join("\n")
}

function ssrModule(root: string, bakeManifest: boolean) {
  let read = bakeManifest
    ? "  let manifest = baked;"
    : [
        `  let registries = globalThis[${JSON.stringify(MANIFEST_KEY)}];`,
        "  let live = registries && registries.get(spriteRoot);",
        '  let manifest = typeof live === "function" ? live() : null;',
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

  if (
    typeof svgstoreOptions.svgAttrs === "object" &&
    Object.keys(svgstoreOptions.svgAttrs).length
  ) {
    throw new Error(`[${PLUGIN_NAME}] svgAttrs cannot be applied to independently loaded symbols`)
  }

  if (
    typeof svgstoreOptions.symbolAttrs === "object" &&
    svgstoreOptions.symbolAttrs.id !== undefined
  ) {
    throw new Error(`[${PLUGIN_NAME}] set the symbolId option instead of symbolAttrs.id`)
  }

  let devSymbolOwners = new Map<string, string>()
  let devIcons = new Map<string, DevIcon>()
  let devSymbols = new Map<string, DevIcon>()
  let devModuleSymbols = new Map<string, string>()
  let devImports = new Map<string, string[]>()
  let pendingDevReads = new Map<string, { active: number; started: number; published: number }>()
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
      [MANIFEST_KEY]?: Map<string, () => InlineSpriteManifest>
    }

    let registries = holder[MANIFEST_KEY] ?? new Map()
    holder[MANIFEST_KEY] = registries
    registries.set(config.root, () => ({
      symbols: Object.fromEntries(Array.from(devSymbols, ([id, icon]) => [id, icon.markup])),
      moduleSymbols: Object.fromEntries(devModuleSymbols),
      staticImports: Object.fromEntries(devImports),
    }))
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
              markup: renderSymbol(symbolId, content, svgstoreOptions),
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

      return
    }

    let resolvedKeys: string[] = []

    for (let specifier of specifiers) {
      let resolved = await resolve(specifier, id)

      if (!resolved || resolved.external === true) continue
      resolvedKeys.push(moduleKey(config.root, resolved.id))
    }

    devImports.set(key, resolvedKeys)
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

        if (id !== RESOLVED_SSR) return

        if (this.environment.config.consumer !== "server") {
          return 'export function renderInlineSprite() { return ""; }'
        }

        return ssrModule(config.root, config.command === "build")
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
        if (!isSvgModule(id)) return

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
        else if (owner !== id) this.warn(duplicateSymbolWarning(symbolId, id, owner))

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
        let moduleSymbols = new Map<string, string>()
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
          moduleSymbols.set(icon.relativePath, symbolId)
        }

        let markupById = new Map<string, string>()

        for (let [id, content] of entries) {
          markupById.set(id, renderSymbol(id, content, svgstoreOptions))
        }

        let replacements = new Map<string, string>()

        for (let icon of collected) {
          let symbolId = moduleSymbols.get(icon.relativePath)

          if (!symbolId) continue
          replacements.set(idToken(icon.digest), symbolId)
          replacements.set(hrefToken(icon.digest), `#${symbolId}`)
          replacements.set(markupToken(icon.digest), markupById.get(symbolId) ?? "")
        }

        if (this.environment.config.consumer !== "server") {
          builds.set(output, { replacements })

          return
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

        builds.set(output, {
          replacements,
          manifest: {
            symbols: Object.fromEntries(markupById),
            moduleSymbols: Object.fromEntries(moduleSymbols),
            staticImports: Object.fromEntries(staticImports),
          },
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
        if (this.environment.config.consumer !== "server" || isSvgModule(id)) return
        await rememberStaticImports(
          (specifier, importer) => this.resolve(specifier, importer),
          code,
          id,
        )
      },
    },
  ]
}

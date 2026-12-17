export const INLINE_SPRITE_ID = "inline-svg-sprite"

export const INLINE_SPRITE_STYLE = "position:absolute;width:0;height:0;overflow:hidden"

export const SVG_NS = "http://www.w3.org/2000/svg"

export const XLINK_NS = "http://www.w3.org/1999/xlink"

export type SymbolRecord = {
  id: string
  markup: string
}

export type InlineSpriteManifest = {
  symbols: Readonly<Record<string, string>>
  moduleSymbols: Readonly<Record<string, string>>
  staticImports: Readonly<Record<string, readonly string[]>>
}

export function normalizeRouteId(id: string) {
  let value = id.split("?")[0]?.split("#")[0] ?? id

  if (value.startsWith("file://")) {
    value = decodeURIComponent(value.slice("file://".length))
  }

  return value.replaceAll("\\", "/")
}

export function moduleMatches(key: string, requested: string) {
  if (key === requested) return true

  if (key.endsWith("/" + requested)) return true

  if (requested.endsWith("/" + key)) return true

  return false
}

function manifestKeys(manifest: InlineSpriteManifest) {
  return new Set([...Object.keys(manifest.staticImports), ...Object.keys(manifest.moduleSymbols)])
}

export function symbolsForModules(manifest: InlineSpriteManifest, moduleIds: readonly string[]) {
  let requested = moduleIds.map(normalizeRouteId)
  let roots: string[] = []

  for (let id of requested) {
    for (let key of manifestKeys(manifest)) {
      if (moduleMatches(key, id)) roots.push(key)
    }
  }

  let seen = new Set<string>()
  let symbolIds = new Set<string>()
  let stack = roots

  while (stack.length > 0) {
    let current = stack.pop()

    if (current === undefined || seen.has(current)) continue
    seen.add(current)

    let symbolId = manifest.moduleSymbols[current]

    if (symbolId !== undefined) symbolIds.add(symbolId)

    let imports = manifest.staticImports[current] ?? []

    for (let child of imports) stack.push(child)
  }

  let symbols: SymbolRecord[] = []

  for (let id of [...symbolIds].sort()) {
    let markup = manifest.symbols[id]

    if (markup !== undefined) symbols.push({ id, markup })
  }

  return symbols
}

export function renderInlineSpriteHtml(symbols: readonly SymbolRecord[]) {
  let unique = new Map<string, string>()

  for (let symbol of symbols) {
    if (!unique.has(symbol.id)) unique.set(symbol.id, symbol.markup)
  }

  if (unique.size === 0) return ""

  let body = [...unique.entries()]
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([, markup]) => markup)
    .join("")

  return `<svg id="${INLINE_SPRITE_ID}" xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" aria-hidden="true" focusable="false" style="${INLINE_SPRITE_STYLE}">${body}</svg>`
}

export function renderInlineSpriteFromManifest(
  manifest: InlineSpriteManifest,
  moduleIds: readonly string[],
) {
  return renderInlineSpriteHtml(symbolsForModules(manifest, moduleIds))
}

function decodeXml(value: string) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
}

function symbolIdFromMarkup(markup: string) {
  let open = markup.indexOf(">")
  let head = open === -1 ? markup : markup.slice(0, open)
  let match = /\sid="([^"]*)"/.exec(head)

  return match?.[1] === undefined ? undefined : decodeXml(match[1])
}

export function extractSymbols(sprite: string) {
  let symbols = new Map<string, string>()
  let cursor = 0

  while (cursor < sprite.length) {
    let start = sprite.indexOf("<symbol", cursor)

    if (start === -1) break

    let quote: string | undefined
    let end = sprite.length

    for (let index = start; index < sprite.length; index++) {
      let char = sprite[index]

      if (quote) {
        if (char === quote) quote = undefined
        continue
      }

      if (char === '"' || char === "'") {
        quote = char
        continue
      }

      if (sprite.startsWith("</symbol>", index)) {
        end = index + "</symbol>".length
        break
      }
    }

    let markup = sprite.slice(start, end)
    let id = symbolIdFromMarkup(markup)

    if (id) symbols.set(id, markup)
    cursor = end
  }

  return symbols
}

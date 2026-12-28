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

function normalizeRouteId(value: string) {
  if (value.startsWith("file://")) {
    let url = new URL(value)
    value =
      decodeURIComponent(url.pathname).replace(/^\/(?=[A-Za-z]:\/)/, "") + url.search + url.hash
  }

  return value.replaceAll("\\", "/").replace(/^\.\//, "")
}

function matchRoute(manifest: InlineSpriteManifest, id: string) {
  let hasModule = (key: string) =>
    Object.hasOwn(manifest.staticImports, key) || Object.hasOwn(manifest.moduleSymbols, key)

  if (hasModule(id)) return id

  if (!/^(?:[A-Za-z]:)?\//.test(id)) return

  let pathname = id.split(/[?#]/, 1)[0] ?? id
  let match: string | undefined

  for (let slash = pathname.indexOf("/"); slash !== -1; slash = pathname.indexOf("/", slash + 1)) {
    let suffix = id.slice(slash + 1)

    if (!hasModule(suffix)) continue

    if (match !== undefined) return
    match = suffix
  }

  return match
}

export function symbolsForModules(manifest: InlineSpriteManifest, moduleIds: readonly string[]) {
  let stack: string[] = []

  for (let requested of moduleIds) {
    let id = matchRoute(manifest, normalizeRouteId(requested))

    if (id !== undefined) stack.push(id)
  }

  let seen = new Set<string>()
  let symbolIds = new Set<string>()

  while (stack.length > 0) {
    let current = stack.pop()

    if (current === undefined || seen.has(current)) continue
    seen.add(current)

    if (Object.hasOwn(manifest.moduleSymbols, current)) {
      let symbolId = manifest.moduleSymbols[current]

      if (symbolId !== undefined) symbolIds.add(symbolId)
    }

    if (Object.hasOwn(manifest.staticImports, current)) {
      for (let child of manifest.staticImports[current] ?? []) stack.push(child)
    }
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

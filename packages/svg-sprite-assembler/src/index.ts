import * as css from "css-tree"
import * as svgo from "svgo"

import type { AnimationNames } from "./sprite-animation.ts"
import {
  animationAliases,
  animationProperty,
  cssName,
  keyframeName,
  rewriteAnimation,
} from "./sprite-animation.ts"
import type { SpriteOptions } from "./sprite-options.ts"
import { applyStyleFallback, styleText } from "./sprite-style-fallback.ts"

export type { SpriteOptions } from "./sprite-options.ts"

const scopeAttribute = "data-vite-svg-sprite"
const originalAttributes = new Map([
  ["id", "data-vite-svg-id"],
  ["href", "data-vite-svg-href"],
  ["xlink:href", "data-vite-svg-xlink-href"],
  ["xlink|href", "data-vite-svg-xlink-href"],
])
const xmlns = "http://www.w3.org/2000/svg"
const xlink = "http://www.w3.org/1999/xlink"
const ariaReferences = new Set([
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
])
const fragmentAttributes = new Set([
  "clip-path",
  "color-profile",
  "cursor",
  "fill",
  "filter",
  "marker",
  "marker-end",
  "marker-mid",
  "marker-start",
  "mask",
  "stroke",
])

type Icon = AnimationNames & {
  ids: Map<string, string>
  scope: string
  presentationSelectors: Set<string>
  prefix?: (name: string) => string
}

function encodeName(name: string, start = false) {
  return name.replace(
    start ? /^[^A-Za-z]|[^A-Za-z0-9-]/gu : /[^A-Za-z0-9-]/gu,
    (character) => `_${character.codePointAt(0)?.toString(16)}_`,
  )
}

function prefixedName(symbolId: string, name: string) {
  return `${encodeName(symbolId, true)}__${encodeName(name)}`
}

function fragmentId(value: string, ids: Map<string, string>) {
  if (value.startsWith("#")) {
    let fragment = value.slice(1)
    let id = ids.get(fragment)
    if (id === undefined && fragment.includes("%")) {
      try {
        id = ids.get(decodeURIComponent(fragment))
      } catch {
        // A malformed percent escape is a literal part of the reference.
      }
    }
    if (id !== undefined) return "#" + id
  }
  return value
}

function scopeSelector(selector: css.Selector, scope: string) {
  let parsed = css.parse(`:where(${scope},${scope} *)`, { context: "selector" })
  if (parsed.type !== "Selector" || !parsed.children.first) return
  let before: css.ListItem<css.CssNode> | null = null
  selector.children.forEach((node, item) => {
    if (node.type === "Combinator") before = null
    if (node.type === "PseudoElementSelector") before ??= item
  })
  selector.children.insert(selector.children.createItem(parsed.children.first), before)
}

function layerNames(node: css.CssNode) {
  if (node.type !== "Atrule" || node.name.toLowerCase() !== "layer") return []
  let prelude = node.prelude
  let layers = prelude?.type === "AtrulePrelude" ? prelude.children.first : undefined
  if (layers?.type !== "LayerList") return []
  return [...layers.children].flatMap((layer) => (layer.type === "Layer" ? [layer.name] : []))
}

function orderLayerBlocks(ast: css.StyleSheet) {
  let rules = ast.children.toArray()
  for (let [index, rule] of rules.entries()) {
    if (rule.type !== "Atrule" || rule.block) continue
    let order = layerNames(rule)
    if (order.length < 2 || order.some((name) => name.includes("."))) continue

    let blocks: Array<{ rule: css.Atrule; position: number }> = []
    for (let following of rules.slice(index + 1)) {
      if (following.type !== "Atrule" || !following.block) break
      let [name] = layerNames(following)
      let position = name === undefined ? -1 : order.indexOf(name)
      if (position === -1) break
      blocks.push({ rule: following, position })
    }
    if (
      blocks.length < 2 ||
      blocks.some(({ rule }) =>
        css.find(rule, (node) => node.type === "Declaration" && node.important === true),
      )
    )
      continue

    // Chromium's SVG use clone can ignore layer order statements when applying these rules.
    rules.splice(
      index + 1,
      blocks.length,
      ...blocks.sort((a, b) => a.position - b.position).map(({ rule }) => rule),
    )
  }
  ast.children.fromArray(rules)
}

function rewriteCss(ast: css.CssNode, icon: Icon) {
  if (ast.type === "StyleSheet") orderLayerBlocks(ast)
  let scope = `[${scopeAttribute}=${css.string.encode(icon.scope)}]`
  css.walk(ast, function (node, item, list) {
    switch (node.type) {
      case "Rule": {
        if ((!this.atrule || !keyframeName(this.atrule)) && node.prelude?.type === "SelectorList") {
          for (let selector of node.prelude.children) {
            if (selector.type === "Selector") scopeSelector(selector, scope)
          }
        }
        break
      }
      case "Atrule": {
        let name = keyframeName(node)
        let renamed = name && icon.keyframes.get(cssName(name))
        if (name && renamed) {
          if (name.type === "String") name.value = renamed
          else name.name = renamed
        }
        break
      }
      case "Declaration": {
        if (!icon.keyframes.size) break
        let property = animationProperty(node.property)
        if (property) rewriteAnimation(node.value, icon, property)
        let alias = icon.animationVariables.get(css.ident.decode(node.property))
        if (alias && item && list) {
          // The original variable can still be used by non-animation declarations.
          let declaration = css.clone(node)
          if (declaration.type === "Declaration") {
            declaration.property = alias
            rewriteAnimation(declaration.value, icon)
            list.insertData(declaration, item)
          }
        }
        break
      }
      case "IdSelector": {
        let id = icon.ids.get(css.ident.decode(node.name))
        if (id !== undefined) node.name = css.ident.encode(id)
        break
      }
      case "ClassSelector": {
        if (icon.prefix) node.name = css.ident.encode(icon.prefix(css.ident.decode(node.name)))
        break
      }
      case "AttributeSelector": {
        let original = css.ident.decode(node.name.name)
        let name = originalAttributes.get(original)
        if (name) node.name.name = name
        else if (icon.presentationSelectors.has(original))
          node.name.name = `data-vite-svg-${original}`
        if (icon.prefix && original === "class" && node.value) {
          let raw =
            node.value.type === "String" ? node.value.value : css.ident.decode(node.value.name)
          let prefix = icon.prefix
          node.value = {
            type: "String",
            value: raw.replace(/\S+/g, (token, index: number) =>
              index === 0 && (node.matcher === "$=" || node.matcher === "*=")
                ? encodeName(token)
                : prefix(token),
            ),
          }
        }
        break
      }
      case "Layer":
        node.name = `${icon.scope}_${node.name}`
        break
      case "TypeSelector":
      case "PseudoClassSelector": {
        let replacement =
          node.type === "TypeSelector" && node.name === "svg"
            ? `:is(svg,symbol:where(${scope}))`
            : node.type === "PseudoClassSelector" && node.name.toLowerCase() === "root"
              ? scope
              : undefined
        if (replacement && item && list) {
          let parsed = css.parse(replacement, { context: "selector" })
          if (parsed.type === "Selector" && parsed.children.first) item.data = parsed.children.first
        }
        break
      }
      case "Url":
        node.value = fragmentId(node.value, icon.ids)
    }
  })
  return css.generate(ast)
}

function cleanIcon(root: svgo.XastRoot, options: SpriteOptions) {
  let cleanDefs = options.cleanDefs === true ? ["style"] : options.cleanDefs || []
  let cleanSymbols = options.cleanSymbols === true ? ["style"] : options.cleanSymbols || []

  function cleanChildren(parent: svgo.XastParent, inDefs: boolean) {
    for (let child of parent.children) {
      if (child.type !== "element") continue
      if (parent.type !== "root") {
        for (let name of inDefs ? cleanDefs : cleanSymbols) delete child.attributes[name]
      }
      cleanChildren(child, inDefs || child.name === "defs")
    }
  }
  if (cleanDefs.length || cleanSymbols.length) cleanChildren(root, false)
}

function setAttributes(target: Record<string, string>, option: SpriteOptions["symbolAttrs"]) {
  if (option === undefined || option === true || option === false) return
  for (let [name, value] of Object.entries(option)) {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Legacy attribute options accept function values.
    let attr = typeof value === "function" ? value(target[name]) : value
    if (attr === null) delete target[name]
    else if (attr !== undefined) target[name] = attr
  }
}

function createSymbol(source: svgo.XastElement, publicId: string, options: SpriteOptions) {
  let symbol: svgo.XastElement = {
    ...source,
    name: "symbol",
    attributes: { id: publicId },
  }
  let copyAttrs = Array.isArray(options.copyAttrs) ? options.copyAttrs : []
  let namespaces = Object.keys(source.attributes).filter((name) => name.startsWith("xmlns:"))
  for (let name of ["viewBox", "role", "style", ...ariaReferences, ...copyAttrs, ...namespaces]) {
    let value = source.attributes[name]
    if (name !== "id" && value !== undefined) symbol.attributes[name] = value
  }
  return symbol
}

function prepareIcon(
  symbol: svgo.XastElement,
  originalRootId: string | undefined,
  options: SpriteOptions,
  allocate: () => string,
  reserved: Set<string>,
) {
  let ids = new Map<string, string>()
  let keyframes = new Map<string, string>()
  let styles = new Map<svgo.XastElement, css.CssNode>()
  let inlineStyles = new Map<svgo.XastElement, css.CssNode>()
  let presentationSelectors = new Set<string>()
  let nodes: Array<{ element: svgo.XastElement; originalId: string | undefined }> = []
  let localIds = options.renameDefs !== false

  let symbolId = symbol.attributes.id
  if (originalRootId && symbolId !== undefined) ids.set(originalRootId, symbolId)
  let prefix =
    localIds && symbolId !== undefined ? (name: string) => prefixedName(symbolId, name) : undefined

  function claim(originalId: string) {
    if (!prefix) return allocate()
    let name = prefix(originalId)
    if (reserved.has(name)) return allocate()
    reserved.add(name)
    return name
  }

  function collect(node: svgo.XastElement, root = false) {
    let originalId = root ? originalRootId : node.attributes.id
    nodes.push({ element: node, originalId })
    if (originalId && !ids.has(originalId))
      ids.set(originalId, localIds ? claim(originalId) : originalId)

    if (node.name === "style" && (!node.attributes.type || node.attributes.type === "text/css")) {
      let ast = css.parse(styleText(node), { parseCustomProperty: true })
      styles.set(node, ast)
      css.walk(ast, (part) => {
        if (part.type === "Atrule") {
          let name = keyframeName(part)
          if (name) {
            let old = cssName(name)
            if (!keyframes.has(old)) keyframes.set(old, allocate())
          }
        } else if (part.type === "AttributeSelector") {
          let name = css.ident.decode(part.name.name)
          if (fragmentAttributes.has(name)) presentationSelectors.add(name)
        }
      })
    }
    if (node.attributes.style !== undefined) {
      inlineStyles.set(
        node,
        css.parse(node.attributes.style, {
          context: "declarationList",
          parseCustomProperty: true,
        }),
      )
    }
    for (let child of node.children) {
      if (child.type === "element") collect(child)
    }
  }

  collect(symbol, true)
  let icon: Icon = {
    ids,
    keyframes,
    presentationSelectors,
    prefix,
    scope: styles.size ? allocate() : "",
    animationVariables: keyframes.size
      ? animationAliases([...styles.values(), ...inlineStyles.values()], allocate)
      : new Map(),
  }
  if (icon.scope) symbol.attributes[scopeAttribute] = icon.scope

  for (let { element, originalId } of nodes) {
    if (originalId !== undefined) {
      if (element !== symbol) element.attributes.id = ids.get(originalId) ?? originalId
    }
    if (icon.scope && originalId !== undefined) element.attributes["data-vite-svg-id"] = originalId
    let ast = styles.get(element)
    if (ast) element.children = [{ type: "text", value: rewriteCss(ast, icon) }]

    for (let [name, value] of Object.entries(element.attributes)) {
      if (name === "class" && icon.prefix) {
        let prefix = icon.prefix
        element.attributes.class = value.replace(/\S+/g, (token) => prefix(token))
      }
      if (presentationSelectors.has(name)) element.attributes[`data-vite-svg-${name}`] = value
      if (name === "href" || name === "xlink:href") {
        let original = originalAttributes.get(name)
        if (icon.scope && original) element.attributes[original] = value
        element.attributes[name] = fragmentId(value, ids)
      } else if (ariaReferences.has(name)) {
        element.attributes[name] = value.replace(/\S+/g, (id) => ids.get(id) ?? id)
      } else if (name === "begin" || name === "end") {
        element.attributes[name] = value
          .split(";")
          .map((timing) =>
            timing.replace(
              /^(\s*)([^\s]+)\.(?=[A-Za-z_][\w-]*(?:\(\d+\))?\s*(?:[+-]|$))/,
              (match, space: string, id: string) => {
                let newId = ids.get(id.replace(/\\(.)/g, "$1"))
                return newId === undefined ? match : `${space}${newId}.`
              },
            ),
          )
          .join(";")
      } else if (
        element.attributes.attributeName &&
        ["from", "to", "by", "values"].includes(name)
      ) {
        let animated = element.attributes.attributeName
        if (animated === "href" || animated === "xlink:href" || fragmentAttributes.has(animated)) {
          element.attributes[name] = value
            .split(";")
            .map((part) => {
              let trimmed = part.trim()
              if (animated === "href" || animated === "xlink:href") {
                return part.replace(trimmed, () => fragmentId(trimmed, ids))
              }
              return /url\(/i.test(part)
                ? rewriteCss(css.parse(part, { context: "value" }), icon)
                : part
            })
            .join(";")
        }
      } else if (name === "style") {
        let inlineStyle = inlineStyles.get(element)
        if (inlineStyle) element.attributes.style = rewriteCss(inlineStyle, icon)
      } else if (fragmentAttributes.has(name) && /url\(/i.test(value)) {
        element.attributes[name] = rewriteCss(css.parse(value, { context: "value" }), icon)
      }
    }
  }
}

type PreparedIcon = {
  symbol: svgo.XastElement
  originalId: string | undefined
}

const preparedIcons = new WeakMap<SpriteRenderCache, Map<string, PreparedIcon>>()

export class SpriteRenderCache {
  #icons = new Map<string, PreparedIcon>()

  constructor() {
    preparedIcons.set(this, this.#icons)
  }
}

function prepareSpriteIcon(
  id: string,
  content: string,
  options: SpriteOptions,
): PreparedIcon | undefined {
  let prepared: PreparedIcon | undefined
  svgo.optimize(content, {
    plugins: [
      {
        name: "prepareStyles",
        fn(root, _, info) {
          cleanIcon(root, options)
          return applyStyleFallback(root, info)
        },
      },
      {
        name: "prepareSymbol",
        fn(root) {
          let source = root.children.find((node) => node.type === "element" && node.name === "svg")
          if (source?.type === "element") {
            prepared = {
              symbol: createSymbol(source, id, options),
              originalId: source.attributes.id,
            }
          }
        },
      },
    ],
  })
  return prepared
}

export function renderSprite(
  entries: Iterable<readonly [symbolId: string, source: string]>,
  options: SpriteOptions = {},
  cache?: SpriteRenderCache,
) {
  let sorted = Array.from(entries).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  let spriteAttributes = {
    xmlns,
    "xmlns:xlink": xlink,
  } satisfies Record<string, string>
  setAttributes(spriteAttributes, options.svgAttrs)
  spriteAttributes.xmlns ||= xmlns
  spriteAttributes["xmlns:xlink"] ||= xlink

  let store = cache && preparedIcons.get(cache)
  let used = new Set<string>()
  let icons: Array<{ symbol: svgo.XastElement; originalId: string | undefined }> = []
  for (let [id, content] of sorted) {
    let optionsKey = store
      ? JSON.stringify([options.cleanDefs, options.cleanSymbols, options.copyAttrs])
      : ""
    let key = store ? `${optionsKey}\0${id}\0${content}` : ""
    if (store) used.add(key)
    let prepared = store?.get(key)
    if (!prepared) {
      prepared = prepareSpriteIcon(id, content, options)
      if (prepared && store) store.set(key, prepared)
    }
    if (!prepared) continue
    let symbol = store ? structuredClone(prepared.symbol) : prepared.symbol
    setAttributes(symbol.attributes, options.symbolAttrs)
    icons.push({ symbol, originalId: prepared.originalId })
  }
  if (store) {
    for (let key of store.keys()) {
      if (!used.has(key)) store.delete(key)
    }
  }

  let reserved = new Set(sorted.map(([id]) => id))
  let rootAttributes = icons.map(({ symbol }) => symbol.attributes)
  rootAttributes.push(spriteAttributes)
  for (let attributes of rootAttributes) {
    let id = attributes.id
    if (id !== undefined) reserved.add(id)
  }
  let serial = 0
  function allocate() {
    let id = `_svg${serial++}`
    while (reserved.has(id)) id = `_svg${serial++}`
    return id
  }

  let symbols = icons.map(({ symbol, originalId }) => {
    prepareIcon(symbol, originalId, options, allocate, reserved)
    return symbol
  })

  // Keep unstyled icons together so SVGO can see shared definitions without selectors from styled icons.
  let unstyled = symbols.filter((symbol) => !(scopeAttribute in symbol.attributes))
  if (unstyled.length) {
    svgo.optimize("<svg/>", {
      plugins: [
        assembleSprite(spriteAttributes, unstyled),
        {
          name: "preset-default",
          params: {
            overrides: {
              removeHiddenElems: false,
              removeUselessDefs: false,
              cleanupIds: false,
              removeEmptyContainers: false,
              removeDesc: false,
            },
          },
        },
      ],
    })
  }

  return svgo.optimize("<svg/>", {
    plugins: [
      assembleSprite(spriteAttributes, symbols),
      "removeComments",
      "removeUnusedNS",
      "sortAttrs",
    ],
  }).data
}

function assembleSprite(attributes: Record<string, string>, symbols: svgo.XastElement[]) {
  return {
    name: "assembleSprite",
    fn(root: svgo.XastRoot) {
      let sprite = root.children.find((node) => node.type === "element")
      if (sprite) {
        sprite.attributes = { ...attributes }
        sprite.children = symbols
      }
    },
  }
}

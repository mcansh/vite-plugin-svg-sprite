import * as css from "css-tree"
import * as svgo from "svgo"

import type { SVGStoreOptions } from "./svgstore-options.ts"

const scopeAttribute = "data-vite-svg-sprite"
const originalIdAttribute = "data-vite-svg-id"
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

type Icon = {
  ids: Map<string, string>
  keyframes: Map<string, string>
  scope: string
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

function keyframeName(rule: css.Atrule) {
  if (
    rule.name.toLowerCase().replace(/^-webkit-/, "") === "keyframes" &&
    rule.prelude?.type === "AtrulePrelude"
  ) {
    let name = rule.prelude.children.first
    if (name?.type === "Identifier" || name?.type === "String") return name
  }
}

function cssName(node: css.Identifier | css.StringNode) {
  return node.type === "String" ? node.value : css.ident.decode(node.name)
}

function rewriteCss(ast: css.CssNode, icon: Icon) {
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
        let property = node.property.toLowerCase().replace(/^-webkit-/, "")
        if (icon.keyframes.size && (property === "animation" || property === "animation-name")) {
          let match = css.lexer.matchProperty(property, node.value)
          css.walk(node.value, (value) => {
            if (
              (value.type === "Identifier" || value.type === "String") &&
              match.isType(value, "keyframes-name")
            ) {
              let name = icon.keyframes.get(cssName(value))
              if (name && value.type === "Identifier") value.name = name
              if (name && value.type === "String") value.value = name
            }
          })
        }
        break
      }
      case "IdSelector": {
        let id = icon.ids.get(css.ident.decode(node.name))
        if (id !== undefined) node.name = css.ident.encode(id)
        break
      }
      case "AttributeSelector":
        if (css.ident.decode(node.name.name) === "id") node.name.name = originalIdAttribute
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

function styleText(node: svgo.XastElement) {
  return node.children
    .flatMap((child) => (child.type === "text" || child.type === "cdata" ? [child.value] : []))
    .join("")
}

const inlineStyles = svgo.builtinPlugins.find((plugin) => plugin.name === "inlineStyles")

function hasStaticStyles(root: svgo.XastRoot) {
  let styles = svgo.querySelectorAll(root, "style")
  return (
    styles.length > 0 &&
    styles.every(
      (node) =>
        node.type === "element" &&
        !css.find(
          css.parse(styleText(node)),
          (part) =>
            part.type === "Atrule" ||
            part.type === "PseudoClassSelector" ||
            part.type === "PseudoElementSelector" ||
            part.type === "NestingSelector" ||
            part.type === "Raw",
        ),
    )
  )
}

function cleanedAttributes(option: SVGStoreOptions["cleanDefs"]) {
  return option === true ? ["style"] : option || []
}

function setAttributes(target: Record<string, string>, option: SVGStoreOptions["symbolAttrs"]) {
  if (option === undefined || option === true || option === false) return
  for (let [name, value] of Object.entries(option)) {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Legacy attribute options accept function values.
    let attr = typeof value === "function" ? value(target[name]) : value
    if (attr === null) delete target[name]
    else if (attr !== undefined) target[name] = attr
  }
}

function createSymbol(source: svgo.XastElement, publicId: string, options: SVGStoreOptions) {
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
  setAttributes(symbol.attributes, options.symbolAttrs)
  return symbol
}

function prepareIcon(
  symbol: svgo.XastElement,
  originalRootId: string | undefined,
  options: SVGStoreOptions,
  allocate: () => string,
) {
  let definitions = cleanedAttributes(options.cleanDefs)
  let descendants = cleanedAttributes(options.cleanSymbols)
  let ids = new Map<string, string>()
  let keyframes = new Map<string, string>()
  let styles = new Map<svgo.XastElement, css.CssNode>()
  let nodes: Array<{ element: svgo.XastElement; originalId: string | undefined }> = []
  let localIds = options.renameDefs !== false

  let symbolId = symbol.attributes.id
  if (originalRootId && symbolId !== undefined) ids.set(originalRootId, symbolId)

  function collect(node: svgo.XastElement, inDefs: boolean, root = false) {
    if (!root) {
      for (let name of inDefs ? definitions : descendants) delete node.attributes[name]
    }
    let originalId = root ? originalRootId : node.attributes.id
    nodes.push({ element: node, originalId })
    if (originalId && !ids.has(originalId)) ids.set(originalId, localIds ? allocate() : originalId)

    if (node.name === "style" && (!node.attributes.type || node.attributes.type === "text/css")) {
      let ast = css.parse(styleText(node), { parseCustomProperty: true })
      styles.set(node, ast)
      css.walk(ast, {
        visit: "Atrule",
        enter(rule) {
          let name = keyframeName(rule)
          if (name) {
            let old = cssName(name)
            if (!keyframes.has(old)) keyframes.set(old, allocate())
          }
        },
      })
    }
    for (let child of node.children) {
      if (child.type === "element") collect(child, inDefs || node.name === "defs")
    }
  }

  collect(symbol, false, true)
  let icon: Icon = { ids, keyframes, scope: styles.size ? allocate() : "" }
  if (icon.scope) symbol.attributes[scopeAttribute] = icon.scope

  for (let { element, originalId } of nodes) {
    if (originalId !== undefined) {
      if (icon.scope) element.attributes[originalIdAttribute] = originalId
      if (element !== symbol) element.attributes.id = ids.get(originalId) ?? originalId
    }
    let ast = styles.get(element)
    if (ast) element.children = [{ type: "text", value: rewriteCss(ast, icon) }]

    for (let [name, value] of Object.entries(element.attributes)) {
      if (name === "href" || name === "xlink:href") {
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
      } else if (name === "style" || (fragmentAttributes.has(name) && /url\(/i.test(value))) {
        let ast = css.parse(value, {
          context: name === "style" ? "declarationList" : "value",
          parseCustomProperty: true,
        })
        element.attributes[name] = rewriteCss(ast, icon)
      }
    }
  }
}

export function renderSprite(entries: Iterable<[string, string]>, options: SVGStoreOptions) {
  let sorted = Array.from(entries).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  let spriteAttributes = {
    xmlns: "http://www.w3.org/2000/svg",
    "xmlns:xlink": "http://www.w3.org/1999/xlink",
  } satisfies Record<string, string>
  setAttributes(spriteAttributes, options.svgAttrs)

  let icons: Array<{ symbol: svgo.XastElement; originalId: string | undefined }> = []
  for (let [id, content] of sorted) {
    svgo.optimize(content, {
      plugins: [
        {
          name: "inlineStaticStyles",
          fn(root, _, info) {
            // Firefox and WebKit can ignore stylesheets in external <use> references.
            // Keep conditional styles in CSS so inlining cannot change their cascade.
            if (hasStaticStyles(root)) {
              return inlineStyles?.fn(
                root,
                {
                  onlyMatchedOnce: false,
                  removeMatchedSelectors: false,
                  useMqs: [""],
                },
                info,
              )
            }
          },
        },
        {
          name: "prepareSymbol",
          fn(root) {
            let source = root.children.find(
              (node) => node.type === "element" && node.name === "svg",
            )
            if (source?.type === "element") {
              icons.push({
                symbol: createSymbol(source, id, options),
                originalId: source.attributes.id,
              })
            }
          },
        },
      ],
    })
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
    prepareIcon(symbol, originalId, options, allocate)
    return symbol
  })

  // A structural optimization such as converting rects to paths can change which CSS rules match.
  let hasStyles = symbols.some((symbol) => scopeAttribute in symbol.attributes)
  let optimizeSprite: svgo.Config["plugins"] = hasStyles
    ? ["removeComments", "removeUnusedNS", "sortAttrs"]
    : [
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
      ]

  return svgo.optimize("<svg/>", {
    plugins: [
      {
        name: "assembleSprite",
        fn: (root) => {
          let sprite = root.children.find((node) => node.type === "element")
          if (sprite) {
            sprite.attributes = spriteAttributes
            sprite.children = symbols
          }
        },
      },
      ...optimizeSprite,
    ],
  }).data
}

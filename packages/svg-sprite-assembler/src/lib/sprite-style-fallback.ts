import * as css from "css-tree"
import * as svgo from "svgo"

export function styleText(node: svgo.XastElement) {
  return node.children
    .flatMap((child) => (child.type === "text" || child.type === "cdata" ? [child.value] : []))
    .join("")
}

function findInlineStyles() {
  return svgo.builtinPlugins.find((plugin) => plugin.name === "inlineStyles")
}

let inlineStyles: ReturnType<typeof findInlineStyles>

export function applyStyleFallback(root: svgo.XastRoot, info: svgo.PluginInfo) {
  let restore = new Map<svgo.XastElement, svgo.XastChild[]>()
  let allStatic = true
  let selectedAttributes = new Set<string>()

  for (let node of svgo.querySelectorAll(root, "style")) {
    if (node.type !== "element" || (node.attributes.type && node.attributes.type !== "text/css")) {
      continue
    }

    let ast = css.parse(styleText(node))

    if (ast.type !== "StyleSheet") continue
    css.walk(ast, {
      visit: "AttributeSelector",
      enter({ name }) {
        selectedAttributes.add(css.ident.decode(name.name))
      },
    })

    let unconditional = ast.children.filter(
      (rule): rule is css.Rule =>
        rule.type === "Rule" &&
        !css.find(
          rule,
          (part) =>
            (part.type === "Rule" && part !== rule) ||
            part.type === "Atrule" ||
            part.type === "PseudoClassSelector" ||
            part.type === "PseudoElementSelector" ||
            part.type === "NestingSelector" ||
            part.type === "Raw",
        ),
    )

    let media = node.attributes.media

    if (media && media.toLowerCase() !== "all") unconditional.clear()

    if (unconditional.size !== ast.children.size) allStatic = false
    restore.set(node, node.children)
    node.children = [
      { type: "text", value: [...unconditional].map((rule) => css.generate(rule)).join("") },
    ]
  }

  if (!restore.size) return

  let originalAttrs = new Map<svgo.XastElement, Record<string, string>>()

  if (!allStatic) {
    for (let node of svgo.querySelectorAll(root, "*")) {
      if (node.type === "element") originalAttrs.set(node, { ...node.attributes })
    }
  }

  inlineStyles ??= findInlineStyles()

  let visitor = inlineStyles?.fn(
    root,
    {
      onlyMatchedOnce: false,
      removeMatchedSelectors: false,
      useMqs: [""],
    },
    info,
  )

  return {
    ...visitor,
    root: {
      exit() {
        visitor?.root?.exit?.(root, null)

        for (let [node, children] of restore) node.children = children

        // Presentation attributes give browsers a fallback without overriding conditional CSS.
        for (let [node, attributes] of originalAttrs) {
          let style = node.attributes.style
          node.attributes = attributes

          if (!style || style === attributes.style) continue
          let inlineProperties = new Set<string>()

          if (attributes.style) {
            css.walk(css.parse(attributes.style, { context: "declarationList" }), {
              visit: "Declaration",
              enter({ property }) {
                inlineProperties.add(property)
              },
            })
          }

          css.walk(css.parse(style, { context: "declarationList" }), {
            visit: "Declaration",
            enter({ property, value }) {
              if (
                property !== "transform" &&
                !inlineProperties.has(property) &&
                !selectedAttributes.has(property) &&
                svgo._collections.attrsGroups.presentation?.has(property)
              ) {
                attributes[property] = css.generate(value)
              }
            },
          })
        }
      },
    },
  }
}

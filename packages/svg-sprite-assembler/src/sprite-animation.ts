import * as css from "css-tree"

export type AnimationNames = {
  keyframes: Map<string, string>
  animationVariables: Map<string, string>
}

export function keyframeName(rule: css.Atrule) {
  if (
    rule.name.toLowerCase().replace(/^-webkit-/, "") === "keyframes" &&
    rule.prelude?.type === "AtrulePrelude"
  ) {
    let name = rule.prelude.children.first

    if (name?.type === "Identifier" || name?.type === "String") return name
  }
}

export function cssName(node: css.Identifier | css.StringNode) {
  return node.type === "String" ? node.value : css.ident.decode(node.name)
}

export function animationProperty(property: string) {
  let normalized = property.toLowerCase().replace(/^-webkit-/, "")

  if (normalized === "animation" || normalized === "animation-name") return normalized
}

function variableFunctions(value: css.CssNode) {
  let functions: css.FunctionNode[] = []
  css.walk(value, {
    visit: "Function",
    enter(node) {
      if (node.name.toLowerCase() === "var") functions.push(node)
    },
  })

  return functions
}

function variableName(node: css.FunctionNode) {
  let first = node.children.first

  if (first?.type === "Identifier") return css.ident.decode(first.name)
}

export function animationAliases(styles: css.CssNode[], allocate: () => string) {
  let declarations = new Map<string, css.CssNode[]>()
  let reachable = new Set<string>()

  function collectVariables(value: css.CssNode) {
    for (let variable of variableFunctions(value)) {
      let name = variableName(variable)

      if (name) reachable.add(name)
    }
  }

  for (let ast of styles) {
    css.walk(ast, {
      visit: "Declaration",
      enter({ property, value }) {
        if (animationProperty(property)) collectVariables(value)

        if (property.startsWith("--")) {
          let name = css.ident.decode(property)
          let values = declarations.get(name) ?? []
          values.push(value)
          declarations.set(name, values)
        }
      },
    })
  }

  let aliases = new Map<string, string>()

  for (let name of reachable) {
    let values = declarations.get(name)

    if (values) {
      aliases.set(name, `--${allocate()}`)

      for (let value of values) collectVariables(value)
    }
  }

  return aliases
}

function renameKeyframe(node: css.CssNode, names: Map<string, string>) {
  if (node.type !== "Identifier" && node.type !== "String") return
  let name = names.get(cssName(node))

  if (!name) return

  if (node.type === "Identifier") node.name = name
  else node.value = name
}

export function rewriteAnimation(value: css.CssNode, icon: AnimationNames, property?: string) {
  if (value.type !== "Value") return
  let variables = variableFunctions(value)

  if (property) {
    let match = css.lexer.matchProperty(property, {
      ...value,
      children: value.children.filter((node) => !variables.some((variable) => variable === node)),
    })

    for (let node of value.children) {
      if (match.isType(node, "keyframes-name")) renameKeyframe(node, icon.keyframes)
    }
  } else {
    for (let node of value.children) renameKeyframe(node, icon.keyframes)
  }

  for (let variable of variables.reverse()) {
    let parts = variable.children.toArray()

    for (let part of parts.slice(2)) {
      if (part.type === "Value") {
        for (let node of part.children) renameKeyframe(node, icon.keyframes)
      } else {
        renameKeyframe(part, icon.keyframes)
      }
    }

    let name = variableName(variable)
    let alias = name && icon.animationVariables.get(name)

    if (alias) {
      let original = { ...variable }
      variable.children = new css.List<css.CssNode>().fromArray([
        { type: "Identifier", name: alias },
        { type: "Operator", value: "," },
        original,
      ])
    }
  }
}

import type { Context, ESTree } from "@oxlint/plugins"
import { definePlugin, defineRule } from "@oxlint/plugins"

type FunctionNode =
  | ESTree.ArrowFunctionExpression
  | ESTree.FunctionDeclaration
  | ESTree.FunctionExpression

type FunctionScope = {
  params: Set<string>
  fixtureContexts: Set<string>
}

type PendingAfterCall = {
  node: ESTree.CallExpression
  contextName: string
  reported: boolean
}

function collectPatternNames(pattern: ESTree.Node, names: Set<string>) {
  switch (pattern.type) {
    case "Identifier":
      names.add(pattern.name)
      break
    case "AssignmentPattern":
      collectPatternNames(pattern.left, names)
      break
    case "RestElement":
      collectPatternNames(pattern.argument, names)
      break
    case "ArrayPattern":
      for (let element of pattern.elements) {
        if (element) collectPatternNames(element, names)
      }

      break
    case "ObjectPattern":
      for (let property of pattern.properties) {
        if (property.type === "RestElement") collectPatternNames(property.argument, names)
        else collectPatternNames(property.value, names)
      }

      break
    case "TSParameterProperty":
      collectPatternNames(pattern.parameter, names)
      break
  }
}

export const noAfterCloseAfterFixtureRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow registering .close() in t.after() after createFixture(t, ...), because node:test runs after() hooks FIFO.",
    },
    schema: [],
    messages: {
      afterCloseAfterFixture:
        "Register .close() with the fixture's cleanup() helper instead of {{context}}.after(). node:test runs after() hooks FIFO, so createFixture() removes the temp directory before later hooks close Vite.",
    },
  },
  create(context: Context) {
    let scopes: FunctionScope[] = []
    let afterCalls: PendingAfterCall[] = []

    function enterFunction(node: FunctionNode) {
      let params = new Set<string>()

      for (let param of node.params) collectPatternNames(param, params)
      scopes.push({ params, fixtureContexts: new Set() })
    }

    function exitFunction() {
      scopes.pop()
    }

    function hasActiveFixture(name: string) {
      for (let index = scopes.length - 1; index >= 0; index--) {
        let scope = scopes[index]

        if (!scope) continue

        if (scope.fixtureContexts.has(name)) return true

        if (scope.params.has(name)) return false
      }

      return false
    }

    return {
      FunctionDeclaration: enterFunction,
      "FunctionDeclaration:exit": exitFunction,
      FunctionExpression: enterFunction,
      "FunctionExpression:exit": exitFunction,
      ArrowFunctionExpression: enterFunction,
      "ArrowFunctionExpression:exit": exitFunction,
      CallExpression(node: ESTree.CallExpression) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "createFixture" &&
          node.arguments[0]?.type === "Identifier"
        ) {
          let current = scopes.at(-1)

          if (current) current.fixtureContexts.add(node.arguments[0].name)

          return
        }

        if (
          node.callee.type === "MemberExpression" &&
          !node.callee.computed &&
          node.callee.object.type === "Identifier" &&
          node.callee.property.type === "Identifier" &&
          node.callee.property.name === "after" &&
          hasActiveFixture(node.callee.object.name)
        ) {
          afterCalls.push({ node, contextName: node.callee.object.name, reported: false })
        }
      },
      "CallExpression:exit"(node: ESTree.CallExpression) {
        if (afterCalls.at(-1)?.node === node) afterCalls.pop()
      },
      MemberExpression(node: ESTree.MemberExpression) {
        if (
          node.computed ||
          node.property.type !== "Identifier" ||
          node.property.name !== "close"
        ) {
          return
        }

        let pending = afterCalls.at(-1)

        if (!pending || pending.reported) return
        pending.reported = true
        context.report({
          node: pending.node,
          messageId: "afterCloseAfterFixture",
          data: { context: pending.contextName },
        })
      },
    }
  },
})

export default definePlugin({
  meta: {
    name: "sprite-test",
  },
  rules: {
    "no-after-close-after-fixture": noAfterCloseAfterFixtureRule,
  },
})

import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"

// Vite turns `*.svg` imports into named symbol ids. Node's test runner does not,
// so this loader stands in for the plugin while `node --test` renders the page.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr") {
      return { url: "test:inline-sprite", shortCircuit: true }
    }

    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url === "test:inline-sprite") {
      return {
        format: "module",
        shortCircuit: true,
        source: `export function renderInlineSprite() {
          return '<svg id="inline-svg-sprite" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"></svg>'
        }`,
      }
    }

    let path = url.split("?")[0] ?? url

    if (!path.startsWith("file:") || !path.endsWith(".svg")) {
      return nextLoad(url, context)
    }

    let file = fileURLToPath(path)
    let slash = file.lastIndexOf("/")
    let name = file.slice(slash + 1, file.length - ".svg".length)

    return {
      format: "module",
      shortCircuit: true,
      source: `export const symbolId = "icon-${name}";\nexport const href = "#icon-${name}";\n`,
    }
  },
})

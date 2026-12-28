import { createHash } from "node:crypto"
import { registerHooks } from "node:module"
import { fileURLToPath } from "node:url"

// Vite turns `*.svg` imports into a default href for the route sheet and a named
// symbol id. Node's test runner does not, so this loader stands in for the
// plugin while `node --test` renders the page.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "virtual:@mcansh/vite-plugin-svg-sprite/ssr") {
      return { url: new URL("./inline-sprite-mock.ts", import.meta.url).href, shortCircuit: true }
    }

    let resolved = nextResolve(specifier, context)
    let path = resolved.url.split("?")[0] ?? resolved.url

    if (!path.endsWith(".svg")) return resolved

    let parent = context.parentURL ?? path
    let sheet = createHash("sha256").update(parent).digest("hex").slice(0, 8)

    return { url: `${path}?route-sheet=${sheet}`, shortCircuit: true }
  },
  load(url, context, nextLoad) {
    let path = url.split("?")[0] ?? url

    if (!path.startsWith("file:") || !path.endsWith(".svg")) {
      return nextLoad(url, context)
    }

    let file = fileURLToPath(path)
    let slash = file.lastIndexOf("/")
    let name = file.slice(slash + 1, file.length - ".svg".length)
    let sheet = new URL(url).searchParams.get("route-sheet") ?? "sheet"

    return {
      format: "module",
      shortCircuit: true,
      source: `export const symbolId = "icon-${name}";\nexport default "/__route_sheet/${sheet}.svg#icon-${name}";\n`,
    }
  },
})

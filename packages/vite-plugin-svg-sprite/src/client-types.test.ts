import { execFileSync } from "node:child_process"
import * as fsp from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const packageRoot = fileURLToPath(new URL("..", import.meta.url))
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url))
const tsc = path.join(repoRoot, "node_modules/typescript/bin/tsc")

async function typecheck(reference: string, source: string) {
  let root = await fsp.mkdtemp(path.join(os.tmpdir(), "svg-sprite-types-"))

  try {
    await fsp.symlink(
      path.join(repoRoot, "examples/vite/node_modules"),
      path.join(root, "node_modules"),
    )
    await fsp.writeFile(
      path.join(root, "entry.ts"),
      [`/// <reference path="${reference}" />`, source].join("\n"),
    )
    await fsp.writeFile(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          noEmit: true,
          module: "ESNext",
          moduleResolution: "bundler",
          skipLibCheck: false,
          types: ["vite/client"],
        },
        files: ["entry.ts"],
      }),
    )

    execFileSync(tsc, ["-p", path.join(root, "tsconfig.json"), "--pretty", "false"], {
      cwd: root,
      encoding: "utf8",
    })
  } finally {
    await fsp.rm(root, { recursive: true, force: true })
  }
}

test("documented client types accept Vite's SVG default and the sheet URL", async () => {
  await typecheck(
    path.join(packageRoot, "inline-client.d.ts"),
    [
      'import href, { symbolId } from "./icon.svg";',
      'import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr";',
      'import { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet";',
      "export const values: [string, string, string, string] = [href, symbolId, renderInlineSprite([]), routeSpriteUrl([])];",
    ].join("\n"),
  )

  await typecheck(
    path.join(packageRoot, "client.d.ts"),
    [
      'import href from "./icon.svg";',
      'import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite";',
      "export const values: [string, string] = [href, spriteUrl];",
    ].join("\n"),
  )
})

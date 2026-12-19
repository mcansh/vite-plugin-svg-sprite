import { Markdown } from "@sdxc/markdown"
import { headings, tableOfContents } from "@sdxc/markdown/plugin/headings"
import { unwrap } from "@sdxc/result"

import assemblerReadme from "../../packages/svg-sprite-assembler/README.md?raw"
import pluginReadme from "../../packages/vite-plugin-svg-sprite/README.md?raw"
import integrationGuide from "../content/integration.md?raw"

export const repository = "https://github.com/mcansh/vite-plugin-svg-sprite"

function page(path: string, title: string, summary: string, source: string) {
  let markdownPath = path === "/" ? "/index.md" : `${path}.md`
  let parsed = unwrap(Markdown.parse(source))
  let document = unwrap(Markdown.walk(parsed.document, headings({ levels: [2] })))

  return {
    path,
    markdownPath,
    title,
    summary,
    source,
    headings: tableOfContents(document),
    document,
  }
}

export const pages = [
  page(
    "/",
    "Get started",
    "Install the plugin, render an icon, and verify the build.",
    integrationGuide,
  ),
  page(
    "/reference",
    "Plugin reference",
    "Plugin options, Vite compatibility, icon imports, and server rendering.",
    pluginReadme,
  ),
  page(
    "/assembler",
    "Sprite assembler",
    "Build a sprite directly from SVG strings.",
    assemblerReadme,
  ),
]

export const agentIndex = `# @mcansh/vite-plugin-svg-sprite

> A Vite plugin. \`svgSprite()\` writes one external sprite sheet. \`svgSprite({ mode: "inline" })\` puts each page's symbols in the document. \`svgSprite({ mode: "route-sheet" })\` writes one cached external sprite per route. SVG imports default-export \`href\` for \`<use>\`.

## Docs

${pages.map((doc) => `- [${doc.title}](${doc.markdownPath.slice(1)}): ${doc.summary}`).join("\n")}

## Optional

- [Full documentation](llms-full.txt): All three documents in one file.
- [Runnable examples](${repository}/tree/dev/examples): Vite, React Router, and Remix 3 with Pitlane. The Pitlane app uses per-route external sprites.
`

export const fullDocs = pages.map((doc) => doc.source.trimEnd()).join("\n\n---\n\n") + "\n"

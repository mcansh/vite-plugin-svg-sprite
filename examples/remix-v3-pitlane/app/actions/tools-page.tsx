import { href as hammerHref } from "lucide-static/icons/hammer.svg"
import { href as pencilHref } from "lucide-static/icons/pencil.svg"
import { href as scissorsHref } from "lucide-static/icons/scissors.svg"
import type { Handle } from "remix/component"

import { Document } from "./document.tsx"

function Mark(handle: Handle<{ name: string; href: string }>) {
  return () => {
    let { name, href } = handle.props

    return (
      <li>
        <svg width={28} height={28} aria-hidden="true">
          <use href={href} />
        </svg>
        <span>{name}</span>
      </li>
    )
  }
}

const tools = [
  { name: "Hammer", href: hammerHref },
  { name: "Scissors", href: scissorsHref },
  { name: "Pencil", href: pencilHref },
]

export function ToolsPage() {
  return () => (
    <Document current="tools" hrefs={tools.map((tool) => tool.href)}>
      <main class="gallery">
        <header class="gallery-header">
          <div class="gallery-intro">
            <p class="package-name">vite-plugin-inline-svg-sprite</p>
            <h1>Bench tools</h1>
            <p>This route fetches a sprite that contains only these three icons.</p>
          </div>
        </header>
        <section class="panel" aria-labelledby="bench-tools">
          <h2 id="bench-tools">Tools on this page</h2>
          <ul class="mark-list">
            {tools.map((tool) => (
              <Mark key={tool.name} name={tool.name} href={tool.href} />
            ))}
          </ul>
        </section>
      </main>
    </Document>
  )
}

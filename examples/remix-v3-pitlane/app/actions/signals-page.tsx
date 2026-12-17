import { href as bellHref } from "lucide-static/icons/bell.svg"
import { href as zapHref } from "lucide-static/icons/zap.svg"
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

const marks = [
  { name: "Bell", href: bellHref },
  { name: "Zap", href: zapHref },
]

export function SignalsPage() {
  return () => (
    <Document current="signals">
      <main class="gallery">
        <header class="gallery-header">
          <div class="gallery-intro">
            <p class="package-name">vite-plugin-inline-svg-sprite</p>
            <h1>Signals</h1>
            <p>Bell and zap are the only symbols this route renders.</p>
          </div>
        </header>
        <section class="panel" aria-labelledby="signal-marks">
          <h2 id="signal-marks">Marks on this page</h2>
          <ul class="mark-list">
            {marks.map((mark) => (
              <Mark key={mark.name} name={mark.name} href={mark.href} />
            ))}
          </ul>
        </section>
      </main>
    </Document>
  )
}

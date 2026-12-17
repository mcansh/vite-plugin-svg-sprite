import bellHref from "lucide-static/icons/bell.svg"
import zapHref from "lucide-static/icons/zap.svg"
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

const signals = [
  { name: "Bell", href: bellHref },
  { name: "Zap", href: zapHref },
]

export function SignalsPage() {
  return () => (
    <Document current="signals" hrefs={signals.map((signal) => signal.href)}>
      <main class="gallery">
        <header class="gallery-header">
          <div class="gallery-intro">
            <p class="package-name">vite-plugin-svg-sprite</p>
            <h1>Signals</h1>
            <p>Bell and zap are the only symbols on the external sprite for this route.</p>
          </div>
        </header>
        <section class="panel" aria-labelledby="signal-marks">
          <h2 id="signal-marks">Signals on this page</h2>
          <ul class="mark-list">
            {signals.map((signal) => (
              <Mark key={signal.name} name={signal.name} href={signal.href} />
            ))}
          </ul>
        </section>
      </main>
    </Document>
  )
}

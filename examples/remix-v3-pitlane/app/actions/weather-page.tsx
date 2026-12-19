import cloudHref from "lucide-static/icons/cloud.svg"
import moonHref from "lucide-static/icons/moon.svg"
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
  { name: "Moon", href: moonHref },
  { name: "Cloud", href: cloudHref },
]

export function WeatherPage() {
  return () => (
    <Document current="weather" hrefs={marks.map((mark) => mark.href)}>
      <main class="gallery">
        <header class="gallery-header">
          <div class="gallery-intro">
            <p class="package-name">vite-plugin-svg-sprite</p>
            <h1>Weather</h1>
            <p>Moon and cloud are the only symbols on the external sprite for this route.</p>
          </div>
        </header>
        <section class="panel" aria-labelledby="weather-marks">
          <h2 id="weather-marks">Marks on this page</h2>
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

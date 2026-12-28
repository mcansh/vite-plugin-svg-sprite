import cameraHref from "heroicons/24/outline/camera.svg"
import bookmarkHref from "lucide-static/icons/bookmark.svg"
import compassHref from "lucide-static/icons/compass.svg"
import type { Handle } from "remix/component"

import { Document } from "./document.tsx"
import flagHref from "./icons/flag.svg"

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
  { name: "Compass", href: compassHref },
  { name: "Bookmark", href: bookmarkHref },
  { name: "Camera", href: cameraHref },
  { name: "Flag", href: flagHref },
]

export function MarksPage() {
  return () => (
    <Document current="marks" hrefs={marks.map((mark) => mark.href)}>
      <main class="gallery">
        <header class="gallery-header">
          <div class="gallery-intro">
            <p class="package-name">vite-plugin-svg-sprite</p>
            <h1>Field marks</h1>
            <p>This route imports a different set of symbols from the gallery.</p>
          </div>
        </header>
        <section class="panel" aria-labelledby="field-marks">
          <h2 id="field-marks">Marks on this page</h2>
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

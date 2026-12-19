import beakerHref from "heroicons/24/outline/beaker.svg"
import boltHref from "heroicons/24/outline/bolt.svg"
import sparklesHref from "heroicons/24/outline/sparkles.svg"
import heroWrenchHref from "heroicons/24/solid/wrench.svg"
import alarmClockHref from "lucide-static/icons/alarm-clock.svg"
import eyeHref from "lucide-static/icons/eye.svg"
import houseHref from "lucide-static/icons/house.svg"
import lucideWrenchHref from "lucide-static/icons/wrench.svg"
import type { Handle } from "remix/component"

import archiveHref from "./icons/archive-box-arrow-down.svg"
import importedStyleHref from "./icons/sprite-imported-style.svg"
import sunriseHref from "./icons/sprite-sunrise.svg"
import twilightHref from "./icons/sprite-twilight.svg"

type GalleryIcon = {
  name: string
  href: string
  source: string
}

const previews = [
  { name: "Sunrise", href: sunriseHref },
  { name: "Twilight", href: twilightHref },
  { name: "Imported CSS", href: importedStyleHref },
]

function Icon(handle: Handle<{ href: string; size: number }>) {
  return () => {
    let { href, size } = handle.props

    return (
      <svg width={size} height={size} aria-hidden="true">
        <use href={href} />
      </svg>
    )
  }
}

function IconCollection(handle: Handle<{ title: string; icons: GalleryIcon[] }>) {
  return () => {
    let { title, icons } = handle.props

    return (
      <section class="panel collection" aria-label={title}>
        <h3>{title}</h3>
        <ul>
          {icons.map(({ name, href, source }) => (
            <li key={name}>
              <span class="icon-tile">
                <Icon href={href} size={22} />
              </span>
              <span>
                <strong>{name}</strong>
                <small>{source}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>
    )
  }
}

const heroicons = [
  { name: "Beaker", href: beakerHref, source: "Outline import" },
  { name: "Bolt", href: boltHref, source: "Outline import" },
  { name: "Sparkles", href: sparklesHref, source: "Outline import" },
  { name: "Wrench", href: heroWrenchHref, source: "Solid import" },
]

const lucide = [
  { name: "Eye", href: eyeHref, source: "Static import" },
  { name: "House", href: houseHref, source: "Static import" },
  { name: "Alarm clock", href: alarmClockHref, source: "Server import" },
  { name: "Wrench", href: lucideWrenchHref, source: "Static import" },
]

export const galleryHrefs = [
  archiveHref,
  sunriseHref,
  twilightHref,
  importedStyleHref,
  beakerHref,
  boltHref,
  sparklesHref,
  heroWrenchHref,
  eyeHref,
  houseHref,
  alarmClockHref,
  lucideWrenchHref,
]

export function Gallery() {
  return () => (
    <>
      <header class="gallery-header">
        <div class="gallery-intro">
          <p class="package-name">vite-plugin-svg-sprite</p>
          <h1>SVG Sprite Gallery</h1>
          <p>Turn app artwork, Heroicons, and Lucide into SVG sprite symbols with Vite.</p>
          <a class="sprite-link" href={eyeHref.split("#")[0]}>
            <Icon href={eyeHref} size={18} />
            Open the sprite for this route
          </a>
        </div>
        <section class="isolation" aria-labelledby="sprite-isolation">
          <h2 id="sprite-isolation">Style isolation</h2>
          <div class="previews">
            {previews.map(({ name, href }) => (
              <figure key={name}>
                <Icon href={href} size={56} />
                <figcaption>{name}</figcaption>
              </figure>
            ))}
          </div>
          <p>
            Sunrise and Twilight share a gradient ID and a CSS class. Each keeps its own colors.
          </p>
          <p>Imported CSS shows a teal center when the browser supports SVG stylesheet imports.</p>
        </section>
      </header>

      <section aria-labelledby="icon-collections" class="collections">
        <h2 id="icon-collections">Icon collections</h2>
        <p>Pitlane renders these collections on the server before the browser loads JavaScript.</p>
        <div class="collection-grid">
          <IconCollection
            title="App assets"
            icons={[
              { name: "Archive box", href: archiveHref, source: "Static import" },
              ...previews.map((preview) => ({ ...preview, source: "Static import" })),
            ]}
          />
          <IconCollection title="Heroicons" icons={heroicons} />
          <IconCollection title="Lucide" icons={lucide} />
        </div>
      </section>
    </>
  )
}

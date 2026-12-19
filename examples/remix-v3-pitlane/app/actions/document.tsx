import type { Handle, RemixNode } from "remix/component"
import { ImportMap } from "remix/component/server"

import { scriptEntry, stylesheetHref } from "#app/assets.ts"

import { SpriteReadout } from "./public/sprite-readout.tsx"

export function Document(
  handle: Handle<{
    children?: RemixNode
    current: "home" | "marks" | "stream" | "weather" | "signals"
  }>,
) {
  return () => {
    let { children, current } = handle.props

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>SVG Sprite Gallery</title>
          <meta
            name="description"
            content="A Remix 3 demo of SVG sprites, style isolation, and lazy imports in Vite."
          />
          <link rel="icon" href="/favicon.ico" />
          <link rel="stylesheet" href={stylesheetHref} />
          <ImportMap value={scriptEntry.importMap} />
          {scriptEntry.preloads.map((href) => (
            <link key={href} rel="modulepreload" href={href} />
          ))}
        </head>
        <body>
          <nav class="route-nav" aria-label="Pages">
            <a href="/" aria-current={current === "home" ? "page" : undefined}>
              Gallery
            </a>
            <a href="/marks" aria-current={current === "marks" ? "page" : undefined}>
              Field marks
            </a>
            <a href="/stream" aria-current={current === "stream" ? "page" : undefined}>
              Stream
            </a>
            <a href="/weather" aria-current={current === "weather" ? "page" : undefined}>
              Weather
            </a>
            <a href="/signals" aria-current={current === "signals" ? "page" : undefined}>
              Signals
            </a>
          </nav>
          {children}
          <SpriteReadout />
          <script type="module" src={scriptEntry.href} />
        </body>
      </html>
    )
  }
}

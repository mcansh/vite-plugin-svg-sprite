import type { Handle, RemixNode } from "remix/component"
import { unsafeHTML } from "remix/component"
import { ImportMap } from "remix/component/server"
import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr"

import { scriptEntry, stylesheetHref } from "#app/assets.ts"

import { SpriteReadout } from "./public/sprite-readout.tsx"

export function Document(
  handle: Handle<{ children?: RemixNode; routeModule: string; current: "home" | "marks" }>,
) {
  return () => {
    let { children, routeModule, current } = handle.props
    let sprite = renderInlineSprite([routeModule])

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
          <div innerHTML={unsafeHTML(sprite)} />
          <nav class="route-nav" aria-label="Pages">
            <a href="/" aria-current={current === "home" ? "page" : undefined}>
              Gallery
            </a>
            <a href="/marks" aria-current={current === "marks" ? "page" : undefined}>
              Field marks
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

import type { Handle, RemixNode } from "remix/component"
import { ImportMap } from "remix/component/server"

import { scriptEntry, stylesheetHref } from "#app/assets.ts"
import type { PageId } from "#app/routes.ts"
import { pages } from "#app/routes.ts"

import { SpriteReadout } from "./public/sprite-readout.tsx"

export function Document(
  handle: Handle<{ children?: RemixNode; current: PageId; hrefs: readonly string[] }>,
) {
  return () => {
    let { children, current, hrefs } = handle.props

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>SVG Sprite Gallery</title>
          <meta
            name="description"
            content="A Remix 3 demo of per-route external SVG sprites in Vite."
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
            {pages.map((page) => (
              <a
                key={page.id}
                href={page.href}
                aria-current={current === page.id ? "page" : undefined}
              >
                {page.label}
              </a>
            ))}
          </nav>
          {children}
          <SpriteReadout hrefs={hrefs} />
          <script type="module" src={scriptEntry.href} />
        </body>
      </html>
    )
  }
}

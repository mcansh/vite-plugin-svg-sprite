import { Seo } from "@sdxc/seo"
import type { Handle, RemixNode } from "remix/component"

export const siteName = "Vite SVG Sprite"

export function Document(
  handle: Handle<{
    children: RemixNode
    page?: { seo: Seo.Props; markdownPath: string }
  }>,
) {
  return () => {
    let { children, page } = handle.props

    return (
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          {page ? (
            <>
              <Seo {...page.seo} />
              <link rel="alternate" type="text/markdown" href={page.markdownPath} />
            </>
          ) : (
            <>
              <title>Page not found · {siteName}</title>
              <meta name="robots" content="noindex, follow" />
            </>
          )}
          <link rel="stylesheet" href="/styles.css" />
          <link rel="describedby" href="/llms.txt" />
        </head>
        <body>{children}</body>
      </html>
    )
  }
}

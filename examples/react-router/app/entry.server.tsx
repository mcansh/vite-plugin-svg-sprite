import { isbot } from "isbot"
import { renderToReadableStream } from "react-dom/server"
import type { EntryContext, RouterContextProvider } from "react-router"
import { ServerRouter } from "react-router"
import { injectInlineSprite } from "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr"

export const streamTimeout = 5_000

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: RouterContextProvider,
) {
  if (request.method.toUpperCase() === "HEAD") {
    return new Response(null, {
      status: responseStatusCode,
      headers: responseHeaders,
    })
  }

  let userAgent = request.headers.get("User-Agent")

  let body = await renderToReadableStream(
    <ServerRouter context={routerContext} url={request.url} />,
    {
      signal: AbortSignal.timeout(streamTimeout + 1000),
      onError() {
        responseStatusCode = 500
      },
    },
  )

  if ((userAgent && isbot(userAgent)) || routerContext.isSpaMode) await body.allReady

  responseHeaders.set("Content-Type", "text/html")

  return injectInlineSprite(
    new Response(body, {
      headers: responseHeaders,
      status: responseStatusCode,
    }),
  )
}

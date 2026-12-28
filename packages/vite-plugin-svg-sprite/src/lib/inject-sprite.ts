import { INLINE_SPRITE_ID, renderInlineSpriteHtml } from "./sprite-html.ts"
import type { InlineSpriteManifest, SymbolRecord } from "./sprite-html.ts"

const useTag = /<use\b[^>]*>/gi
const hrefAttribute = /\b(?:xlink:href|href)\s*=\s*(?:"#([^"]*)"|'#([^']*)')/i

export function referencedSymbolIds(html: string) {
  let ids: string[] = []
  let seen = new Set<string>()

  for (let tag of html.matchAll(useTag)) {
    let match = hrefAttribute.exec(tag[0] ?? "")
    let id = match?.[1] ?? match?.[2]

    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }

  return ids
}

export function injectAfterBody(html: string, sprite: string) {
  if (!sprite) return html

  let match = /<body\b[^>]*>/i.exec(html)

  if (!match) return sprite + html

  let index = match.index + match[0].length

  return html.slice(0, index) + sprite + html.slice(index)
}

function spriteForIds(manifest: InlineSpriteManifest, ids: readonly string[]) {
  let symbols: SymbolRecord[] = []

  for (let id of ids) {
    let markup = manifest.symbols[id]

    if (markup !== undefined) symbols.push({ id, markup })
  }

  return renderInlineSpriteHtml(symbols)
}

function takeComplete(buffer: string, flush: boolean) {
  if (flush) return { ready: buffer, rest: "" }

  let start = buffer.lastIndexOf("<")

  if (start === -1) return { ready: buffer, rest: "" }

  if (buffer.indexOf(">", start) === -1)
    return { ready: buffer.slice(0, start), rest: buffer.slice(start) }

  return { ready: buffer, rest: "" }
}

function headersFor(response: Response, length?: number) {
  let headers = new Headers(response.headers)

  if (length === undefined) headers.delete("Content-Length")
  else headers.set("Content-Length", String(length))

  return headers
}

function htmlResponse(
  response: Response,
  body: string | ReadableStream<Uint8Array>,
  length?: number,
) {
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: headersFor(response, length),
  })
}

function byteLength(value: string) {
  return new TextEncoder().encode(value).byteLength
}

async function injectBuffered(response: Response, manifest: InlineSpriteManifest) {
  let html = await response.text()

  if (html.includes(`id="${INLINE_SPRITE_ID}"`))
    return htmlResponse(response, html, byteLength(html))

  let sprite = spriteForIds(manifest, referencedSymbolIds(html))

  if (!sprite) return htmlResponse(response, html, byteLength(html))

  let next = injectAfterBody(html, sprite)

  return htmlResponse(response, next, byteLength(next))
}

function injectStreaming(response: Response, manifest: InlineSpriteManifest) {
  let decoder = new TextDecoder()
  let encoder = new TextEncoder()
  let pending = ""
  let ids: string[] = []
  let passthrough = false
  let injected = false
  let body = response.body

  if (!body) return response

  let transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (passthrough) {
        controller.enqueue(chunk)

        return
      }

      pending += decoder.decode(chunk, { stream: true })

      if (pending.includes(`id="${INLINE_SPRITE_ID}"`)) {
        passthrough = true
        controller.enqueue(encoder.encode(pending))
        pending = ""

        return
      }

      let split = takeComplete(pending, false)
      pending = split.rest
      let piece = split.ready

      if (!injected && piece.toLowerCase().includes("</body>")) {
        let index = piece.toLowerCase().indexOf("</body>")
        ids.push(...referencedSymbolIds(piece.slice(0, index)))
        piece = piece.slice(0, index) + spriteForIds(manifest, ids) + piece.slice(index)
        injected = true
        passthrough = true
      } else {
        ids.push(...referencedSymbolIds(piece))
      }

      if (piece.length > 0) controller.enqueue(encoder.encode(piece))
    },
    flush(controller) {
      let rest = pending + decoder.decode()
      pending = ""

      if (!rest) return

      if (passthrough || rest.includes(`id="${INLINE_SPRITE_ID}"`)) {
        controller.enqueue(encoder.encode(rest))

        return
      }

      if (!injected && rest.toLowerCase().includes("</body>")) {
        let index = rest.toLowerCase().indexOf("</body>")
        ids.push(...referencedSymbolIds(rest.slice(0, index)))
        rest = rest.slice(0, index) + spriteForIds(manifest, ids) + rest.slice(index)
      }

      controller.enqueue(encoder.encode(rest))
    },
  })

  return htmlResponse(response, body.pipeThrough(transform))
}

export function injectInlineSpriteResponse(
  response: Response,
  manifest: InlineSpriteManifest | null,
): Response | Promise<Response> {
  let type = response.headers.get("Content-Type")

  if (!manifest || !type?.toLowerCase().includes("text/html") || response.body == null)
    return response

  if (response.headers.has("Content-Length")) return injectBuffered(response, manifest)

  return injectStreaming(response, manifest)
}

export function inlineSvgSpriteMiddleware(
  inject: (response: Response) => Response | Promise<Response>,
) {
  return async (_context: unknown, next: () => Response | Promise<Response>) => inject(await next())
}

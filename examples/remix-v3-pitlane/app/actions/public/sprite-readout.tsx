import type { Handle } from "remix/component"
import { clientEntry } from "remix/component"

type Sheet = {
  url: string
  symbols: string[]
}

function sheetsFromHrefs(hrefs: readonly string[]) {
  let urls = new Map<string, string[]>()

  for (let href of hrefs) {
    let hash = href.indexOf("#")

    if (hash <= 0) continue

    let url = href.slice(0, hash)
    let symbol = href.slice(hash + 1)
    let symbols = urls.get(url)

    if (!symbols) {
      symbols = []
      urls.set(url, symbols)
    }

    if (symbol.length > 0 && !symbols.includes(symbol)) symbols.push(symbol)
  }

  let sheets: Sheet[] = []

  for (let [url, symbols] of urls) {
    symbols.sort()
    sheets.push({ url, symbols })
  }

  sheets.sort((left, right) => (left.url < right.url ? -1 : left.url > right.url ? 1 : 0))

  return sheets
}

function symbolIdsInSprite(source: string) {
  let ids: string[] = []

  for (let match of source.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)) {
    let id = match[1]

    if (id) ids.push(id)
  }

  ids.sort()

  return ids
}

export const SpriteReadout = clientEntry(
  import.meta.url,
  function SpriteReadout(handle: Handle<{ hrefs: readonly string[] }>) {
    let hrefs = [...handle.props.hrefs]
    let fileSymbols = new Map<string, readonly string[]>()
    let seen = ""

    async function refresh() {
      if (typeof document === "undefined" || handle.signal.aborted) return

      let discovered: string[] = []

      for (let use of document.querySelectorAll("use")) {
        let href = use.getAttribute("href")

        if (href) discovered.push(href)
      }

      if (discovered.length > 0) hrefs = discovered

      let sheets = sheetsFromHrefs(hrefs)
      let next = new Map<string, readonly string[]>()

      await Promise.all(
        sheets.map(async (sheet) => {
          try {
            let response = await fetch(sheet.url)

            if (!response.ok) return

            next.set(sheet.url, symbolIdsInSprite(await response.text()))
          } catch {
            return
          }
        }),
      )

      if (handle.signal.aborted) return

      let signature = `${hrefs.join("\n")}\n${[...next].map(([url, ids]) => `${url}=${ids.join(",")}`).join("\n")}`

      if (signature === seen) return

      seen = signature
      fileSymbols = next
      void handle.update()
    }

    if (typeof document !== "undefined") {
      queueMicrotask(() => {
        void refresh()
      })

      if (typeof MutationObserver !== "undefined") {
        let observer = new MutationObserver(() => {
          void refresh()
        })

        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["href"],
        })
        handle.signal.addEventListener("abort", () => observer.disconnect())
      }
    }

    return () => {
      let sheets = sheetsFromHrefs(hrefs)
      let referenced = sheets.flatMap((sheet) => sheet.symbols)
      let loaded = sheets.flatMap((sheet) => fileSymbols.get(sheet.url) ?? [])

      return (
        <section class="panel sprite-readout" aria-labelledby="sprite-readout">
          <h2 id="sprite-readout">Route sprite sheets</h2>
          <p>
            <output id="sprite-sheet-count">{sheets.length}</output> external sprite
            {sheets.length === 1 ? " sheet" : " sheets"} on this page, referencing{" "}
            <output id="sprite-symbol-count">{referenced.length}</output>
            {referenced.length === 1 ? " symbol" : " symbols"}.
          </p>
          <ul id="sprite-sheet-urls">
            {sheets.map((sheet) => (
              <li key={sheet.url}>
                <a href={sheet.url}>{sheet.url}</a>
              </li>
            ))}
          </ul>
          <h3>Referenced on this page</h3>
          <ul id="sprite-symbol-ids">
            {referenced.map((id) => (
              <li key={id}>
                <code>{id}</code>
              </li>
            ))}
          </ul>
          <h3>Symbols in the fetched file</h3>
          <ul id="sprite-file-symbols">
            {loaded.map((id) => (
              <li key={id}>
                <code>{id}</code>
              </li>
            ))}
          </ul>
        </section>
      )
    }
  },
)

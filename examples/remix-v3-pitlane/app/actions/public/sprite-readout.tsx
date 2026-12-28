import type { Handle } from "remix/component"
import { clientEntry } from "remix/component"

function symbolIds() {
  if (typeof document === "undefined") return []

  let root = document.getElementById("inline-svg-sprite")

  if (!root) return []

  let ids: string[] = []

  for (let symbol of root.querySelectorAll("symbol")) {
    if (symbol.id.length > 0) ids.push(symbol.id)
  }

  ids.sort()

  return ids
}

export const SpriteReadout = clientEntry(import.meta.url, function SpriteReadout(handle: Handle) {
  let ids: string[] = []

  function publish() {
    let next = symbolIds()

    if (next.join("\n") === ids.join("\n")) return

    ids = next
    void handle.update()
  }

  if (typeof document !== "undefined") {
    queueMicrotask(publish)

    if (typeof MutationObserver !== "undefined") {
      let observer = new MutationObserver(publish)

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["id"],
      })
      handle.signal.addEventListener("abort", () => observer.disconnect())
    }
  }

  return () => (
    <section class="panel sprite-readout" aria-labelledby="sprite-readout">
      <h2 id="sprite-readout">Symbols in the sprite</h2>
      <p>
        <output id="sprite-symbol-count">{ids.length}</output> symbol
        {ids.length === 1 ? "" : "s"} in <code>#inline-svg-sprite</code>
      </p>
      <ul id="sprite-symbol-ids">
        {ids.map((id) => (
          <li key={id}>
            <code>{id}</code>
          </li>
        ))}
      </ul>
    </section>
  )
})

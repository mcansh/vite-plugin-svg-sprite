import { useEffect, useState } from "react"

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

export function SpriteReadout() {
  let [ids, setIds] = useState<string[]>([])

  useEffect(() => {
    function publish() {
      let next = symbolIds()

      setIds((current) => (next.join("\n") === current.join("\n") ? current : next))
    }

    publish()

    if (typeof MutationObserver === "undefined") return

    let observer = new MutationObserver(publish)

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["id"],
    })

    return () => observer.disconnect()
  }, [])

  return (
    <section aria-labelledby="sprite-readout" className="mx-auto max-w-6xl px-4 pt-2 pb-10 sm:px-8">
      <h2 id="sprite-readout" className="text-xl font-semibold">
        Symbols in the sprite
      </h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        <output id="sprite-symbol-count">{ids.length}</output> symbols in{" "}
        <code>#inline-svg-sprite</code>
      </p>
      <ul id="sprite-symbol-ids" className="mt-3 flex flex-wrap gap-1.5">
        {ids.map((id) => (
          <li key={id}>
            <code className="inline-block rounded-md bg-stone-200 px-1.5 py-0.5 text-xs dark:bg-slate-800">
              {id}
            </code>
          </li>
        ))}
      </ul>
    </section>
  )
}

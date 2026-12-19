import type { Handle } from "remix/component"
import { clientEntry, on } from "remix/component"

type Star = { status: "idle" | "loading" | "error" } | { status: "loaded"; href: string }

export const LazyStar = clientEntry(import.meta.url, function LazyStar(handle: Handle) {
  let star: Star = { status: "idle" }

  async function loadStar() {
    star = { status: "loading" }
    handle.update()

    try {
      let { default: href } = await import("../icons/lazy/star.svg")
      star = { status: "loaded", href }
    } catch {
      star = { status: "error" }
    }

    if (!handle.signal.aborted) handle.update()
  }

  return () => (
    <section class="panel lazy-import" aria-labelledby="lazy-import">
      <div>
        <h2 id="lazy-import">Lazy SVG import</h2>
        <p>Vite loads the star’s symbol URL when you press the button.</p>
        <button
          class="primary-button"
          type="button"
          mix={on("click", loadStar)}
          disabled={star.status === "loading" || star.status === "loaded"}
        >
          {star.status === "loading"
            ? "Loading star…"
            : star.status === "loaded"
              ? "Star loaded"
              : "Load star icon"}
        </button>
      </div>
      <div class="lazy-result" role="status">
        {star.status === "loaded" ? (
          <>
            <span class="lazy-star">
              <svg width={36} height={36} aria-hidden="true">
                <use href={star.href} />
              </svg>
            </span>
            <code>{star.href}</code>
          </>
        ) : (
          <p>
            {star.status === "error"
              ? "Could not load the star. Try again."
              : star.status === "loading"
                ? "Loading symbol URL…"
                : "The symbol URL will appear here."}
          </p>
        )}
      </div>
    </section>
  )
})

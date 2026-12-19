import type { Handle } from "remix/component"
import { clientEntry, on } from "remix/component"

import plusHref from "../icons/plus.svg"
import starHref from "../icons/star.svg"

export { plusHref, starHref }

function randomHex() {
  let randomColor = Math.floor(Math.random() * 16777215).toString(16)
  let hex = randomColor.padStart(6, "0").toLowerCase()

  return `#${hex}`
}

export const PlusButton = clientEntry(import.meta.url, function PlusButton(handle: Handle) {
  let stars: Array<{ id: number; color: string }> = []
  let nextId = 0

  return () => (
    <>
      <button
        class="primary-button"
        type="button"
        mix={on("click", () => {
          stars = [...stars, { id: nextId++, color: randomHex() }]
          handle.update()
        })}
      >
        <svg aria-hidden="true" width={18} height={18}>
          <use href={plusHref} />
        </svg>
        Add a star
      </button>

      <div class="star-list">
        {stars.map(({ id, color }) => (
          <button
            key={id}
            class="star-button"
            type="button"
            aria-label="Remove star"
            mix={on("click", () => {
              stars = stars.filter((star) => star.id !== id)
              handle.update()
            })}
          >
            <svg aria-hidden="true" width={26} height={26} style={{ color }}>
              <use href={starHref} />
            </svg>
          </button>
        ))}
      </div>
    </>
  )
})

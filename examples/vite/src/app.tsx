import { useState } from "react"

import { href as archiveBoxArrowDownIconHref } from "./archive-box-arrow-down.svg"

export const App = () => {
  let [count, setCount] = useState(0)

  return (
    <div>
      <div>
        <svg width="100" height="100" aria-hidden>
          <use href={archiveBoxArrowDownIconHref} />
        </svg>
      </div>
      <button onClick={() => setCount((old) => old + 1)}>count is {count}</button>
    </div>
  )
}

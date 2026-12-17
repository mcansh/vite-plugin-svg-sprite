import { createController } from "remix/router"

import { routes } from "#app/routes.ts"

import { HomePage } from "./home-page.tsx"
import { MarksPage } from "./marks-page.tsx"
import { streamResponse } from "./stream-page.tsx"

export default createController(routes, {
  actions: {
    home(context) {
      return context.render(<HomePage />)
    },
    marks(context) {
      return context.render(<MarksPage />)
    },
    stream() {
      return streamResponse()
    },
  },
})

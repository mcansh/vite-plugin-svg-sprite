import { createController } from "remix/router"

import { routes } from "#app/routes.ts"

import { HomePage } from "./home-page.tsx"
import { MarksPage } from "./marks-page.tsx"
import { SignalsPage } from "./signals-page.tsx"
import { streamResponse } from "./stream-page.tsx"
import { ToolsPage } from "./tools-page.tsx"
import { WeatherPage } from "./weather-page.tsx"

export default createController(routes, {
  actions: {
    home(context) {
      return context.render(<HomePage />)
    },
    marks(context) {
      return context.render(<MarksPage />)
    },
    tools(context) {
      return context.render(<ToolsPage />)
    },
    weather(context) {
      return context.render(<WeatherPage />)
    },
    signals(context) {
      return context.render(<SignalsPage />)
    },
    stream() {
      return streamResponse()
    },
  },
})

import { render } from "remix/middleware/render"
import type { MiddlewareContext } from "remix/router"
import { createRouter } from "remix/router"

import { controller } from "./actions/controller.tsx"
import { routes } from "./routes.ts"

const renderMiddleware = render()

type AppContext = MiddlewareContext<[typeof renderMiddleware]>

declare module "remix" {
  interface RouterTypes {
    context: AppContext
  }
}

export const router = createRouter({ middleware: [renderMiddleware] })

router.map(routes, controller)

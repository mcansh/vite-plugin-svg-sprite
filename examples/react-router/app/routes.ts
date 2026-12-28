import type { RouteConfig } from "@react-router/dev/routes"
import { index, route } from "@react-router/dev/routes"

export default [
  index("routes/home.tsx"),
  route("actions", "routes/actions.tsx"),
  route("status", "routes/status.tsx"),
] satisfies RouteConfig

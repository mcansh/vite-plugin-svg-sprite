import { get, route } from "remix/routes"

export const routes = route({
  home: get("/"),
  marks: get("/marks"),
  tools: get("/tools"),
  weather: get("/weather"),
  signals: get("/signals"),
  stream: get("/stream"),
})

export const pages = [
  { id: "home", href: "/", label: "Gallery" },
  { id: "marks", href: "/marks", label: "Field marks" },
  { id: "tools", href: "/tools", label: "Bench tools" },
  { id: "weather", href: "/weather", label: "Weather" },
  { id: "signals", href: "/signals", label: "Signals" },
  { id: "stream", href: "/stream", label: "Stream" },
] as const

export type PageId = (typeof pages)[number]["id"]

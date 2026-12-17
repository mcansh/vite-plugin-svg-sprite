import { get, route } from "remix/routes"

export const routes = route({
  home: get("/"),
  marks: get("/marks"),
  stream: get("/stream"),
  weather: get("/weather"),
  signals: get("/signals"),
})

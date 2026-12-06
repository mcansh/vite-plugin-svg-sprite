import { route } from "remix/routes"

export const routes = route({
  llm: "/llms.txt",
  llmFull: "/llms-full.txt",
  doc: "/*slug",
})

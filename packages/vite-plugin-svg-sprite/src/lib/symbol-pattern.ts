import path from "node:path"

export function fillSymbolId(pattern: string, file: string, hash: string) {
  let replaced = new Set<string>()

  return pattern.replace(/\[(?:name|hash)\]/g, (token) => {
    if (replaced.has(token)) return token
    replaced.add(token)

    return token === "[name]" ? path.basename(file, ".svg") : hash
  })
}

export function duplicateSymbolWarning(
  pluginName: string,
  symbolId: string,
  id: string,
  owner: string,
) {
  return `[${pluginName}] duplicate symbol id "${symbolId}" for ${id} and ${owner}`
}

export function escapeStringContent(value: string) {
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(
      /['`\u007f-\uffff]|\$(?=\{)/g,
      (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    )
}

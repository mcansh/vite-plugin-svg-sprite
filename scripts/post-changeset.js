import fs from "node:fs"
import path from "node:path"

import PackageJson from "@npmcli/package-json"

const __dirname = path.dirname(new URL(import.meta.url).pathname)
const rootDir = path.resolve(__dirname, "..")

const changelogs = fs.globSync("./examples/*/CHANGELOG.md", { cwd: rootDir })

for (let file of changelogs) {
  fs.rmSync(path.resolve(rootDir, file))
}

const packageJsons = fs.globSync("./examples/*/package.json", { cwd: rootDir })

for (let file of packageJsons) {
  let pkg = await PackageJson.load(path.dirname(file))

  if (!pkg.content.version) {
    delete pkg.content.version
    await pkg.save()
  }
}

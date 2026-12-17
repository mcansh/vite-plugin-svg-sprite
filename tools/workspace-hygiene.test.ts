import assert from "node:assert/strict"
import * as fs from "node:fs"
import * as fsp from "node:fs/promises"
import path from "node:path"
import { test } from "node:test"

import { getPackagesSync } from "@manypkg/get-packages"

import oxlintConfig from "../oxlint.config.ts"

const repoRoot = path.resolve(import.meta.dirname, "..")

const globMeta = /[*?[\]{}]/

type ExportValue = string | { [condition: string]: ExportValue }

type PackageManifest = {
  name: string
  private?: boolean
  type?: string
  main?: string
  module?: string
  engines?: Record<string, string>
  peerDependencies?: Record<string, string>
  exports?: ExportValue
  publishConfig?: {
    exports?: ExportValue
  }
}

function expandBraces(pattern: string): string[] {
  let match = /\{([^{}]+)\}/.exec(pattern)

  if (!match) return [pattern]

  let [whole, inner] = match
  let options = (inner ?? "").split(",")

  return options.flatMap((option) => expandBraces(pattern.replace(whole, option)))
}

function collectExportTargets(
  value: ExportValue | undefined,
  pathPrefix = "",
): Array<{ key: string; value: string }> {
  if (value === undefined) return []

  if (typeof value === "string") return [{ key: pathPrefix, value }]

  let results: Array<{ key: string; value: string }> = []

  for (let [key, entry] of Object.entries(value)) {
    let nextPath = pathPrefix ? `${pathPrefix}.${key}` : key

    if (typeof entry === "string") {
      results.push({ key: nextPath, value: entry })
    } else {
      results.push(...collectExportTargets(entry, nextPath))
    }
  }

  return results
}

function findExportConditionKeys(
  value: ExportValue | undefined,
  targetKey: string,
  pathPrefix = "",
): string[] {
  if (!value || typeof value === "string") return []

  let matches: string[] = []

  for (let [key, entry] of Object.entries(value)) {
    let nextPath = pathPrefix ? `${pathPrefix}.${key}` : key

    if (key === targetKey) matches.push(nextPath)
    matches.push(...findExportConditionKeys(entry, targetKey, nextPath))
  }

  return matches
}

test("oxlint override targets match existing repository files", async () => {
  let overrides = oxlintConfig.overrides ?? []
  let missingLiterals: string[] = []
  let emptyOverrides: string[] = []

  for (let override of overrides) {
    let patterns = override.files ?? []
    let matchedAny = false

    for (let pattern of patterns) {
      if (!globMeta.test(pattern)) {
        let fullPath = path.resolve(repoRoot, pattern)

        let exists = await fsp
          .access(fullPath)
          .then(() => true)
          .catch(() => false)

        if (!exists) {
          missingLiterals.push(pattern)
        } else {
          matchedAny = true
        }

        continue
      }

      if (matchedAny) continue

      for (let expanded of expandBraces(pattern)) {
        let matches = fs.globSync(expanded, {
          cwd: repoRoot,
          exclude: (entry) => entry === "node_modules" || entry === ".git" || entry === "dist",
        })

        if (matches.length > 0) {
          matchedAny = true
          break
        }
      }
    }

    if (patterns.length > 0 && !matchedAny) {
      emptyOverrides.push(patterns.join(", "))
    }
  }

  assert.deepEqual(
    missingLiterals,
    [],
    `oxlint.config.ts references deleted files: ${missingLiterals.join(", ")}`,
  )
  assert.deepEqual(
    emptyOverrides,
    [],
    `oxlint.config.ts has overrides matching no files: ${emptyOverrides.join("; ")}`,
  )
})

test("root package.json pnpm --filter targets match existing workspace packages", async () => {
  let rootManifest: { scripts?: Record<string, string> } = JSON.parse(
    await fsp.readFile(path.join(repoRoot, "package.json"), "utf8"),
  )

  let workspaceNames = new Set(
    getPackagesSync(repoRoot).packages.map((pkg) => pkg.packageJson.name),
  )

  let invalidFilters: string[] = []

  for (let [scriptName, command] of Object.entries(rootManifest.scripts ?? {})) {
    for (let match of command.matchAll(/--filter(?:=|\s+)(['"]?)([^\s'"]+)\1/g)) {
      let rawFilter = match[2] ?? ""
      let packageName = rawFilter.replace(/^\.{3}|\.{3}$/g, "")

      if (packageName.startsWith(".") || packageName.startsWith("!")) continue

      if (!workspaceNames.has(packageName)) {
        invalidFilters.push(`scripts.${scriptName}: --filter ${rawFilter}`)
      }
    }
  }

  assert.deepEqual(
    invalidFilters,
    [],
    `root package.json references unknown workspace packages: ${invalidFilters.join(", ")}`,
  )
})

test("publishable packages stay ESM-only with current Node and Vite minimums", async () => {
  let workspace = getPackagesSync(repoRoot)
  let publishable = workspace.packages.filter((pkg) => !pkg.packageJson.private)

  assert.ok(publishable.length > 0)

  for (let pkg of publishable) {
    let manifest: PackageManifest = JSON.parse(
      await fsp.readFile(path.join(pkg.dir, "package.json"), "utf8"),
    )

    let { name } = manifest

    assert.equal(manifest.type, "module", `${name} must declare "type": "module"`)
    assert.equal(manifest.main, undefined, `${name} must not declare a CJS "main" entry`)
    assert.equal(manifest.module, undefined, `${name} must not declare a legacy "module" entry`)
    assert.equal(manifest.engines?.node, ">=22.12.0", `${name} must require Node >=22.12.0`)

    for (let [field, value] of [
      ["exports", manifest.exports],
      ["publishConfig.exports", manifest.publishConfig?.exports],
    ] as const) {
      let requireConditions = findExportConditionKeys(value, "require")
      assert.deepEqual(
        requireConditions,
        [],
        `${name} ${field} must not declare CJS "require" conditions`,
      )

      let cjsTargets = collectExportTargets(value).filter(({ value: target }) =>
        /\.(?:cjs|cts)$/.test(target),
      )

      assert.deepEqual(cjsTargets, [], `${name} ${field} must not expose .cjs or .cts files`)
    }

    if (name === "@mcansh/vite-plugin-inline-svg-sprite") {
      assert.equal(
        manifest.peerDependencies?.vite,
        "^7.0.0-0 || ^8.0.0-0",
        `${name} must require Vite ^7.0.0-0 || ^8.0.0-0`,
      )
    }
  }
})

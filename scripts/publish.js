#!/usr/bin/env node

import { execSync } from "node:child_process"

import { globSync } from "glob"
import { getPrerelease } from "verkit"

const packages = globSync("packages/*", { absolute: true })

function getTaggedVersion() {
  let output = execSync("git tag --list --points-at HEAD").toString().trim()
  return output.replace(/^v/g, "")
}

/**
 * @param {string} dir
 * @param {string} tag
 */
function publish(dir, tag) {
  execSync(`npm publish --access public --tag ${tag} ${dir}`, {
    stdio: "inherit",
  })
}

async function run() {
  // Make sure there's a current tag
  let taggedVersion = getTaggedVersion()
  if (taggedVersion === "") {
    console.error("Missing release version. Tag this commit, then run the publish script.")
    process.exit(1)
  }

  let prerelease = getPrerelease(taggedVersion)?.[0]
  let prereleaseTag = prerelease === undefined ? undefined : String(prerelease)
  let tag = prereleaseTag
    ? prereleaseTag.includes("nightly")
      ? "nightly"
      : prereleaseTag.includes("experimental")
        ? "experimental"
        : prereleaseTag
    : "latest"

  for (let name of packages) {
    publish(name, tag)
  }
}

run().then(
  () => {
    process.exit(0)
  },
  (error) => {
    console.error(error)
    process.exit(1)
  },
)

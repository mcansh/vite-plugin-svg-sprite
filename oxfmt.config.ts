import { defineConfig } from "oxfmt"

import { IGNORE_PATTERNS } from "./oxlint.config.ts"

export default defineConfig({
  ignorePatterns: [...IGNORE_PATTERNS, ".lane/memory/**", ".lane/attic/**"],
  sortImports: true,
  sortPackageJson: true,
  sortTailwindcss: true,
  semi: false,
})

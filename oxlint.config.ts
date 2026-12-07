import cloudflare from "@cloudflare/oxlint-config"
import type { OxlintConfig } from "oxlint"
import { defineConfig } from "oxlint"

export const IGNORE_PATTERNS = [
  ...cloudflare.ignorePatterns,
  ".agent/**",
  ".agents/**",
  ".claude/**",
  ".codex/**",
  ".continue/**",
  ".cursor/**",
  ".gemini/**",
  ".opencode/**",
  ".pi/**",
  ".roo/**",
  ".windsurf/**",
  "**/coverage/**",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "**/build/**",
  "**/dist/**",
  "tools/oxlint/readable-spacing/vendor/**",
] as const satisfies OxlintConfig["ignorePatterns"]

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  jsPlugins: [...cloudflare.jsPlugins, "./tools/oxlint/readable-spacing/index.ts"],
  ignorePatterns: IGNORE_PATTERNS,
  options: {
    typeAware: true,
    reportUnusedDisableDirectives: "error",
  },
  settings: {
    jsdoc: {
      ignorePrivate: true,
      tagNamePreference: {
        return: "return",
        category: "category",
      },
    },
  },
  rules: {
    "readable-spacing/require-readable-spacing": "error",

    // The local rule prefers let inside functions and const at module scope.
    "prefer-const": "off",

    // Adopt these preset rules separately from the tooling migration.
    "@nkzw/no-instanceof": "off",
    curly: "off",
    eqeqeq: "off",
    "import/no-namespace": "off",
    "typescript/array-type": "off",
    "typescript/no-unsafe-argument": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-call": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-unsafe-return": "off",
    "typescript/switch-exhaustiveness-check": "off",
    "unicorn/catch-error-name": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/numeric-separators-style": "off",
    "unicorn/prefer-array-some": "off",
    "unicorn/prefer-optional-catch-binding": "off",
    "unicorn/prefer-string-raw": "off",
    "unicorn/prefer-string-replace-all": "off",
    "unicorn/prefer-top-level-await": "off",
    "unicorn/text-encoding-identifier-case": "off",

    "no-unused-vars": "off",
    "no-unused-expressions": "off",
    "no-useless-escape": "off",
    "no-async-promise-executor": "off",
    "no-control-regex": "off",
    "no-useless-catch": "off",
  },
  overrides: [
    {
      files: [
        "examples/remix-v2/app/entry.server.tsx",
        "scripts/remove-prerelease-changelogs.js",
        "tests/bench-sprite.mjs",
        "tests/compat/smoke.cjs",
      ],
      rules: { "no-console": "off" },
    },
    {
      files: ["examples/remix-v3-pitlane/app/actions/**/*.tsx"],
      rules: {
        "react/display-name": "off",
        "react/no-unknown-property": "off",
      },
    },
    {
      files: ["docs/app/actions/document.tsx"],
      rules: { "react/display-name": "off" },
    },
    {
      files: ["examples/vite/src/app.tsx"],
      rules: { "react/button-has-type": "off" },
    },
    {
      files: [
        "**/*.test.ts",
        "docs/tests/smoke.mjs",
        "examples/remix-v3-pitlane/app/actions/public/lazy-star.tsx",
        "examples/remix-v3-pitlane/app/actions/public/plus-button.tsx",
        "examples/remix-v3-pitlane/tests/vercel.mjs",
        "scripts/remove-prerelease-changelogs.js",
      ],
      rules: { "typescript/no-floating-promises": "off" },
    },
    {
      files: ["examples/react-router/app/routes/home.tsx", "**/*.test.ts"],
      rules: { "typescript/no-misused-promises": "off" },
    },
    {
      files: ["packages/vite-plugin-svg-sprite/register-node-tsx.js"],
      rules: { "typescript/await-thenable": "off" },
    },
    {
      files: ["packages/vite-plugin-svg-sprite/src/lib/svg-sprite.test.ts"],
      rules: {
        "no-promise-executor-return": "off",
        "promise/no-return-in-finally": "off",
        "typescript/no-misused-spread": "off",
        "typescript/no-unsafe-type-assertion": "off",
        "unicorn/prefer-import-meta-properties": "off",
      },
    },
    {
      files: ["tests/compat/smoke.cjs"],
      rules: {
        "typescript/no-require-imports": "off",
        "typescript/use-unknown-in-catch-callback-variable": "off",
      },
    },
    {
      files: ["**/*.{ts,tsx}"],
      plugins: ["typescript", "import"],
      jsPlugins: [
        "./tools/oxlint/remix/interface-pascal-case-plugin.ts",
        "./tools/oxlint/remix/no-typescript-accessibility-plugin.ts",
      ],
      rules: {
        "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
        "typescript/consistent-type-imports": [
          "error",
          { prefer: "type-imports", fixStyle: "separate-type-imports" },
        ],
        "typescript/consistent-type-exports": [
          "error",
          { fixMixedExportsWithInlineTypeSpecifier: false },
        ],
        "import/extensions": ["error", "always", { ignorePackages: true }],
        "import/newline-after-import": "error",
        "remix-interface/interface-pascal-case": "error",
        "remix-typescript/no-typescript-accessibility": "error",
      },
    },
    {
      files: ["**/*.{ts,tsx,js,jsx}"],
      jsPlugins: [
        "./tools/oxlint/remix/prefer-let-locals-plugin.ts",
        "./tools/oxlint/remix/canonical-header-names-plugin.ts",
        "./tools/oxlint/jsx-no-leaked-render-plugin.ts",
      ],
      rules: {
        "remix-jsx/jsx-no-leaked-render": "error",
        "remix-headers/canonical-header-name": "error",
        "remix-style/prefer-const-module-scope": "error",
        "remix-style/prefer-let-locals": "error",
        "no-var": "error",
        "arrow-body-style": ["error", "as-needed"],
      },
    },
    {
      files: ["**/*.test.{ts,tsx,js,jsx}"],
      jsPlugins: ["./tools/oxlint/no-after-close-after-fixture-plugin.ts"],
      rules: {
        "sprite-test/no-after-close-after-fixture": "error",
      },
    },
    {
      // The Cloudflare preset turns this rule off for tests. Keep the error.
      files: [
        "**/*.{test,spec,integration,e2e}.{ts,tsx,mts,cts}",
        "**/__tests__/**/*.{ts,tsx,mts,cts}",
      ],
      rules: { "typescript/no-non-null-assertion": "error" },
    },
  ],
})

# Repository Guidelines

## Project structure

- `packages/vite-plugin-svg-sprite/src/` contains the TypeScript plugin. `index.ts` implements the Vite hooks, `symbol-id.ts` handles symbol IDs, and `file-ops.ts` wraps filesystem operations.
- `examples/` contains plain Vite, Remix, and React Router apps. Sample SVGs live in the apps’ `src/` or `app/assets/` directories.
- Package tests sit beside the source. `tests/compat/` checks the packed plugin, and `tools/oxlint/` holds custom lint rules.

## Build and development commands

Use Nub to select Node 24 and the pnpm version pinned in the root `package.json`. Run these commands from the repository root.

- `pnpm install --frozen-lockfile --strict-peer-dependencies` installs workspace dependencies as CI does.
- `pnpm --filter @mcansh/vite-plugin-svg-sprite build` builds the plugin with tsdown. `pnpm build` builds the workspace.
- After building the plugin, run `pnpm --filter vite-no-remix dev` to try it in the plain Vite example.
- `pnpm format --check` checks formatting with Oxfmt. `pnpm lint` runs Oxlint and applies fixes.

## Coding style

Use two-space indentation, double quotes, and no semicolons in TypeScript. Use camelCase for functions and variables, PascalCase for types and interfaces, and kebab-case for module filenames such as `symbol-id.ts`. Keep type-only imports separate and include extensions on relative imports.

## Testing

Run `pnpm test` to execute `src/index.test.ts` with Node’s built-in test runner. Use descriptive test names and keep package tests in `*.test.ts` files. For sprite changes, exercise the affected Vite dev or build path and assert the emitted symbol URLs or sprite contents. CI checks the packed plugin against Vite 5–8. After building, run `bash tests/compat/check.sh 24 8` for the Node 24 and Vite 8 pairing.

## Commits and pull requests

Use short Conventional Commit subjects, such as `fix(sprite): prefix production sprite URLs with Vite base`. In the PR, describe the behavior change, link the related issue if one exists, and list the checks you ran. Include a screenshot when the change affects an example’s rendered UI. For a publishable package change, add a changeset with `pnpm changeset`.

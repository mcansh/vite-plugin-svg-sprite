# AGENTS.md

`@mcansh/vite-plugin-svg-sprite` turns each imported SVG into a `<use href>` symbol URL and emits one optimized sprite. `packages/vite-plugin-svg-sprite/README.md` is the public contract. A behavior change updates that file in the same change. The root `README.md` is a symlink to it.

## Where the work is

- Plugin source is `packages/vite-plugin-svg-sprite/src/`. `index.ts` owns the Vite hooks. `symbol-id.ts` owns symbol ids. `file-ops.ts` is the filesystem seam tests replace, because `node:fs/promises` exports are not configurable and Oxlint rejects module mocks.
- `client.d.ts` is the hand-written types entry for `virtual:@mcansh/vite-plugin-svg-sprite`. tsdown does not emit it.
- `src/svgstore.d.ts` is copied into `dist` and referenced by the declaration banner in `tsdown.config.ts`.
- Consumer apps are `vite-no-remix` (`examples/basic-vite`), `vite-remix` (`examples/remix`), and `my-react-router-app`.
- `tests/compat` packs the built plugin and smoke-tests it. `tools/oxlint` holds the custom lint rules.
- Rebuild `dist/`. tsdown owns that directory.

## Before editing

Run `lane why <path>` for every file you will change, and keep any constraint it returns. Record a new non-obvious constraint with `lane note` or a `Why:` commit trailer. The workflow is `.agents/skills/lane/SKILL.md`. Change lane memory only through the `lane` commands.

## Invariants

Option defaults and the longer explanation live in the package README. These stay true with that README and the tests.

- A symbol id hashes the icon path relative to the Vite root, using POSIX separators. The same project built from two directories produces the same ids. `[name]` is copied literally, so `$&` stays `$&`. The hash prefix is at least 8 hex characters and grows only to stay unique. Symbols are ordered by Unicode code unit.
- Setting `copyAttrs` replaces `DEFAULT_COPY_ATTRS`.
- During `vite dev`, the sprite is cached and sent with an `ETag`. Deleting an icon removes it from that sprite.
- A production URL uses Vite's resolved `base`. A relative base (`./` or `""`) resolves from the built client module. A server-rendered app on a subpath uses a rooted base such as `/app/`. The page and the sprite stay on the same origin.
- React Router and Remix build the client before the server. The client build writes `<cacheDir>/@mcansh/vite-plugin-svg-sprite/client-build.json`. The server build keeps the client sprite URL for icons already in that sprite and emits a second sprite for the rest. It leaves client files alone. A recorded id counts only when the client sprite contains a `<symbol>` with that id.
- `svgSprite` is the plugin. `createSvgSpritePlugin` and the `logging` option stay as deprecated wrappers. New code uses Vite's `logLevel`.
- The plugin runs on Node 18 and Vite 5, 6, 7, and 8. Local development uses Node 24 and the pnpm pin in the root `package.json`, both selected with Nub. Adopting a newer Node or Vite API includes updating `.github/workflows/tests.yml`.
- `@remix-run/dev@2.17.5` is patched, and `pnpm-workspace.yaml` pins its vulnerable ranges. Read that file and `patches/` before bumping Remix.

## Style

Oxfmt and Oxlint enforce style. The rules agents usually miss:

- No semicolons. Oxfmt also sorts imports.
- `const` at module scope, `let` for locals.
- Separate top-level type imports. Relative imports keep their extensions.
- Interfaces are PascalCase. TypeScript accessibility modifiers are rejected.
- A type assertion other than `as const` carries a `SAFETY:` comment that states the invariant.
- Name parameter and return types. `unknown` is limited to decoding at an I/O boundary, plus a `cause` parameter. The broad `object` type is rejected on function inputs.
- Stub I/O through `fileOps`.

## Done

Work from the repository root. Install with `pnpm install --frozen-lockfile --strict-peer-dependencies`.

A change is done when:

1. `pnpm test` passes. Package tests live beside the source and use Node's test runner.
2. `pnpm --filter @mcansh/vite-plugin-svg-sprite build` passes. The build also runs attw and publint.
3. `pnpm format` and `pnpm lint` pass. Keep the edits they make.
4. A plugin runtime change, after that build, passes `bash tests/compat/check.sh 24 8`. CI repeats the packed smoke test for Node 18–24 and Vite 5–8.
5. A sprite, URL, or SSR change has a test that drives the affected Vite dev or build path and asserts the symbol URL or the sprite contents.
6. A publishable package change includes a changeset from `pnpm changeset`. Changesets version `main`. Day-to-day integration is `dev`.

Commit subjects are short Conventional Commits, such as `fix(sprite): prefix production sprite URLs with Vite base`.

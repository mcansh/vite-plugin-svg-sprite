# Remix 3 + Pitlane

An example of `@mcansh/vite-plugin-inline-svg-sprite` with Remix 3, Vite 8, [Pitlane](https://github.com/pitlane-tools/pitlane), and Nitro.

## What it shows

Pitlane builds the browser and server entries. Nitro runs the Remix fetch handler and serves the built assets locally. `inlineSvgSpriteMiddleware()` inserts the sprite into HTML responses. `/` renders the gallery. `/marks` renders compass, bookmark, camera, and flag. `/stream` flushes a sun icon immediately, then a map icon about a second later. `/weather` renders moon and cloud. `/signals` renders bell and zap. Each response's sprite contains only the symbols that page rendered. The nav links move between those routes. A readout lists the `<symbol>` ids inside `#inline-svg-sprite` and updates when that sprite changes. The lazy star import and the color playground run in the browser.

## Deploy to Vercel

Import the repository and set the project Root Directory to `examples/remix-v3-pitlane`. Enable **Include source files outside of the Root Directory** so Vercel can build the workspace packages. Use Node.js 24 and set `ENABLE_EXPERIMENTAL_COREPACK=1` in the project's build environment so Vercel uses the pnpm version pinned at the workspace root.

The checked-in [Vercel configuration](./vercel.json) builds the example and its workspace dependencies. Vercel sets `VERCEL=1`, which tells Nitro to write the SSR function and static files to `.vercel/output`.

## Develop locally

Install and build from the repository root, then enter the example.

```sh
pnpm install --frozen-lockfile
pnpm --filter '@mcansh/vite-plugin-inline-svg-sprite...' run build
cd examples/remix-v3-pitlane
```

```sh
pnpm dev
pnpm build
pnpm preview
pnpm start
pnpm test
pnpm test:vercel
pnpm typecheck
```

`pnpm build` emits Nitro's Node output in `.output` when run locally. Both `pnpm preview` and `pnpm start` run that build. `pnpm test:vercel` builds with the Vercel preset and checks the generated function and static files.

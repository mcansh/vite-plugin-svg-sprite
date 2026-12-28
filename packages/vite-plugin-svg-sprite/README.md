# @mcansh/vite-plugin-svg-sprite

Vite plugin with three sprite modes on one export, `svgSprite(options)`.

`svgSprite()` writes one external sprite sheet. Each SVG import is that file's URL plus a `#<symbol-id>` fragment. This is the default, so existing `svgSprite()` setups keep the shared sheet.

`svgSprite({ mode: "inline" })` injects the SVG symbols each page uses into one hidden inline sprite. Each SVG import default-exports `href` as `#<symbol-id>`, so `<use>` needs no extra request.

`svgSprite({ mode: "route-sheet" })` writes one external sprite file per route. The file contains the icons that route uses, and its name is a content hash, so routes with the same icons share one cached file.

Follow the [integration guide](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/docs/content/integration.md) for setup and build checks. See the [documentation site source](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/docs) for the Markdown and agent endpoints.

## How a route gets its symbols

In `mode: "inline"`, the plugin records the static import graph of each Vite environment. A production build reads Rollup's `importedIds`. The dev server records static specifiers while it transforms modules. A dynamic `import()` stays out of the parent route and becomes its own set when that module loads.

One assembly pass builds every symbol that appears in the graph. Local definition ids are prefixed from the symbol id, so a symbol keeps the same internal ids when a later route inserts it into a sprite that already holds other symbols. The route helper then emits only the symbols reachable from the module ids you pass.

The hidden sprite is one `<svg id="inline-svg-sprite">` with `aria-hidden="true"` and `style="position:absolute;width:0;height:0;overflow:hidden"`. It is not `display: none`, which would drop `linearGradient`, `clipPath`, and other references inside `<defs>`.

## Install

```sh
npm i -D @mcansh/vite-plugin-svg-sprite
```

The plugin reads SVG files with Node's `node:fs/promises`. Its runtime dependencies include `svgo` and `css-tree`.

## Choose a mode

`mode` is `"sheet"` when omitted.

Use `mode: "inline"` when each document should contain only the symbols it renders. A Vite SPA gets `<svg id="inline-svg-sprite">` in `index.html` from `transformIndexHtml`, in dev and in the build, with no app code. The page follows `type="module"` scripts, including an inline module that Vite rewrites to a proxy URL. A quoted attribute may contain `>`. The walk reads the real `src` attribute, so `data-src` does not replace it. A title such as `İstanbul` before the script does not shift that lookup. A script URL that starts with the configured `base` is looked up without that prefix. A classic script, and a file served from `public/`, stay out of that walk. A dynamic import still calls `ensureSymbols` and skips ids that are already in the sprite. An SSR app can wrap the HTML `Response` with `injectInlineSprite` or, in Remix 3, `inlineSvgSpriteMiddleware()`.

Use the default sheet when every page should reference one cacheable sprite file. The sheet contains every statically imported icon, including symbols that share filters across icons.

Use `mode: "route-sheet"` when each route should keep an external, cacheable sprite, but the file should contain only that route's icons. A private component's icons join its route. A route page that imports two components keeps those components on the route sheet when a router or another fan-out sits above that page. When the server entry imports the route modules directly, a route that itself imports two icon components splits those components onto separate sheets. A component imported by two routes keeps its own smaller sheet, so one route does not download the other's icons. A dynamic `import()` of an SVG stays on that chunk's sheet. A server bundle that imports every route still splits where those routes fan out, so each route keeps its own file. A lazy `import()` of another icon module stays on that chunk's sheet and leaves those eager route sheets separate. A lazy route keeps its private component icons on that route's sheet. An icon-bearing layout beside the router does not collapse those route sheets. A nested layout under that same entry keeps a separate sheet for each route. Identical sprite bytes are emitted once. A client build with `base: "./"` writes each sheet URL relative to the chunk that imports it.

All three modes read the same SVG files, use `@mcansh/svg-sprite-assembler`, and ignore `?raw` and `?url` so those stay Vite asset imports.

## Set up Vite

Add `svgSprite` to the Vite `plugins` array.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [svgSprite({ mode: "inline" })],
})
```

## Set up React Router

Use `reactRouter` from `@react-router/dev/vite`.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { reactRouter } from "@react-router/dev/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [reactRouter(), svgSprite({ mode: "inline" })],
})
```

Wrap the document response in `app/entry.server.tsx` with `injectInlineSprite` from `virtual:@mcansh/vite-plugin-svg-sprite/ssr`. The helper reads `<use href>` and `xlink:href` in the HTML and inserts only those symbols.

## Set the options

`svgSprite({ mode: "inline" })` accepts these options.

| Option            | Default                | Effect                                                       |
| ----------------- | ---------------------- | ------------------------------------------------------------ |
| `symbolId`        | `"icon-[name]-[hash]"` | Id pattern for each symbol.                                  |
| `svgstoreOptions` | `{}`                   | Options for assembling symbols. Your keys override defaults. |

`symbolId` accepts `[name]` and `[hash]`. `[name]` is the SVG file name without `.svg`, copied literally, so a `$` in the name stays. `$&` does not expand. `[hash]` is the first 16 characters of the SHA-512 hex digest of the icon path relative to the Vite root, with POSIX separators. The length is fixed so the client build and the server build agree without a shared sprite file. The plugin replaces the first `[name]` and the first `[hash]`. When two files produce the same symbol id, the plugin logs a warning.

`svgstoreOptions` is applied on top of `{ copyAttrs: DEFAULT_COPY_ATTRS }`. The plugin then sets `isolateLocalIds` to `true`. `DEFAULT_COPY_ATTRS` lists `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, and `stroke-dashoffset`. If you set `copyAttrs`, your array replaces that list. Spread `DEFAULT_COPY_ATTRS` when you still want those attributes. The assembler still copies `viewBox`, `role`, `style`, and ARIA ID references.

Importing only `DEFAULT_COPY_ATTRS` in a Vite 8 client build keeps the plugin implementation and its Node.js dependencies out of the bundle.

Each symbol keeps its own definitions, styles, and animation names. References to local ids are rewritten. Set `svgstoreOptions.renameDefs` to `false` only when a route imports every symbol that shares those ids.

Use `symbolAttrs` to set attributes such as `fill` on each symbol, and use `symbolId` to customize its id. The plugin rejects `svgAttrs` overrides because symbols must also work when loaded independently. It rejects `symbolAttrs.id` overrides so the markup always matches its exported fragment.

```ts
import { DEFAULT_COPY_ATTRS, svgSprite } from "@mcansh/vite-plugin-svg-sprite"

svgSprite({
  mode: "inline",
  symbolId: "icon-[name]-[hash]",
  svgstoreOptions: {
    copyAttrs: [...DEFAULT_COPY_ATTRS, "class"],
  },
})
```

Use Vite's `logLevel` to control plugin logging.

## Use an icon

Import the default export. It is the `href` for `<use>`. `vite/client` types that default as a string.

```tsx
import iconHref from "./icon.svg"

export function Icon() {
  return (
    <svg className="size-4" aria-hidden="true">
      <use href={iconHref} />
    </svg>
  )
}
```

In `mode: "inline"` and `mode: "route-sheet"`, the same module exports `symbolId` when you need the id without the `#`. The default sheet mode exports only the `href`.

Use Vite asset queries such as `?raw` or `?url` to import SVG source or a URL.

### Import icons with a glob

Use `import.meta.glob` with `import: "default"`. Add `eager: true` to make the hrefs available immediately.

```ts
const icons = import.meta.glob<string>("./icons/*.svg", {
  eager: true,
  import: "default",
})

const checkHref = icons["./icons/check.svg"]
```

Omit `eager` to get loader functions. The loaded module calls `ensureSymbols`, which inserts that symbol only when the shared sprite does not already contain its id.

## Add the client types

For the default sheet mode, add `@mcansh/vite-plugin-svg-sprite/client` to `compilerOptions.types`. That entry declares the sheet URL and leaves the SVG module on Vite's default `href` type. `@mcansh/vite-plugin-svg-sprite/sheet/client` declares the same sheet URL.

For `mode: "inline"` and `mode: "route-sheet"`, add `@mcansh/vite-plugin-svg-sprite/inline/client` instead. That entry declares the named `symbolId` export, the inline SSR helper, and `routeSpriteUrl`.

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@mcansh/vite-plugin-svg-sprite/client"]
  }
}
```

You can also add a reference in a declaration file included by the app, such as `vite-env.d.ts`.

```ts
/// <reference types="@mcansh/vite-plugin-svg-sprite/client" />
```

## Node.js and Vite requirements

The plugin requires Node.js 22.12.0 or newer and supports Vite 7 and 8, including prereleases of those majors. The Vite peer range is `^7.0.0-0 || ^8.0.0-0`.

The plugin ships as an ES module. Node.js can load the same build with `import` or `require()`.

## Server rendering

Import `injectInlineSprite` from `virtual:@mcansh/vite-plugin-svg-sprite/ssr`. Pass the HTML `Response`. Non-HTML responses, and HTML that already contains `id="inline-svg-sprite"`, are returned unchanged. Otherwise the helper scans `<use href="#id">` and `xlink:href` and inserts one sprite of the matching symbols.

A response with `content-length` is buffered and the sprite is placed immediately after the opening `<body>` tag. A response without `content-length` is a stream: completed chunks flush immediately, an unfinished tag stays with the next chunk, and the sprite is written immediately before `</body>`. The stream finds that closing tag in the original HTML, so a character such as `İ` before it does not move the insertion. `content-length` is removed or replaced when the body changes.

Remix 3 can use the middleware instead of calling the helper in a component:

```ts
import { inlineSvgSpriteMiddleware } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr"

createRouter({
  middleware: [inlineSvgSpriteMiddleware()],
})
```

`renderInlineSprite(moduleIds)` remains a lower-level escape hatch. Pass root-relative POSIX module ids for the route modules that rendered. The returned string is empty when those modules import no symbols. Otherwise it is the hidden sprite for their static import closure. On the client, that helper returns an empty string.

```tsx
import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr"

export function Layout({ children }: { children: React.ReactNode }) {
  let sprite = renderInlineSprite(["app/routes/home.tsx"])

  return (
    <html lang="en">
      <body>
        <div dangerouslySetInnerHTML={{ __html: sprite }} suppressHydrationWarning />
        {children}
      </body>
    </html>
  )
}
```

On the server, call `renderInlineSprite` after the route modules have loaded. The static import closure includes eager glob imports in dev and build. Lazy imports start a separate closure. Production server builds include the manifest. In the browser, the helper returns an empty string so hydration can keep the existing sprite.

Place the sprite in a container whose children your UI framework leaves in place after hydration. The React example uses `suppressHydrationWarning` because the server supplies the container's initial HTML.

During development, editing an SVG keeps its symbol id and replaces the markup in documents that already contain that symbol. Deleting the file removes the symbol.

A client navigation or lazy chunk evaluates its SVG modules. `ensureSymbols` inserts ids that are missing and leaves ids that are already present. The same id is never inserted twice.

## Route sprite sheets

`svgSprite({ mode: "route-sheet" })` emits `assets/route-sprite-<hash>.svg`. The hash is the first 16 characters of the SHA-256 digest of the assembled sprite, so the client build and the server build name the same file when the bytes match. `<use href>` is that public URL plus `#<symbol-id>`. A standalone client build records its output directory, and a later standalone server build copies every sheet into that directory, including a sheet only the server imports. A server build that runs first leaves the same sheets for the next client build to copy.

The dev server serves the same sheets at `/__route_sheet/<importer-hash>.svg`. Editing an icon keeps its symbol id and changes the sheet body. Deleting the file removes the symbol.

`routeSpriteUrl(moduleIds)` from `virtual:@mcansh/vite-plugin-svg-sprite/route-sheet` returns the sheet URL for those root-relative module ids. It returns an empty string when the ids point at different sheets. In dev, the server reads the live manifest. A client module publishes the current manifest when that module finishes loading if it imports an icon or its load changes the sheet mapping, so `routeSpriteUrl` can return the sheet as soon as a lazy `import()` resolves. The browser helper also reads the manifest module that later route and icon loads reload. Add `@mcansh/vite-plugin-svg-sprite/inline/client` to TypeScript `types` for that function, the default `href` export, and the named `symbolId` export.

`symbolId` uses the same `[name]` and `[hash]` pattern as inline mode, including the fixed 16-character path digest. The plugin sets `isolateLocalIds`, because one icon can be copied into every sheet that uses it. `svgAttrs` are written on the sprite root. The plugin rejects `symbolAttrs.id`.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [svgSprite({ mode: "route-sheet" })],
})
```

```tsx
import iconHref from "./icon.svg"

export function Icon() {
  return (
    <svg>
      <use href={iconHref} />
    </svg>
  )
}
```

## External sprite sheet

`svgSprite` is the file-backed mode. It emits `sprite.svg` by default (`spriteOutputName`), gives every symbol a hash long enough to stay unique, and reuses that sheet from the client build when the server build runs. Import the sheet URL from `virtual:@mcansh/vite-plugin-svg-sprite`. An SVG's default export is the sprite URL plus its fragment. Add `@mcansh/vite-plugin-svg-sprite/client` to TypeScript `types` for that virtual module. `@mcansh/vite-plugin-svg-sprite/inline/client` declares the named `symbolId` export and the SSR helper used by inline mode. Vite's `vite/client` types already declare the SVG default export as a string.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [svgSprite()],
})
```

```tsx
import iconHref from "./icon.svg"

export function Icon() {
  return (
    <svg>
      <use href={iconHref} />
    </svg>
  )
}
```

The default export is the sprite URL plus `#<symbol-id>`. Import `virtual:@mcansh/vite-plugin-svg-sprite` when you need the sheet URL on its own.

## Examples

`examples/remix-v3-pitlane` is a Node app on Remix 3.4.0, Vite 8, and Pitlane `1.0.0-alpha.4`. Nitro runs the Remix fetch handler and packages it for Vercel. It uses `svgSprite({ mode: "route-sheet" })`. `/` renders the gallery. `/marks`, `/tools`, `/weather`, and `/signals` each render a different icon set. `/stream` flushes one icon immediately, then a second icon about a second later. Each page links to the others and lists the external sprite URL and symbol ids for that route. A lazy star loads its own sheet when that module loads. See `examples/remix-v3-pitlane/README.md`.

`examples/react-router` uses `svgSprite({ mode: "inline" })` and wraps the document stream with `injectInlineSprite` in `app/entry.server.tsx`. `/` renders the gallery. `/actions` renders play, pause, and stop. `/status` renders ready, info, and alert. A shared nav links the three pages, and a readout lists the symbols inside `#inline-svg-sprite`.

The other apps under `examples/` are a Vite app and a React Router app.

## Security

Report a vulnerability in private through the [security policy](https://github.com/mcansh/vite-plugin-svg-sprite/security/policy).

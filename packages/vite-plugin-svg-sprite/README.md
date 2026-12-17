# @mcansh/vite-plugin-inline-svg-sprite

Vite plugin with two sprite modes that share icon imports and symbol assembly.

`inlineSvgSprite` injects the SVG symbols each route imports into one hidden inline sprite. Each SVG import exports `href` as `#<symbol-id>`, so `<use>` needs no extra request.

`svgSprite` writes one external sprite sheet and imports each SVG as that file's URL plus a `#<symbol-id>` fragment.

Follow the [integration guide](https://github.com/mcansh/vite-plugin-inline-svg-sprite/blob/main/docs/content/integration.md) for setup and build checks. See the [documentation site source](https://github.com/mcansh/vite-plugin-inline-svg-sprite/tree/main/docs) for the Markdown and agent endpoints.

## How a route gets its symbols

The plugin records the static import graph of each Vite environment. A production build reads Rollup's `importedIds`. The dev server records static specifiers while it transforms modules. A dynamic `import()` stays out of the parent route and becomes its own set when that module loads.

One assembly pass builds every symbol that appears in the graph. Local definition ids are prefixed from the symbol id, so a symbol keeps the same internal ids when a later route inserts it into a sprite that already holds other symbols. The route helper then emits only the symbols reachable from the module ids you pass.

The hidden sprite is one `<svg id="inline-svg-sprite">` with `aria-hidden="true"` and `style="position:absolute;width:0;height:0;overflow:hidden"`. It is not `display: none`, which would drop `linearGradient`, `clipPath`, and other references inside `<defs>`.

## Install

```sh
npm i -D @mcansh/vite-plugin-inline-svg-sprite
```

The plugin reads SVG files with Node's `node:fs/promises`. Its runtime dependencies include `svgo` and `css-tree`.

## Choose a mode

Use `inlineSvgSprite` when each document should contain only the symbols its route imported. The server renders that subset, and the browser inserts symbols that a later navigation or lazy import is missing.

Use `svgSprite` when every page should reference one cacheable sprite file. The sheet contains every statically imported icon, including symbols that share filters across icons.

Both plugins read the same SVG files, use `@mcansh/svg-sprite-assembler`, and ignore `?raw` and `?url` so those stay Vite asset imports. Import `inlineSvgSprite` from `@mcansh/vite-plugin-inline-svg-sprite` or from `@mcansh/vite-plugin-inline-svg-sprite/inline`.

## Set up Vite

Add one plugin to the Vite `plugins` array.

```ts
import { inlineSvgSprite } from "@mcansh/vite-plugin-inline-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [inlineSvgSprite()],
})
```

## Set up React Router

Use `reactRouter` from `@react-router/dev/vite`.

```ts
import { inlineSvgSprite } from "@mcansh/vite-plugin-inline-svg-sprite"
import { reactRouter } from "@react-router/dev/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [reactRouter(), inlineSvgSprite()],
})
```

## Set the options

`inlineSvgSprite` accepts these options.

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
import { DEFAULT_COPY_ATTRS, inlineSvgSprite } from "@mcansh/vite-plugin-inline-svg-sprite"

inlineSvgSprite({
  symbolId: "icon-[name]-[hash]",
  svgstoreOptions: {
    copyAttrs: [...DEFAULT_COPY_ATTRS, "class"],
  },
})
```

Use Vite's `logLevel` to control plugin logging.

## Use an icon

Import the named `href`. Pass it to `<use href>`.

```tsx
import { href as iconHref } from "./icon.svg"

export function Icon() {
  return (
    <svg className="size-4" aria-hidden="true">
      <use href={iconHref} />
    </svg>
  )
}
```

The same module exports `symbolId` when you need the id without the `#`.

Use Vite asset queries such as `?raw` or `?url` to import SVG source or a URL.

### Import icons with a glob

Use `import.meta.glob` with `import: "href"`. Add `eager: true` to make the ids available immediately.

```ts
const icons = import.meta.glob<string>("./icons/*.svg", {
  eager: true,
  import: "href",
})

const checkHref = icons["./icons/check.svg"]
```

Omit `eager` to get loader functions. The loaded module calls `ensureSymbols`, which inserts that symbol only when the shared sprite does not already contain its id.

## Add the client types

Add `@mcansh/vite-plugin-inline-svg-sprite/client` to `compilerOptions.types`.

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@mcansh/vite-plugin-inline-svg-sprite/client"]
  }
}
```

You can also add a reference in a declaration file included by the app, such as `vite-env.d.ts`.

```ts
/// <reference types="@mcansh/vite-plugin-inline-svg-sprite/client" />
```

## Node.js and Vite requirements

The plugin requires Node.js 22.12.0 or newer and supports Vite 7 and 8, including prereleases of those majors. The Vite peer range is `^7.0.0-0 || ^8.0.0-0`.

The plugin ships as an ES module. Node.js can load the same build with `import` or `require()`.

## Server rendering

Import `renderInlineSprite` from `virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr`. Pass root-relative POSIX module ids for the route modules that rendered. The returned string is empty when those modules import no symbols. Otherwise it is the hidden sprite for their static import closure.

```tsx
import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr"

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

## External sprite sheet

`svgSprite` is the file-backed mode. It emits `sprite.svg` by default (`spriteOutputName`), gives every symbol a hash long enough to stay unique, and reuses that sheet from the client build when the server build runs. Import the sheet URL from `virtual:@mcansh/vite-plugin-svg-sprite`. An SVG's default export is the sprite URL plus its fragment. Add `@mcansh/vite-plugin-inline-svg-sprite/sheet/client` to TypeScript `types` for that virtual module and the default SVG export. `@mcansh/vite-plugin-inline-svg-sprite/client` types the inline `href` and `symbolId` exports and the SSR helper.

```ts
import { svgSprite } from "@mcansh/vite-plugin-inline-svg-sprite"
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

`examples/remix-v3-pitlane` is a Node app on Remix 3.4.0, Vite 8, and Pitlane `1.0.0-alpha.4`. Nitro runs the Remix fetch handler and packages it for Vercel. `/` renders the gallery symbols. `/marks` renders a different set. Each page links to the other and lists the `<symbol>` ids currently inside `#inline-svg-sprite`. A lazy star is added on the gallery when that module loads. See `examples/remix-v3-pitlane/README.md`.

The other apps under `examples/` are a Vite app and a React Router app.

## Security

Report a vulnerability in private through the [security policy](https://github.com/mcansh/vite-plugin-inline-svg-sprite/security/policy).

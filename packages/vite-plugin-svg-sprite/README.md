# @mcansh/vite-plugin-svg-sprite

Vite plugin that combines imported SVGs into a single optimized sprite sheet, with each import resolving to a `<use href>`-ready symbol URL.

Follow the [integration guide](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/docs/content/integration.md) for setup and build checks. See the [documentation site source](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/docs) for the Markdown and agent endpoints.

## Why use a sprite

The browser downloads one sprite file and can cache it. Each icon in the page is a symbol URL. The page does not repeat the SVG markup inline.

## Install

```sh
npm i -D @mcansh/vite-plugin-svg-sprite
```

The plugin reads and writes files with Node's `node:fs/promises`. Its runtime dependencies are `svgo`, `css-tree`, and `valibot`.

## Set up Vite

Add `svgSprite` to the Vite `plugins` array.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [svgSprite()],
})
```

## Set up React Router

Use `reactRouter` from `@react-router/dev/vite`.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { reactRouter } from "@react-router/dev/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [reactRouter(), svgSprite()],
})
```

### Use icons in a client loader

SVG imports used by `clientLoader` are included in the client sprite, including when React Router splits the loader into a separate chunk. No extra plugin configuration is required.

Call and await `serverLoader()` to combine server icons with client icons. Return the same data shape your route component expects.

```tsx
import type { Route } from "./+types/home"
import clientIconHref from "./client-icon.svg"
import serverIconHref from "./server-icon.svg"

export function loader() {
  return [serverIconHref]
}

export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  let serverIcons = await serverLoader()
  return [...serverIcons, clientIconHref]
}
```

By default, `clientLoader` runs on client navigations. To run it during initial hydration, set `clientLoader.hydrate = true as const` and export a `HydrateFallback` component. See [React Router's client data guide](https://reactrouter.com/how-to/client-data).

## Set the options

`svgSprite` accepts these options.

| Option             | Default                | Effect                                                                     |
| ------------------ | ---------------------- | -------------------------------------------------------------------------- |
| `spriteOutputName` | `"sprite.svg"`         | Asset name of the sprite file.                                             |
| `symbolId`         | `"icon-[name]-[hash]"` | Id pattern for each symbol.                                                |
| `svgstoreOptions`  | `{}`                   | Options for assembling the sprite. Your keys override the plugin defaults. |

`spriteOutputName` is the file name Vite gives the sprite asset. During `vite dev`, the plugin serves the sprite at `/${assetsDir}/${spriteOutputName}`. The default `assetsDir` is `assets`. A production build can add Vite's asset hash to that file name.

`vite dev` keeps that response until an icon is added, edited, or deleted, and sends an `ETag`. A matching `If-None-Match` gets `304`. Deleting an icon removes it from the dev sprite. When reads for the same icon overlap, a successful read makes the icon available while newer reads are pending. Once a newer read succeeds, an older read cannot replace it. If the icon sources and assembly options are identical after a retransform, Vite dev can reuse the assembled response.

A production build uses Vite's resolved `base`. `base: "/app/"` emits `/app/assets/sprite-[hash].svg`. With `base: "./"` or `base: ""`, client code resolves the sprite URL from the built JavaScript file, so it also works on nested pages. For server-rendered apps deployed under a subpath, use a rooted base such as `/app/` so the server can emit the public sprite URL.

An absolute URL such as `https://app.example.com/static/` works when the page and the sprite share an origin. SVG `<use>` requires a same-origin sprite, including when a CDN sends CORS headers.

`symbolId` accepts `[name]` and `[hash]`. `[name]` is the SVG file name without `.svg`, copied literally, so a `$` in the name stays. `$&` does not expand. `[hash]` is a prefix of the SHA-512 hex digest of the icon path relative to the Vite root, with POSIX separators. The prefix is 8 characters, and longer only when that is what keeps every id in the sprite unique. The plugin replaces the first `[name]` and the first `[hash]`. Symbols are sorted by Unicode code unit, so the sprite does not change under another locale. These ids differ from 0.7.2 and earlier, which hashed the absolute path and used the full digest. A rebuild from another directory now matches. The generated module escapes the URL, so a file name may contain quotes. When two files produce the same symbol id, the plugin logs a warning.

`svgstoreOptions` is applied on top of `{ renameDefs: true, copyAttrs: DEFAULT_COPY_ATTRS }`. `DEFAULT_COPY_ATTRS` lists `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, and `stroke-dashoffset`. If you set `copyAttrs`, your array replaces that list. Spread `DEFAULT_COPY_ATTRS` when you still want those attributes. The plugin always copies `viewBox`, `role`, `style`, and ARIA ID references.

Importing only `DEFAULT_COPY_ATTRS` in a Vite 8 client build keeps the plugin implementation and its Node.js dependencies out of the bundle.

Each symbol keeps its own definitions, styles, and animation names. The plugin rewrites references to local IDs by default. Set `svgstoreOptions.renameDefs` to `false` to keep the original IDs. Browsers that skip stylesheets in an external `<use>` can still use ordinary styles that the plugin inlines. Conditional rules and CSS animations depend on the browser applying the sprite stylesheet. Stylesheets loaded with `@import` retain their original selectors and can affect other icons. Put those rules directly in the icon’s `<style>` element to scope them to that icon.

```ts
import { DEFAULT_COPY_ATTRS, svgSprite } from "@mcansh/vite-plugin-svg-sprite"

svgSprite({
  spriteOutputName: "sprite.svg",
  symbolId: "icon-[name]-[hash]",
  svgstoreOptions: {
    copyAttrs: [...DEFAULT_COPY_ATTRS, "class"],
  },
})
```

Use Vite's `logLevel` to control plugin logging.

## Use an icon

Import an SVG. The default export is the sprite URL plus the symbol id. Pass that string to `<use href>`.

```tsx
import iconHref from "./icon.svg"

export function Icon() {
  return (
    <svg className="size-4" aria-hidden>
      <use href={iconHref} />
    </svg>
  )
}
```

### Import icons with a glob

Use `import.meta.glob` with `import: "default"` to get each SVG's sprite URL. Add `eager: true` to make the URLs available immediately.

```ts
const icons = import.meta.glob<string>("./icons/*.svg", {
  eager: true,
  import: "default",
})

const checkHref = icons["./icons/check.svg"]
```

Omit `eager` to get loader functions that resolve to sprite URLs. See [Vite's glob import guide](https://vite.dev/guide/features.html#glob-import).

In production, changes to a hashed sprite also update the hashes of the JavaScript chunks that link to it.

## Preload the sprite

`virtual:@mcansh/vite-plugin-svg-sprite` exports the sprite URL with no symbol id.
Vite's `assetFileNames` pattern can put the sprite in a directory whose name contains quotes. The virtual module and SVG imports preserve those characters in the URL.

```tsx
import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite"

import type { Route } from "./+types/root"

export const links: Route.LinksFunction = () => [
  { rel: "preload", as: "image", href: spriteUrl, type: "image/svg+xml" },
]
```

## Add the client types

Add `@mcansh/vite-plugin-svg-sprite/client` to `compilerOptions.types` to type the virtual module.

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@mcansh/vite-plugin-svg-sprite/client"]
  }
}
```

You can also add a reference to a declaration file included in your app's TypeScript project, such as `vite-env.d.ts`.

```ts
/// <reference types="@mcansh/vite-plugin-svg-sprite/client" />
```

## Node.js and Vite requirements

The plugin requires Node.js 22.12.0 or newer and supports Vite 7 and 8, including prereleases of those majors. The Vite peer range is `^7.0.0-0 || ^8.0.0-0`.

The plugin ships as an ES module. Node.js can load the same build with `import` or `require()`.

## Server rendering

React Router and Remix build the client before the server. The client build writes `<cacheDir>/@mcansh/vite-plugin-svg-sprite/client-build.json`. The default `cacheDir` is `node_modules/.vite`.

An app builder that builds the server environment before the client ignores client records from earlier builds. The server bundle uses a sprite made from its current SVG imports. The client build publishes that sprite in its output directory, alongside its own sprite when the two differ. When the server asset naming pattern has no content hash or is a function, the plugin gives the server sprite a content-hashed path under `<assetsDir>/svg-sprite-ssr/`.

An app builder that builds the client first, such as React Router 8, can reuse the record from that build. Standalone Vite SSR builds can reuse a valid record from an earlier standalone client build, including when the config includes `builder` options.

The record stores the project root, the client output directory, the emitted sprite file name, and the symbol ids with their source paths. Older records without source paths still match icons by symbol id.

- An icon that is already in the client sprite keeps the client sprite URL. Server HTML and the client bundle then point at the same file.
- An icon imported only by server code goes into a second sprite. The server build copies that sprite into the client output directory.
- If different client and server files produce the same symbol id, the server build warns and puts its icon in the second sprite.
- The server build does not change client files or the client sprite.

The plugin uses the record only when the JSON has the expected fields, the root matches this project, and the recorded sprite is still a file it can read. A recorded id counts only when a `<symbol>` element has that id (XML escapes decoded). Anything else is ignored, and the plugin logs a warning; the server build emits that icon itself. If the client output already has a file at the emitted sprite's name but the bytes differ, that file is replaced. A new client build deletes the previous record at the start of the build, then writes a new record. The plugin ignores an unreadable or invalid record and logs a warning. A record that assigns the same symbol id to multiple paths is invalid.

## Examples

`examples/remix-v3-pitlane` is a Node app on Remix 3.4.0, Vite 8, and Pitlane `1.0.0-alpha.4`. Nitro runs the Remix fetch handler and packages it for Vercel. The sprite plugin turns SVG imports into sprite `<use href>` URLs in server-rendered HTML and client components. See `examples/remix-v3-pitlane/README.md`.

The other apps under `examples/` are a Vite app and a React Router app.

## Security

Report a vulnerability in private through the [security policy](https://github.com/mcansh/vite-plugin-svg-sprite/security/policy).

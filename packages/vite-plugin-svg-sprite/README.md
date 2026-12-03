# @mcansh/vite-plugin-svg-sprite

Vite plugin that combines imported SVGs into a single optimized sprite sheet, with each import resolving to a `<use href>`-ready symbol URL.

## Why use a sprite

The browser downloads one sprite file and can cache it. Each icon in the page is a symbol URL. The page does not repeat the SVG markup inline.

## Install

```sh
npm i -D @mcansh/vite-plugin-svg-sprite
```

The plugin reads and writes files with Node's `node:fs/promises`. Its runtime dependencies are `svgo` and `svgstore`.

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

| Option             | Default                | Effect                                                              |
| ------------------ | ---------------------- | ------------------------------------------------------------------- |
| `spriteOutputName` | `"sprite.svg"`         | Asset name of the sprite file.                                      |
| `symbolId`         | `"icon-[name]-[hash]"` | Id pattern for each symbol.                                         |
| `svgstoreOptions`  | `{}`                   | Options passed to svgstore. Your keys override the plugin defaults. |
| `logging`          | `false`                | Deprecated. Use Vite's `logLevel` instead.                          |

`spriteOutputName` is the file name Vite gives the sprite asset. During `vite dev`, the plugin serves the sprite at `/${assetsDir}/${spriteOutputName}`. The default `assetsDir` is `assets`. A production build can add Vite's asset hash to that file name.

`vite dev` keeps that response until an icon is added, edited, or deleted, and sends an `ETag`. A matching `If-None-Match` gets `304`. Deleting an icon removes it from the dev sprite.

A production build uses Vite's resolved `base`. `base: "/app/"` emits `/app/assets/sprite-[hash].svg`. With `base: "./"` or `base: ""`, client code resolves the sprite URL from the built JavaScript file, so it also works on nested pages. For server-rendered apps deployed under a subpath, use a rooted base such as `/app/` so the server can emit the public sprite URL.

An absolute URL such as `https://app.example.com/static/` works when the page and the sprite share an origin. SVG `<use>` requires a same-origin sprite, including when a CDN sends CORS headers.

`symbolId` accepts `[name]` and `[hash]`. `[name]` is the SVG file name without `.svg`, copied literally, so a `$` in the name stays. `$&` does not expand. `[hash]` is a prefix of the SHA-512 hex digest of the icon path relative to the Vite root, with POSIX separators. The prefix is 8 characters, and longer only when that is what keeps every id in the sprite unique. The plugin replaces the first `[name]` and the first `[hash]`. Symbols are sorted by Unicode code unit, so the sprite does not change under another locale. These ids differ from 0.7.2 and earlier, which hashed the absolute path and used the full digest. A rebuild from another directory now matches. The generated module escapes the URL, so a file name may contain quotes. When two files produce the same symbol id, the plugin logs a warning.

`svgstoreOptions` is applied on top of `{ copyAttrs: DEFAULT_COPY_ATTRS }`. `DEFAULT_COPY_ATTRS` lists `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, and `stroke-dashoffset`. If you set `copyAttrs`, your array replaces that list. Spread `DEFAULT_COPY_ATTRS` when you still want those attributes. svgstore always copies `viewBox`, `aria-labelledby`, and `role`. The published package ships those svgstore types, so fields such as `copyAttrs` are typed.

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

The plugin renames every id and class name in an icon to its symbol id and the name joined by `__`. It updates the references to them: `href`, `url()` in attributes, `style` attributes, and `<style>` elements, `aria-labelledby`, `aria-describedby` and the other ARIA id lists, `begin` and `end`, and id, class, and `[id]` or `[class]` attribute selectors. Icons can't use each other's gradients, clip paths, masks, filters, or styles. With `symbolId: "icon-[name]"`, `id="g"` in `arrow.svg` becomes `id="icon-arrow__g"`. Both parts spell out every character other than an ASCII letter, digit, or `-` as its hex code point between underscores, so two icons or two names never get the same id: `id="my_g"` in `arrow left.svg` becomes `id="icon-arrow_20_left__my_5f_g"`. svgstore's `renameDefs` is always turned off: it only renamed ids in `<defs>` and only updated `fill` and `<use>` references, and it would rename the prefixed ids again.

When `logging` is `true`, the plugin warns that the option is deprecated.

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

## Preload the sprite

`virtual:@mcansh/vite-plugin-svg-sprite` exports the sprite URL with no symbol id.

```tsx
import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite"

import type { Route } from "./+types/root"

export const links: Route.LinksFunction = () => [
  { rel: "preload", as: "image", href: spriteUrl, type: "image/svg+xml" },
]
```

## Add the client types

`client.d.ts` declares that virtual module. The package exports it from `@mcansh/vite-plugin-svg-sprite/client`. Add that name to `compilerOptions.types`.

```json
{
  "compilerOptions": {
    "types": ["vite/client", "@mcansh/vite-plugin-svg-sprite/client"]
  }
}
```

## Supported Vite versions

The peer dependency accepts Vite 5, Vite 6, Vite 7, or Vite 8, including prereleases of those majors. The declared range is `^5.0.0-0 || ^6.0.0-0 || ^7.0.0-0 || ^8.0.0-0`.

## Server rendering

React Router and Remix build the client before the server. The client build writes `<cacheDir>/@mcansh/vite-plugin-svg-sprite/client-build.json`. The default `cacheDir` is `node_modules/.vite`.

The record stores the project root, the client output directory, the emitted sprite file name, and the symbol ids with their source paths. The server build reads that record. Older records without source paths still match icons by symbol id.

- An icon that is already in the client sprite keeps the client sprite URL. Server HTML and the client bundle then point at the same file.
- An icon imported only by server code goes into a second sprite. The server build copies that sprite into the client output directory.
- If different client and server files produce the same symbol id, the server build warns and puts its icon in the second sprite.
- The server build does not change client files or the client sprite.

The plugin uses the record only when the JSON has the expected fields, the root matches this project, and the recorded sprite is still a file it can read. A recorded id counts only when a `<symbol>` element has that id (XML escapes decoded). Anything else is ignored, and the plugin logs a warning; the server build emits that icon itself. If the client output already has a file at the emitted sprite's name but the bytes differ, that file is replaced. A new client build deletes the previous record at the start of the build, then writes a new record. The plugin ignores an unreadable or invalid record and logs a warning.

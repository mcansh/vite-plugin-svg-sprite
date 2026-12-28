# Import an SVG. Render a symbol.

`@mcansh/vite-plugin-svg-sprite` puts the SVG symbols a route imports into one hidden sprite in the document. Each import gives you `#<symbol-id>` for `<use href>`.

## Install and configure

With Node.js 22.12.0 or newer and Vite 7 or 8, install the plugin as a development dependency.

```sh
npm install -D @mcansh/vite-plugin-svg-sprite
```

Import the ES module in `vite.config.ts` and add `svgSprite({ mode: "inline" })` to the existing `plugins` array. Keep your framework plugin in the array.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [svgSprite({ mode: "inline" })],
})
```

## Choose a sprite

`svgSprite()` writes one external `sprite.svg`. `svgSprite({ mode: "inline" })` puts each page's symbols in the document. `svgSprite({ mode: "route-sheet" })` writes a separate cacheable `.svg` for each route, containing only that route's icons. A Vite SPA receives the inline sprite in `index.html` automatically. An SSR app passes the HTML response to `injectInlineSprite`, or uses `inlineSvgSpriteMiddleware()` in Remix 3. `renderInlineSprite(moduleIds)` is the escape hatch when you want to place the inline sprite yourself. All three modes share the assembler. The [plugin reference](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/packages/vite-plugin-svg-sprite/README.md#route-sprite-sheets) covers route sheets and the shared external sheet.

## Render an icon

Save an SVG as `check.svg` next to a component and import its default export.

```tsx
import checkHref from "./check.svg"

export function CheckIcon() {
  return (
    <svg width={24} height={24} aria-hidden="true">
      <use href={checkHref} />
    </svg>
  )
}
```

On the server, render the sprite for the route modules that produced the page. See [server rendering](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/packages/vite-plugin-svg-sprite/README.md#server-rendering).

## Verify the build

1. Start the app's Vite dev server and open the page that renders the icon.
2. Inspect the rendered `<use href>`. It should be a fragment such as `#icon-check-` followed by a hash. The document should contain one `<svg id="inline-svg-sprite">` with a `<symbol>` of that id.
3. Run the app's production build and repeat the check on the initial HTML. A later route or lazy import should add only symbols that are not already in that sprite.

If the icon is blank, confirm the symbol id in `<use>` matches a `<symbol>` inside `#inline-svg-sprite`, and that the sprite is not hidden with `display: none`.

## Use framework examples

- [Vite](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/vite) shows a client-rendered app.
- [React Router](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/react-router) shows server rendering and a lazy import. It wraps the document stream with `injectInlineSprite`. `/` is the gallery, `/actions` renders play, pause, and stop, and `/status` renders ready, info, and alert.
- [Remix 3 with Pitlane](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/remix-v3-pitlane) shows `mode: "route-sheet"` on `/`, `/marks`, `/tools`, `/weather`, `/signals`, and a streamed `/stream` response. Each page links to the others and lists that route's external sprite URL and symbols.
- [Plugin reference](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/packages/vite-plugin-svg-sprite/README.md) covers options, glob imports, and the SSR helper. Add `@mcansh/vite-plugin-svg-sprite/client` to your TypeScript types for the default sheet mode. Inline mode and route-sheet mode use `@mcansh/vite-plugin-svg-sprite/inline/client`.

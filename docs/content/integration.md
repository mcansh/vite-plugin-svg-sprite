# Import an SVG. Render a symbol.

`@mcansh/vite-plugin-svg-sprite` combines imported SVGs into a sprite the browser can cache. Each import gives you a symbol URL you can pass to `<use href>`.

## Install and configure

In an existing Vite 5–8 project, install the plugin as a development dependency.

```sh
npm install -D @mcansh/vite-plugin-svg-sprite
```

Add `svgSprite()` to the existing `plugins` array in `vite.config.ts`. Keep your framework plugin in the array.

```ts
import { svgSprite } from "@mcansh/vite-plugin-svg-sprite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [svgSprite()],
})
```

## Render an icon

Save an SVG as `check.svg` next to a component and import it.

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

Keep the imported string intact, including its `#` fragment. Use `aria-hidden="true"` when nearby text supplies the meaning. Give an icon-only button or link an accessible name.

## Verify the build

1. Start the app's Vite dev server and open the page that renders the icon.
2. Inspect the rendered `<use href>`. Open the SVG URL before the `#` and check for a `<symbol>` with the matching ID.
3. Run the app's production build and repeat the check on the served output. For server rendering, inspect the initial HTML and verify that the deployment serves the referenced sprite from the app's origin.

If the icon is blank, check whether the sprite request returns SVG and contains the expected symbol. For an SSR app deployed under a subpath, use a rooted Vite base such as `/app/`. See [server rendering and asset paths](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/packages/vite-plugin-svg-sprite/README.md#server-rendering).

## Use framework examples

- [Vite](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/vite) shows a client-rendered app.
- [React Router](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/react-router) shows server and client loader imports.
- [Remix 2](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/remix-v2) and [Remix 3 with Pitlane](https://github.com/mcansh/vite-plugin-svg-sprite/tree/dev/examples/remix-v3-pitlane) show server rendering.
- [Plugin reference](https://github.com/mcansh/vite-plugin-svg-sprite/blob/dev/packages/vite-plugin-svg-sprite/README.md) covers options, glob imports, and the virtual sprite URL for preloading. Add `@mcansh/vite-plugin-svg-sprite/client` to your TypeScript types when you use the virtual module.

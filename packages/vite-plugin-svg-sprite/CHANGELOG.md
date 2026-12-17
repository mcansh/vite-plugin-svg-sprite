# @mcansh/vite-plugin-inline-svg-sprite

## 0.9.1

### Patch Changes

- 0ced151: Eliminate top-level side effects in the built bundles. Valibot still validates literal sprite attributes and `output.assetFileNames`, and those schemas are created inside the functions that use them so a partial import does not retain valibot. Importing only `DEFAULT_COPY_ATTRS` in a Vite 8 client build now leaves the sprite plugin and its Node.js dependencies out of the bundle.

## 0.9.0

### Minor Changes

- 4510d22: Require Node.js 22.12.0 or newer and Vite 7 or 8. Upgrade Node.js and Vite before updating the plugin.
- 4510d22: Publish both packages as ES modules. Node.js can load the same build with `import` or `require()`.
- b778e29: Isolate styles and SVG fragment references for each icon in dev and production sprites. Icons can reuse gradient IDs and CSS classes while keeping their own colors, masks, and filters.

  SVG imports still point to the same public symbol IDs. The sprite now keeps `<defs>` inside each symbol and rewrites internal IDs by default. Update CSS selectors, DOM queries, or direct fragment references that depend on the old markup. Set `svgstoreOptions.renameDefs` to `false` to preserve source IDs inside icons.

- 7061e21: Remove the deprecated `logging` option and `createSvgSpritePlugin` export. Use Vite's `logLevel` to control logging, and import `svgSprite` in place of `createSvgSpritePlugin`.

### Patch Changes

- 25a8ada: add homepage field to package.json
- 4510d22: Update Valibot to 1.6.0 in both published packages.
- d4bf212: Include the `svgstoreOptions` type directly in the published ESM and CommonJS declarations. This removes the package's dependency on a separate `svgstore` type shim.
- 2f59bed: Link to the integration guide and documentation site source from the package README.
- 8e6a5ca: Reuse each icon's prepared symbol in the dev server. A one-icon edit prepares that icon again, then the sprite is assembled as before. The dev ETag is still the quoted SHA-256 of the sprite body.
- 2531839: Fix SVG imports through Vite's `import.meta.glob`. Eager imports return sprite symbol URLs, and lazy loaders resolve to them. Include the generated sprite in the build manifest when `build.manifest` is enabled.
- c68b557: Speed up dev icon registration and keep successful SVG reads available while overlapping reads are pending or fail. Reuse the dev sprite response when a retransform leaves its inputs unchanged. Reject client sprite records that assign one symbol ID to multiple paths.
- 00a4d47: Expose `symbolIdsInSprite` for inspecting an existing SVG sprite. The Vite plugin uses it to verify which symbols are available for SSR reuse.
- c68b557: Use explicit runtime schemas for cached sprite build records and callback options.
- 4510d22: Organize the package sources around their existing public entry points, with implementation and tests colocated in src/lib.
- 28edcf9: Include the final sprite URL in production JavaScript chunk hashes so cached chunks do not point to an old sprite after a rebuild.

  Escape quoted sprite asset paths in production builds and preserve the original sprite asset when Vite filters SSR output.

- efa9433: Link the security policy from the readme.
- b8702c6: Ignore client sprite records from earlier builds when a Vite app builder runs the server environment first. Publish the server sprite in the client output so SSR URLs work even when the server and client import different SVGs. React Router 8 builds the client first and can reuse that build's record. Standalone SSR builds can also reuse a valid client record when the config includes builder options.
- e080de9: Mark the package as side-effect free so bundlers can tree-shake unused exports. Importing it only defines the plugin; sprite files are written from Vite hooks.
- 1ad2708: During a build, compute symbol hash prefixes from one sort of the icon digests. A prefix is still the shortest one of at least 8 characters that is not a prefix of another icon's digest.

## 0.8.0

### Minor Changes

- 5c02321: Symbol ids changed. `[hash]` is now an 8 character prefix of the SHA-512 of the root-relative POSIX path, longer only when two icons in the sprite would otherwise collide. Sprite symbols are sorted by code unit. The same project built in another directory, or under another locale, produces the same sprite bytes and the same ids. Ids from 0.7.2 and earlier will not match.

### Patch Changes

- 22a5fc4: Cache the dev sprite until an icon is added, edited, or deleted. The response sends an ETag, and a matching If-None-Match returns 304. Deleting an icon removes it from the dev sprite.
- b1c2dc9: Read and write sprite files with Node's `node:fs/promises`. `fs-extra` is no longer a dependency.
- d79a15a: fix: don't fail when parallel server builds copy the same sprite, and point icons with spaces, parentheses, apostrophes or backticks in their names at the right sprite
- d2c1847: Fix the CommonJS entry point by using Node's built-in SHA-512 hashing for SVG symbol IDs. Update `fs-extra` to 11.4 and remove the unused Chokidar dependency.
- 5ffad2a: fix: reuse a client sprite only when its symbol elements contain the recorded ids, and replace a hashed sprite whose bytes no longer match
- 5f19445: Escape generated icon modules so file names can contain quotes, copy `[name]` literally so `$` patterns stay, and warn when two files share a symbol id.
- 37bb82c: Honor Vite's production base for same-origin sprite URLs, and resolve relative bases from the built client JavaScript so icons work on nested pages.

## 0.7.2

### Patch Changes

- be70f4a: docs: add package description, keywords, and refresh README

  Ship the local svgstore types in the published declarations so `svgstoreOptions` is typed.

- 60f98b3: fix: serve icons that are only imported on the server

  Previously the client and server builds each emitted their own sprite. Icons only imported by server code (e.g. returned from a `loader`) were missing from the client sprite, and server rendered HTML referenced the server build's sprite, which isn't served to the browser. Server builds now point at the client sprite for the icons it has and copy a sprite with the remaining icons into the client build. Server bundles built in parallel no longer leave the sprite url placeholder in their output.

- ba8fc8b: Remove icons from the sprite in `vite build --watch` when their imports are removed.

  SSR builds now warn and emit a standalone sprite when the cached client build record contains invalid JSON or fields, or when the cached sprite path points to a directory.

- 7c712fe: feat: support vite 8
- 0740dc9: Update SVGO to 4.1.0 or later to pick up its security fixes.

## 0.7.1

### Patch Changes

- 04da9b9: split dev middleware out of main plugin to silence
  `context method emitFile() is not supported in serve mode. This plugin is likely not vite-compatible.`
  warning

## 0.7.0

### Minor Changes

- 151437f: move emitFile call to generateBundle, remove buildEnd hook
  removed internal logging option in favor of LOG_LEVEL environment variable

### Patch Changes

- c92a424: chore: refactor deprecation warnings to use Vite logger API

  create a custom logger and set logLevel to “info” when logging: true is set for the plugin

- 90c1605: add vite 7 support
- 0f01e5b: bump internal svgo usage to v4
- 93ffcbc: migrate from tsup to tsdown for bundling

## 0.6.0

### Minor Changes

- bd0715f: add support for vite environment api

## 0.5.0

### Minor Changes

- c8408c2: rename package to `@mcansh/vite-plugin-svg-sprite`
  rename plugin to `svgSprite`
  allow passing additional options to forward to svgstore

### Patch Changes

- 7c4cd7b: extend peerDependencies for vite to include v6

## 0.4.2

### Patch Changes

- f863ed9: remove import assertion as it breaks other tooling

  instead just hardcode the plugin name

## 0.4.1

### Patch Changes

- b67fd78: fix virtual module name

## 0.4.0

### Minor Changes

- 9507fa9: use vite's emitFile to emit consistent file to all builds

  do some post build file transforms to replace the dev sprite name with the actual hashed sprite filename

  sort icons before adding to sprite for consistent hashes

### Patch Changes

- 41f7c0c: re-add virtual module support

## 0.3.0

### Minor Changes

- 9f2e3a5: copy common svg attributes to underlying symbol
- b4955f5: add svgo to minify sprite, re-add hashing to sprite.svg file name, adds a virtual moduel `virtual:vite-svg-sprite-plugin` that returns the sprite url for preloading, etc, adds client.d.ts file for virtual module

### Patch Changes

- 4bf401b: check if output file has hash before attempting to replace

## 0.2.0

### Minor Changes

- f1736bd: feat: remove sprite-[hash], hash symbol name using hasha

## 0.1.6

### Patch Changes

- 847d7f5: hash emitted svg during build
- 26407a9: emitted file name fix

## 0.1.5

### Patch Changes

- 53d9e7e: dont add icon to sprite multiple times
- e26739e: hash emitted svg during build

## 0.1.4

### Patch Changes

- 13f3f80: remove sprite basename check used during development in another app to prevent infinitely adding the sprite when using a different configuration
- d94f845: allow plugin to work with custom assetDir
- 69c264d: update how defaults are set

  rename plugin's returned name

- c0d8736: dont mutate symbolIdPattern, otherwise all symbols will have the same id

## 0.1.3

### Patch Changes

- 4a86394: add missing fs-extra dependency

## 0.1.2

### Patch Changes

- 2fd42d8: rename exported function to `createSvgSpritePlugin`

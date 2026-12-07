# @mcansh/svg-sprite-assembler

## 0.1.0

### Minor Changes

- 4510d22: Publish both packages as ES modules. Node.js can load the same build with `import` or `require()`.
- 00a4d47: Expose `symbolIdsInSprite` for inspecting an existing SVG sprite. The Vite plugin uses it to verify which symbols are available for SSR reuse.
- 4510d22: Require Node.js 22.12.0 or newer for the standalone SVG sprite assembler.
- 4474abc: Publish the SVG sprite assembler as a standalone package with `renderSprite` and `SpriteOptions`.
- 4510d22: Expose the assembler API from the package root. The animation, options, and style-fallback modules are internal.

### Patch Changes

- 25a8ada: add homepage field to package.json
- 4510d22: Update Valibot to 1.6.0 in both published packages.
- 8e6a5ca: Reuse each icon's prepared symbol in the dev server. A one-icon edit prepares that icon again, then the sprite is assembled as before. The dev ETag is still the quoted SHA-256 of the sprite body.
- c68b557: Use explicit runtime schemas for cached sprite build records and callback options.
- 4510d22: Resolve assembler source files automatically in the workspace. Published exports point to compiled JavaScript.
- 4510d22: Organize the package sources around their existing public entry points, with implementation and tests colocated in src/lib.

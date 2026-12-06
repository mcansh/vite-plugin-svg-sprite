# @mcansh/svg-sprite-assembler

## 0.1.0

### Minor Changes

- 00a4d47: Expose `symbolIdsInSprite` for inspecting an existing SVG sprite. The Vite plugin uses it to verify which symbols are available for SSR reuse.
- 4474abc: Publish the SVG sprite assembler as a standalone package with `renderSprite` and `SpriteOptions`.

### Patch Changes

- 8e6a5ca: Reuse each icon's prepared symbol in the dev server. A one-icon edit prepares that icon again, then the sprite is assembled as before. The dev ETag is still the quoted SHA-256 of the sprite body.
- c68b557: Use explicit runtime schemas for cached sprite build records and callback options.

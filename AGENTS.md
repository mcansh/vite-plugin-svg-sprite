# AGENTS.md

`packages/vite-plugin-svg-sprite/README.md` is the public contract. A behavior change updates it in the same change.

Before editing a file, run `lane why <path>` and keep what it returns. Record a non-obvious constraint with `lane note` or a `Why:` trailer. Do not hand-edit `.lane/`. The workflow is `.agents/skills/lane/SKILL.md`.

`createSvgSpritePlugin` and the `logging` option are deprecated. Issues #90 and #91 remove them in the next major. New code uses `svgSprite` and Vite's `logLevel`.

A sprite, URL, or SSR change needs a test that drives the Vite dev or build path and asserts the symbol URL or the sprite contents.

A publishable package change includes a changeset from `pnpm changeset`.

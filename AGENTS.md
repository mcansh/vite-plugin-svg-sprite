# AGENTS.md

`packages/vite-plugin-svg-sprite/README.md` is the public contract. A behavior change updates it in the same change.

Before editing a file, run `lane why <path>` and obey the notes it returns. Record each non-obvious constraint with `lane note add`, and commit the `.lane/` files in the same pull request. Do not record a constraint with a `Why:` trailer. A squash merge never turns that trailer into a note. Never summarize the change in a note. Never hand-edit `.lane/`. Before pushing, run `lane check` and confirm, replace, or retire every stale note. The pull request and the final report list what `lane why`, `lane note`, and `lane check` returned. If `lane` is missing, install it with `curl -fsSL https://lane.lukeed.com | sh`. The command details are in `.agents/skills/lane/SKILL.md`.

A sprite or SSR change needs a test that drives the Vite dev or build path and asserts the inline sprite markup or the `#` symbol id.

A publishable package change includes a changeset from `pnpm changeset`.

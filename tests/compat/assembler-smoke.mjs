import assert from "node:assert/strict"
import { createRequire } from "node:module"

import { renderSprite } from "@mcansh/svg-sprite-assembler"

const require = createRequire(import.meta.url)
const commonJs = require("@mcansh/svg-sprite-assembler")
const icons = [["square", '<svg viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>']]
const sprite = renderSprite(icons)

assert.match(sprite, /<symbol[^>]*\bid="square"/)

assert.equal(commonJs.renderSprite(icons), sprite)

process.stdout.write(
  `Packed assembler rendered a symbol with CommonJS and ESM on ${process.version}.\n`,
)

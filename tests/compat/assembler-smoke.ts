import assert from "node:assert/strict"
import { createRequire } from "node:module"

import { renderSprite } from "@mcansh/svg-sprite-assembler"

const require = createRequire(import.meta.url)
const icons = [["square", '<svg viewBox="0 0 10 10"><path d="M0 0h10v10H0z"/></svg>']] as const
const sprite = renderSprite(icons)

assert.match(sprite, /<symbol[^>]*\bid="square"/)

assert.equal(require("@mcansh/svg-sprite-assembler").renderSprite, renderSprite)

assert.equal(require("@mcansh/svg-sprite-assembler/package.json").sideEffects, false)

process.stdout.write(`Packed assembler rendered a symbol with ESM on ${process.version}.\n`)

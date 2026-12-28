---
"@mcansh/svg-sprite-assembler": patch
---

Store each render cache's prepared icons in one map. `SpriteRenderCache` and `renderSprite` keep the same arguments and return the same sprite. The `svgAttrs` and `symbolAttrs` JSDoc now clarifies that function values receive the previous attribute value.

---
"@mcansh/svg-sprite-assembler": patch
---

Store each render cache's prepared icons in one map. `SpriteRenderCache` and `renderSprite` keep the same arguments and return the same sprite. The `svgAttrs` and `symbolAttrs` descriptions no longer say those values may be functions like jQuery.

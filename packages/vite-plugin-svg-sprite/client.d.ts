declare module "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr" {
  export function renderInlineSprite(moduleIds: readonly string[]): string
}

declare module "*.svg" {
  export let symbolId: string
  export let href: string
}

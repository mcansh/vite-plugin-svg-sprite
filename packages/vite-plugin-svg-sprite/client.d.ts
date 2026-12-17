declare module "virtual:@mcansh/vite-plugin-inline-svg-sprite/ssr" {
  export function renderInlineSprite(moduleIds: readonly string[]): string
  export function injectInlineSprite(response: Response): Promise<Response> | Response
  export function inlineSvgSpriteMiddleware(): (
    context: unknown,
    next: () => Response | Promise<Response>,
  ) => Promise<Response>
}

declare module "*.svg" {
  export let symbolId: string
  export let href: string
}

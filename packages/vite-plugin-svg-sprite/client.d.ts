declare module "virtual:@mcansh/vite-plugin-svg-sprite/ssr" {
  export function renderInlineSprite(moduleIds: readonly string[]): string
  export function injectInlineSprite(response: Response): Promise<Response> | Response
  export function inlineSvgSpriteMiddleware(): (
    context: unknown,
    next: () => Response | Promise<Response>,
  ) => Promise<Response>
}

declare module "*.svg" {
  let href: string
  export default href
  export let symbolId: string
}

declare module "virtual:@mcansh/vite-plugin-svg-sprite" {
  let spriteUrl: string
  export default spriteUrl
}

declare module "*.svg" {
  let href: string
  export default href
}

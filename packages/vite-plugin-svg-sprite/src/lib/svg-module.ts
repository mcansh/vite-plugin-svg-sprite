const svgFile = /\.svg$/

export function isPlainSvgModule(id: string) {
  return svgFile.test(id) && !/[?#]/.test(id)
}

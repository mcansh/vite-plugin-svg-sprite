import * as fs from "node:fs/promises"

// A plain object so tests can replace these methods. Node's fs/promises
// namespace exports are not configurable.
export const fileOps = {
  copyFile(source: string, destination: string) {
    return fs.copyFile(source, destination)
  },
  readFile(file: string, encoding: BufferEncoding) {
    return fs.readFile(file, encoding)
  },
  rename(source: string, destination: string) {
    return fs.rename(source, destination)
  },
}

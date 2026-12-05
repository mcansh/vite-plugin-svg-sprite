import { createHash } from "node:crypto"
import path from "node:path"

export function relativePosixPath(root: string, filePath: string) {
  return path.relative(root, filePath).split(path.sep).join("/")
}

export function symbolDigest(relativePath: string) {
  return createHash("sha512").update(relativePath).digest("hex")
}

/**
 * Shortest prefix of `digest` that is not a prefix of another digest.
 * The prefix is at least 8 hex characters.
 */
export function uniqueHashPrefix(digest: string, others: ReadonlyArray<string>) {
  for (let length = 8; length <= digest.length; length++) {
    let prefix = digest.slice(0, length)
    let collided = false

    for (let other of others) {
      if (other !== digest && other.startsWith(prefix)) {
        collided = true
        break
      }
    }

    if (!collided) return prefix
  }

  return digest
}

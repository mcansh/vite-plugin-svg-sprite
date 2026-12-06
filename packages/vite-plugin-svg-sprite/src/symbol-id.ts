import { createHash } from "node:crypto"
import path from "node:path"

export const MIN_HASH_PREFIX_LENGTH = 8

export function relativePosixPath(root: string, filePath: string) {
  return path.relative(root, filePath).split(path.sep).join("/")
}

export function symbolDigest(relativePath: string) {
  return createHash("sha512").update(relativePath).digest("hex")
}

function sharedPrefixLength(left: string, right: string) {
  let limit = Math.min(left.length, right.length)
  let index = 0

  while (index < limit && left.charCodeAt(index) === right.charCodeAt(index)) index++

  return index
}

function prefixFromShared(digest: string, shared: number) {
  return digest.slice(0, Math.min(digest.length, Math.max(MIN_HASH_PREFIX_LENGTH, shared + 1)))
}

export function uniqueHashPrefix(digest: string, others: readonly string[]) {
  let prefix = prefixFromShared(digest, 0)

  for (let other of others) {
    if (other === digest || !other.startsWith(prefix)) continue
    prefix = prefixFromShared(digest, sharedPrefixLength(digest, other))
  }

  return prefix
}

export function uniqueHashPrefixes(digests: readonly string[]) {
  let unique: string[] = []
  let seen = new Set<string>()

  for (let digest of digests) {
    if (seen.has(digest)) continue
    seen.add(digest)
    unique.push(digest)
  }

  unique.sort()

  let prefixByDigest = new Map<string, string>()

  for (let [index, digest] of unique.entries()) {
    let shared = 0
    let previous = unique[index - 1]
    let next = unique[index + 1]

    if (previous !== undefined) shared = sharedPrefixLength(digest, previous)

    if (next !== undefined) shared = Math.max(shared, sharedPrefixLength(digest, next))
    prefixByDigest.set(digest, prefixFromShared(digest, shared))
  }

  return digests.map((digest) => prefixByDigest.get(digest) ?? digest)
}

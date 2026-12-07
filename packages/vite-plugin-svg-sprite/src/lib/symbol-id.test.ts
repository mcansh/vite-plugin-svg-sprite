import assert from "node:assert/strict"
import { test } from "node:test"

import fc from "fast-check"

import { symbolDigest, uniqueHashPrefix, uniqueHashPrefixes } from "./symbol-id.ts"

test("hash prefixes are unique, stable, and at least 8 characters", () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.string({ minLength: 1, maxLength: 40 }), { minLength: 1, maxLength: 25 }),
      (paths) => {
        let digests = paths.map((file) => symbolDigest(file))
        let prefixes = digests.map((digest) => uniqueHashPrefix(digest, digests))
        assert.equal(new Set(prefixes).size, prefixes.length)

        for (let index = 0; index < digests.length; index++) {
          assert.ok(digests[index]?.startsWith(prefixes[index] ?? ""))
          assert.ok((prefixes[index]?.length ?? 0) >= 8)
        }

        let reversed = [...paths].reverse()
        let reversedDigests = reversed.map((file) => symbolDigest(file))

        let reversedPrefixes = reversedDigests.map((digest) =>
          uniqueHashPrefix(digest, reversedDigests),
        )

        assert.deepEqual(reversedPrefixes, [...prefixes].reverse())
      },
    ),
  )

  let shared = "abcdef01"
  let left = `${shared}${"a".repeat(8)}`
  let right = `${shared}${"b".repeat(8)}`
  let leftPrefix = uniqueHashPrefix(left, [right])
  let rightPrefix = uniqueHashPrefix(right, [left])
  assert.ok(leftPrefix.length > 8)
  assert.notEqual(leftPrefix, rightPrefix)
})

function legacyUniqueHashPrefix(digest: string, others: readonly string[]) {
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

const hexDigit = fc.integer({ min: 0, max: 15 }).map((digit) => digit.toString(16))

test("hash prefixes match the previous scan, including duplicate digests", () => {
  let digest = "abcdef01ffff"
  let other = "abcdef01aaaa"
  let once = legacyUniqueHashPrefix(digest, [other])
  assert.equal(uniqueHashPrefix(digest, [digest, other, digest]), once)
  assert.deepEqual(uniqueHashPrefixes([digest, digest, other]), [
    once,
    once,
    legacyUniqueHashPrefix(other, [digest]),
  ])

  fc.assert(
    fc.property(
      fc.array(
        fc.array(hexDigit, { minLength: 0, maxLength: 128 }).map((digits) => digits.join("")),
        {
          minLength: 0,
          maxLength: 24,
        },
      ),
      (digests) => {
        let batched = uniqueHashPrefixes(digests)

        for (let index = 0; index < digests.length; index++) {
          let digest = digests[index] ?? ""
          let legacy = legacyUniqueHashPrefix(digest, digests)
          assert.equal(uniqueHashPrefix(digest, digests), legacy)
          assert.equal(batched[index], legacy)
        }
      },
    ),
  )
})

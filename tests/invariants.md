# Sprite invariants

## Dev read publication

Each normalized path with active reads has a generation record. A read receives the next sequence number when it starts. Unlink removes the current generation and the icon. A completion can publish only if its generation is still current and its number exceeds the last published number. A failed read cannot publish.

Within a generation, the published number starts at zero. A successful completion either raises it to the read's number or leaves it unchanged. By induction, after each completion it is the maximum sequence number among successful reads in that generation. An older success can publish while newer reads are pending, and a later failure cannot remove its bytes. Unlink makes all reads in the old generation ineligible to publish. Cleanup only removes the same generation after its last read settles. The checks and publication run synchronously in the same JavaScript turn.

The Vite tests fetch the client symbol while an overlapping SSR read is pending and again after that read succeeds or fails. Another property finishes the older read last, with and without unlink, and verifies that the newer bytes remain.

## Hash lookup

Let `d` be a full SHA-512 digest and `p` its first eight characters. The dev hash search starts at `p` and only extends it. Every prefix tested starts with `p`, so an earlier digest outside the `p` bucket fails every `startsWith` check. The bucket preserves insertion order among the earlier digests that could affect the result. Removing the other digests therefore preserves every step of prefix selection. A path keeps its assigned ID and bucket membership across edits and unlinks. This proves equivalence to the former full scan, including the scan's handling of duplicate digests.

Distinct full digests receive distinct hash prefixes during dev registration. If the new prefix equaled an existing prefix, the existing full digest would start with that prefix. The search would have extended it when visiting that digest, a contradiction. The claim requires distinct full digests. It also concerns the hash component, since a custom ID pattern can omit it.

In builds, all strings with a given prefix form a contiguous interval in lexicographic order. If any earlier or later digest shares a prefix with a given digest, the immediate neighbor on that side shares at least the same prefix. The maximum shared prefix therefore comes from one of those neighbors. The batch implementation uses that maximum to choose the shortest unique prefix subject to the eight-character minimum.

## Dev response reuse

The inputs to a dev render are the current map of symbol IDs to winning source bytes and the options that affect assembly. Vite's last transform still decides the winning source when paths share a symbol ID. The assembler sorts distinct IDs, so changing the insertion order of an equivalent map has no effect. The option key includes the current cleanup, copied attribute, and ID-rewriting settings. Attribute maps can execute callbacks, so a render with either attribute map skips response reuse. Given equal source maps and equal option keys, the assembler produces the same body and ETag.

## SSR reuse

`readClientBuildRecord` intersects the recorded IDs with the symbol IDs parsed from the sprite. A reused ID therefore existed in the file at the time of that read. This assumes the file is still served from that path and the recorded path-to-ID mapping is accurate.

A client build creates the path-to-ID map from a map keyed by symbol ID. Each symbol ID appears at most once, and overwriting by path cannot duplicate any value. The record validator now checks that invariant too.

A Vite fixture reproduced the earlier failure. It kept only `icon-shared` in the sprite and mapped both `kept.svg` and `shared.svg` to that ID. The server pointed both imports at `icon-shared` without a warning. A property now generates aliasing paths and checks that the server warns and emits its own icon. The validator still trusts which path owns an existing ID. A bijective mapping that swaps IDs can pass the check.

## Historical coverage

| Behavior                                                                          | Fixes                                                 | Current evidence                                                                                                                                  |
| --------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable, collision-aware IDs and literal filename interpolation                    | `5c02321`, `5f19445`, `1ad2708`                       | Generated filenames, digests, and permutations. Vite fixtures use colliding SHA-512 prefixes across roots and environments.                       |
| Dev cache tracks edits, removals, and current preparation options                 | `22a5fc4`, `8e6a5ca`                                  | Generated render sequences compare cached output with fresh renders. Vite fixtures check ETags, unlink, and externally referenced filters.        |
| Split sprite publication and correct routing of longer runtime IDs                | `60f98b3`, `d79a15a`                                  | Generated runtime ID continuations go through Vite SSR. Publication races and failures have fixed fixtures.                                       |
| Client sprite reuse requires an ID in the actual file and respects build order    | `ba8fc8b`, `5ffad2a`, `b8702c6`                       | Vite fixtures cover malformed records, absent IDs, misleading XML, and client-first and server-first builds. Generated interleavings remain open. |
| Sprite URL changes invalidate chunk hashes, and Vite base applies to emitted URLs | `26407a9`, `37bb82c`, `28edcf9`                       | Generated absolute bases through Vite builds. Fixed fixtures cover relative URLs and changed lazy chunk names.                                    |
| Styles, references, and accessibility attributes stay with their icon             | `b778e29`                                             | SVG and Vite fixtures cover local references, keyframes, layers, and CSS fallback. General equivalence to browser rendering remains open.         |
| Package exports, supported Vite versions, and example deployments                 | `4a86394`, `b67fd78`, `d2c1847`, `e080de9`, `2c7d7fe` | Package structure, packed-consumer, and example build checks.                                                                                     |

Run the regression properties with `pnpm test`. The proofs above cover the dev publication guard and hash selection. The remaining rows describe behavioral checks and gaps.

## Performance baseline

`node --conditions=sprite-source tests/bench-sprite.mjs 6000 [baseline-index.ts]` times first transforms of prewritten SVG files through Vite dev. The optional baseline must have its original sibling sources and workspace dependencies available. The benchmark checks every returned symbol URL and excludes fixture creation, server startup, sprite rendering, and teardown.

With 6,000 transforms per run, the old median was 3,587 ms (3,295–3,988 ms) and the bucketed median was 3,006 ms (2,881–3,322 ms), across five paired runs on Node 24.21.0. A separate baseline CPU profile sampled the per-icon digest scan alongside Vite hooks and filesystem work. At 1,000 transforms the measured ranges overlap substantially.

Add `--revalidate` to time a loopback conditional GET after Vite retransforms an unchanged file. The benchmark first checks that the sprite contains every fixture symbol. The timed request must return `304` with the original ETag. Initial sprite generation and the preceding retransform are outside the timed region.

At 6,000 icons, the previous implementation took a median of 272.92 ms (271.44–335.20 ms), compared with 2.66 ms (1.51–2.99 ms) after the change. These are five paired runs on Node 24.21.0. At 3,000 icons, the corresponding medians were 96.10 ms and 1.30 ms.

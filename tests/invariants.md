# Sprite invariants

## Dev read publication

For a normalized file path, an unfinished read may publish only if no later read or unlink has occurred for that path. Let `T` be the token stored for the path, or `none` when the map has no entry. A start replaces `T` with a fresh token. Unlink sets `T` to `none` and removes the current icon. Completion publishes only when its token equals `T`, and its cleanup clears `T` only under that same condition.

Initially `T = none`. For any read with token `r`, a later start sets `T` to a token distinct from `r`, and unlink clears `T`. Thereafter, completion either preserves `T` or clears it. A later start creates a fresh token, so no transition can restore `r`. Thus `T ≠ r` stays true and the earlier read cannot publish or clear a newer token. The comparison and publish run synchronously in the same JavaScript turn. The proof covers a single normalized path with any number of overlapping reads.

The previous implementation shared one token among overlapping reads. Start reading the original icon and pause after collecting its bytes. Edit the icon, invalidate its Vite module, and let a second transform complete. Resume the first transform. The old implementation serves the original bytes. The Vite property test runs this schedule with generated SVG heights, with and without an intervening unlink.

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

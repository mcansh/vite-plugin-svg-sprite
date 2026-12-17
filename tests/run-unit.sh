#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
# shellcheck source=tests/node-bin.sh
source "$PWD/tests/node-bin.sh"

node_version="${1:?Expected a Node version}"
shift
node_binary="$(node_bin_for "$node_version")"
case "$("$node_binary" --version)" in
  "v$node_version"|"v$node_version".*) ;;
  *)
    echo "Expected Node $node_version, got $("$node_binary" --version)" >&2
    exit 1
    ;;
esac

# Run from the repository root so LCOV paths match the paths in Git.
# Node 22.12 needs the flag to strip TypeScript types.
exec "$node_binary" --experimental-strip-types --test "$@" \
  packages/vite-plugin-svg-sprite/src/lib/runtime-source.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/sprite-html.test.ts \
  packages/vite-plugin-svg-sprite/src/client-types.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/svg-sprite.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/inject-sprite.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/external-sprite.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/route-sheet-manifest.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/route-sheet-sprite.test.ts \
  packages/vite-plugin-svg-sprite/src/lib/symbol-id.test.ts \
  packages/svg-sprite-assembler/src/lib/svg-sprite-assembler.test.ts

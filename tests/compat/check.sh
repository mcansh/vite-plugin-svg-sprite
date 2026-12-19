#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
compat_dir="$PWD/tests/compat"
node_version="${1:?Expected a Node version}"
target="${2:?Expected a Vite major or assembler}"
package="vite-plugin-svg-sprite"
npm_name="vite-plugin-svg-sprite"
smoke_test="smoke.ts"
vite_dir=""

case "$target" in
  7) vite_dir="$compat_dir/node_modules/vite7" ;;
  8) vite_dir="$compat_dir/node_modules/vite" ;;
  assembler)
    package="svg-sprite-assembler"
    npm_name="svg-sprite-assembler"
    smoke_test="assembler-smoke.ts"
    ;;
  *) echo "Unsupported compatibility target: $target" >&2; exit 1 ;;
esac
workspace_dir="$PWD/packages/$package"

fixture="$(mktemp -d "${TMPDIR:-/tmp}/svg-sprite-compat.XXXXXX")"
trap 'rm -rf "$fixture"' EXIT
# shellcheck source=tests/node-bin.sh
source "$PWD/tests/node-bin.sh"
node_binary="$(node_bin_for "$node_version")"
case "$("$node_binary" --version)" in
  "v$node_version"|"v$node_version".*) ;;
  *) echo "Expected Node $node_version" >&2; exit 1 ;;
esac

package_dir="$fixture/node_modules/@mcansh/$npm_name"
mkdir -p "$package_dir"
pnpm --dir "$workspace_dir" pack --out "$fixture/package.tgz"
tar -xzf "$fixture/package.tgz" --strip-components 1 -C "$package_dir"
commonjs_files="$(find "$package_dir/dist" \( -name '*.cjs' -o -name '*.cts' \) -print)"
if [[ -n "$commonjs_files" ]]; then
  echo "Packed $package contains CommonJS files" >&2
  exit 1
fi

dependencies="$(node -p 'Object.keys(require(process.argv[1]).dependencies).join("\n")' "$package_dir/package.json")"
while IFS= read -r dependency; do
  mkdir -p "$(dirname "$fixture/node_modules/$dependency")"
  ln -s "$workspace_dir/node_modules/$dependency" "$fixture/node_modules/$dependency"
done <<< "$dependencies"
if [[ -n "$vite_dir" ]]; then
  ln -s "$vite_dir" "$fixture/node_modules/vite"
fi
cp "$compat_dir/$smoke_test" "$fixture/$smoke_test"
printf '%s\n' '{"type":"module"}' > "$fixture/package.json"
"$node_binary" --experimental-strip-types "$fixture/$smoke_test" "$target"

if [[ -n "$vite_dir" ]]; then
  cat > "$fixture/types.ts" <<'EOF'
import href, { symbolId } from "./icon.svg"
import { renderInlineSprite } from "virtual:@mcansh/vite-plugin-svg-sprite/ssr"
import { routeSpriteUrl } from "virtual:@mcansh/vite-plugin-svg-sprite/route-sheet"
export const values: [string, string, string, string] = [href, symbolId, renderInlineSprite([]), routeSpriteUrl([])]
EOF
  cat > "$fixture/tsconfig.json" <<'EOF'
{
  "compilerOptions": {
    "strict": true,
    "noEmit": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "skipLibCheck": false,
    "types": ["vite/client", "@mcansh/vite-plugin-svg-sprite/inline/client"]
  },
  "files": ["types.ts"]
}
EOF
  "$PWD/node_modules/.bin/tsc" -p "$fixture/tsconfig.json" --pretty false
  cat > "$fixture/sheet-types.ts" <<'EOF'
import href from "./icon.svg"
import spriteUrl from "virtual:@mcansh/vite-plugin-svg-sprite"
export const values: [string, string] = [href, spriteUrl]
EOF
  cat > "$fixture/sheet-tsconfig.json" <<'EOF'
{
  "compilerOptions": {
    "strict": true,
    "noEmit": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "skipLibCheck": false,
    "types": ["vite/client", "@mcansh/vite-plugin-svg-sprite/client"]
  },
  "files": ["sheet-types.ts"]
}
EOF
  "$PWD/node_modules/.bin/tsc" -p "$fixture/sheet-tsconfig.json" --pretty false
fi

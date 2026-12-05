# Anti-slop provenance

The generic plugin in this directory matches the
`skills/install-anti-slop/assets/anti-slop/` snapshot in
[`dmmulroy/anti-slop@63dbb09`](https://github.com/dmmulroy/anti-slop/tree/63dbb09f73438e550a6991dc6d778f979ffbf183/skills/install-anti-slop/assets/anti-slop),
except for two local fixes. An alias body is resolved with only that alias's
type arguments, and a class expression name is scoped to the class. A reducer
`slice` with a static bound is not treated as a growing copy.
The previous vendored files matched
[`dmmulroy/anti-slop@e8100a1`](https://github.com/dmmulroy/anti-slop/tree/e8100a10da49858cfa8d26883d170e9cc8281988/skills/install-anti-slop/assets/anti-slop).

This update brings in scope-aware type alias resolution, fixes to the existing
rules, and three new generic rules. The entry point exports
`no-array-filter-map`, `no-reduce-accumulator-copy`, and
`require-readable-spacing`. The root Oxlint config enables them and the native
`oxc/no-accumulating-spread` companion as errors. The optional Effect plugin is
outside this installation. The vendored spacing rule retains its own
[license](vendor/eslint-stylistic/LICENSE)
and [provenance](vendor/eslint-stylistic/UPSTREAM.md).

Workspace lint and typecheck passed with Oxlint and `@oxlint/plugins` 1.95.0.
The upstream generic RuleTester suites and spacing CLI test passed against
a temporary copy of the installed plugin. The existing repository tooling
tests also passed.
The workspace test suite also passed on Node 26.2.0.

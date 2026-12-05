# JSX conditional rendering rule

`remix-jsx/jsx-no-leaked-render` reports `&&` conditions that can render `0`, `0n`, or `NaN`. Use a ternary or `!!`.

```sh
pnpm --dir tools test
```

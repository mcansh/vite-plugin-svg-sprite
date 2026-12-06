# Vite SVG Sprite documentation site

The site uses Remix 3 for routing and server rendering, Pitlane for the Vite build, and Cloudflare Workers for the runtime.

## Develop and test

Run these commands at the workspace root with Node.js 24.22 or later in the Node 24 release line.

```sh
pnpm install --frozen-lockfile
pnpm --filter svg-sprite-docs dev
```

Build the Worker and run the HTTP smoke test against the production output.

```sh
pnpm --filter svg-sprite-docs build
pnpm --filter svg-sprite-docs test:worker
pnpm --filter svg-sprite-docs preview
```

## Deploy to Cloudflare Workers

Sign in to the intended Cloudflare account and deploy the Worker configured in [cloudflare.config.ts](./cloudflare.config.ts).

```sh
pnpm --filter svg-sprite-docs exec cf auth login
pnpm --filter svg-sprite-docs run deploy
```

Set `VITE_DOCS_ORIGIN` to the public site origin when deploying behind a custom domain or when several hostnames serve the same Worker. Without that setting, each page uses the origin of the incoming request.

For a Git-connected Worker, set the Workers Builds root to the repository root so Cloudflare installs dependencies from the workspace lockfile. Point the production branch at a branch that contains the docs. After the docs merge into `dev`, use `dev` for production builds.

| Workers Builds setting | Value                                                 |
| ---------------------- | ----------------------------------------------------- |
| Root directory         | Repository root                                       |
| Build command          | `pnpm --filter svg-sprite-docs run build`             |
| Deploy command         | `pnpm --filter svg-sprite-docs run deploy --prebuilt` |

## Update the docs

Edit the [integration guide](./content/integration.md) for setup steps and [the plugin README](../packages/vite-plugin-svg-sprite/README.md) for the public contract. The site also reads [the assembler README](../packages/svg-sprite-assembler/README.md). A build uses these same files for HTML, per-page Markdown, and `/llms-full.txt`. The site exposes an index at `/llms.txt`.

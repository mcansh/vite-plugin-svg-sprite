---
id: 01MAZ0Z9B5CAD9Z85VS895YZS4
anchor: '@file'
created: 2026-12-28T19:10:26Z
norm: '1'
---

The docs deploy script runs cf deploy. cf 1.4.0 requires a stable @cloudflare/vite-plugin release satisfying ^2.0.0 even when a Vite plugin prerelease can build and preview the Worker. Validate catalog changes to this pair with pnpm --filter svg-sprite-docs run deploy --dry-run --no-provision.

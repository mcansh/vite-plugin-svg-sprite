# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers adding SVG icons to a Vite project use the docs to get the plugin running and verify the result. Developers returning for configuration details use the plugin and assembler references.

## Product Purpose

Help a reader install the plugin, configure Vite, render an icon, and check that the page's inline sprite contains that symbol.

## Capabilities and Constraints

The plugin injects the SVG symbols a route imports into one hidden inline sprite and exports `#` ids for SVG `<use>`. The docs run on Remix 3 and Pitlane on Cloudflare Workers. The package READMEs are the reference sources. Markdown pages and `llms.txt` serve the same documentation to coding agents.

## Evidence on Hand

The quickstart is in `docs/content/integration.md`. The package READMEs document the plugin and assembler. The `examples/` directory contains runnable framework examples.

import { href as mapHref } from "heroicons/24/outline/map.svg"
import { href as sunHref } from "lucide-static/icons/sun.svg"

import { stylesheetHref } from "#app/assets.ts"

const encoder = new TextEncoder()

export const STREAM_CHUNK_DELAY_MS = 950

const readoutScript = `
const count = document.getElementById("sprite-symbol-count");
const list = document.getElementById("sprite-symbol-ids");

function symbolIds() {
  const root = document.getElementById("inline-svg-sprite");
  if (!root) return [];
  const ids = [];
  for (const symbol of root.querySelectorAll("symbol")) {
    if (symbol.id) ids.push(symbol.id);
  }
  ids.sort();
  return ids;
}

let published = "";

function publish() {
  const ids = symbolIds();
  const next = ids.join("\\n");
  if (next === published) return;
  published = next;
  if (count) count.textContent = String(ids.length);
  if (!list) return;
  list.replaceChildren();
  for (const id of ids) {
    const item = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = id;
    item.append(code);
    list.append(item);
  }
}

publish();
if (typeof MutationObserver !== "undefined") {
  new MutationObserver(publish).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["id"],
  });
}
`

function firstChunk() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SVG Sprite Gallery</title>
  <link rel="stylesheet" href="${stylesheetHref}" />
</head>
<body>
  <nav class="route-nav" aria-label="Pages">
    <a href="/">Gallery</a>
    <a href="/marks">Field marks</a>
    <a href="/stream" aria-current="page">Stream</a>
    <a href="/weather">Weather</a>
    <a href="/signals">Signals</a>
  </nav>
  <main class="gallery">
    <header class="gallery-header">
      <div class="gallery-intro">
        <p class="package-name">vite-plugin-inline-svg-sprite</p>
        <h1>Streamed marks</h1>
        <p id="stream-first">The first chunk is already on the wire.</p>
      </div>
    </header>
    <section class="panel" aria-labelledby="first-mark">
      <h2 id="first-mark">First chunk</h2>
      <ul class="mark-list">
        <li>
          <svg width="28" height="28" aria-hidden="true"><use href="${sunHref}" /></svg>
          <span>Sun</span>
        </li>
      </ul>
    </section>
  </main>
  <section class="panel sprite-readout" aria-labelledby="sprite-readout">
    <h2 id="sprite-readout">Symbols in the sprite</h2>
    <p><output id="sprite-symbol-count">0</output> symbols in <code>#inline-svg-sprite</code></p>
    <ul id="sprite-symbol-ids"></ul>
  </section>
  <script>${readoutScript}</script>
`
}

function secondChunk() {
  return `  <section class="panel" aria-labelledby="second-mark">
    <h2 id="second-mark">Second chunk</h2>
    <p id="stream-second">This chunk waited on the server.</p>
    <ul class="mark-list">
      <li>
        <svg width="28" height="28" aria-hidden="true"><use href="${mapHref}" /></svg>
        <span>Map</span>
      </li>
    </ul>
  </section>
</body>
</html>
`
}

export function streamResponse() {
  let stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(firstChunk()))
      await new Promise((resolve) => {
        setTimeout(resolve, STREAM_CHUNK_DELAY_MS)
      })
      controller.enqueue(encoder.encode(secondChunk()))
      controller.close()
    },
  })

  return new Response(stream, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  })
}

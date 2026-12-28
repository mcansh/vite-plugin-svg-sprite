import mapHref from "heroicons/24/outline/map.svg"
import sunHref from "lucide-static/icons/sun.svg"

import { stylesheetHref } from "#app/assets.ts"
import { pages } from "#app/routes.ts"

const encoder = new TextEncoder()

export const STREAM_CHUNK_DELAY_MS = 950

const sheetUrl = sunHref.slice(0, sunHref.indexOf("#"))

const navLinks = pages
  .map(
    (page) =>
      `<a href="${page.href}"${page.id === "stream" ? ' aria-current="page"' : ""}>${page.label}</a>`,
  )
  .join("\n    ")

const readoutScript = `
const count = document.getElementById("sprite-symbol-count");
const list = document.getElementById("sprite-symbol-ids");
const files = document.getElementById("sprite-file-symbols");

function referenced() {
  const ids = [];
  for (const use of document.querySelectorAll("use")) {
    const href = use.getAttribute("href") || "";
    const hash = href.indexOf("#");
    if (hash > 0) ids.push(href.slice(hash + 1));
  }
  ids.sort();
  return ids;
}

function renderList(node, ids) {
  if (!node) return;
  node.replaceChildren();
  for (const id of ids) {
    const item = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = id;
    item.append(code);
    node.append(item);
  }
}

let seenIds = "";
let seenFiles = "";

async function publish() {
  const ids = referenced();
  const idKey = ids.join("\\n");
  if (idKey !== seenIds) {
    seenIds = idKey;
    if (count) count.textContent = String(ids.length);
    renderList(list, ids);
  }
  const sheet = document.getElementById("sprite-sheet-url");
  const url = sheet && sheet.getAttribute("href");
  if (!url || !files) return;
  try {
    const response = await fetch(url);
    if (!response.ok) return;
    const text = await response.text();
    const loaded = [];
    for (const match of text.matchAll(/<symbol\\b[^>]*\\bid="([^"]+)"/g)) {
      if (match[1]) loaded.push(match[1]);
    }
    loaded.sort();
    const fileKey = loaded.join("\\n");
    if (fileKey === seenFiles) return;
    seenFiles = fileKey;
    renderList(files, loaded);
  } catch {
    return;
  }
}

publish();
if (typeof MutationObserver !== "undefined") {
  new MutationObserver(() => { publish(); }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["href"],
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
    ${navLinks}
  </nav>
  <main class="gallery">
    <header class="gallery-header">
      <div class="gallery-intro">
        <p class="package-name">vite-plugin-svg-sprite</p>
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
    <h2 id="sprite-readout">Route sprite sheets</h2>
    <p><output id="sprite-sheet-count">1</output> external sprite sheet on this page, referencing <output id="sprite-symbol-count">1</output> symbol.</p>
    <ul id="sprite-sheet-urls"><li><a id="sprite-sheet-url" href="${sheetUrl}">${sheetUrl}</a></li></ul>
    <h3>Referenced on this page</h3>
    <ul id="sprite-symbol-ids"><li><code>${sunHref.slice(sunHref.indexOf("#") + 1)}</code></li></ul>
    <h3>Symbols in the fetched file</h3>
    <ul id="sprite-file-symbols"></ul>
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

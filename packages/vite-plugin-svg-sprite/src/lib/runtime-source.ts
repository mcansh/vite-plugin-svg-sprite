import { INLINE_SPRITE_ID, INLINE_SPRITE_STYLE, SVG_NS, XLINK_NS } from "./sprite-html.ts"

export const runtimeSource = `
const INLINE_SPRITE_ID = ${JSON.stringify(INLINE_SPRITE_ID)};
const INLINE_SPRITE_STYLE = ${JSON.stringify(INLINE_SPRITE_STYLE)};
const SVG_NS = ${JSON.stringify(SVG_NS)};
const XLINK_NS = ${JSON.stringify(XLINK_NS)};

function activeDocument(doc) {
  return doc ?? globalThis.document;
}

function spriteRoot(doc) {
  let existing = doc.getElementById(INLINE_SPRITE_ID);

  if (existing) return existing;

  let root = doc.createElementNS(SVG_NS, "svg");
  root.id = INLINE_SPRITE_ID;
  root.setAttribute("xmlns", SVG_NS);
  root.setAttribute("xmlns:xlink", XLINK_NS);
  root.setAttribute("aria-hidden", "true");
  root.setAttribute("focusable", "false");
  root.setAttribute("style", INLINE_SPRITE_STYLE);
  (doc.body ?? doc.documentElement).prepend(root);

  return root;
}

function parseSymbol(doc, markup) {
  let host = doc.createElementNS(SVG_NS, "svg");
  host.innerHTML = markup;
  let symbol = host.firstElementChild;

  if (!symbol) throw new Error("Inline SVG symbol markup is empty");

  return symbol;
}

function insideSprite(node, root) {
  let current = node;

  while (current) {
    if (current === root) return true;
    current = current.parentElement;
  }

  return false;
}

export function ensureSymbols(symbols, doc) {
  let current = activeDocument(doc);

  if (!current || symbols.length === 0) return;

  let root = spriteRoot(current);

  for (let symbol of symbols) {
    let existing = current.getElementById(symbol.id);

    if (existing && insideSprite(existing, root)) continue;
    root.append(parseSymbol(current, symbol.markup));
  }
}

export function replaceSymbol(id, markup, doc) {
  let current = activeDocument(doc);

  if (!current) return;

  let root = spriteRoot(current);
  let next = parseSymbol(current, markup);
  let existing = current.getElementById(id);

  if (existing && insideSprite(existing, root)) existing.replaceWith(next);
  else root.append(next);
}

export function removeSymbol(id, doc) {
  let current = activeDocument(doc);

  if (!current) return;

  let root = current.getElementById(INLINE_SPRITE_ID);

  if (!root) return;

  let existing = current.getElementById(id);

  if (existing && insideSprite(existing, root)) existing.remove();
}

if (import.meta.hot) {
  import.meta.hot.on("inline-svg-sprite:remove", (data) => {
    removeSymbol(data.id);
  });
  import.meta.hot.on("inline-svg-sprite:replace", (data) => {
    replaceSymbol(data.id, data.markup);
  });
}
`

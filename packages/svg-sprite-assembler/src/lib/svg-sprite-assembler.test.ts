import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"

import * as css from "css-tree"
import fc from "fast-check"
import { optimize, querySelectorAll } from "svgo"

import { renderSprite, renderSymbolMarkup, SpriteRenderCache, symbolIdsInSprite } from "../index.ts"

function spriteIcon(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">${content}</svg>`
}

test("symbol inspection returns decoded IDs from symbol elements", () => {
  let sprite = spriteIcon(
    '<symbol id="a&amp;b"/><symbol id=""/><path id="path"/><!-- <symbol id="comment"/> -->',
  )

  assert.deepEqual(symbolIdsInSprite(sprite), new Set(["a&b"]))
})

test("one symbol keeps its id when it is prepared on its own", () => {
  let markup = renderSymbolMarkup(
    "flag",
    spriteIcon(
      '<defs><symbol id="inner"><path d="M0 0h2v2z"/></symbol></defs><use href="#inner"/>',
    ),
    { isolateLocalIds: true },
  )

  assert.match(markup, /^<symbol\b/)
  assert.match(markup, /id="flag"/)
  assert.doesNotMatch(markup, /^<svg\b/)
  assert.match(markup, /<use href="#[^"]+"/)
})

test("symbol inspection returns an empty set for malformed SVG", () => {
  assert.deepEqual(symbolIdsInSprite('<svg><symbol id="valid"/></svgg>'), new Set())
})

test("a render cache matches fresh renders after edits, removals, and option changes", () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.integer({ min: 1, max: 90 }), { minLength: 3, maxLength: 10 }),
      ([before, after, ...otherWidths]) => {
        assert.ok(before !== undefined && after !== undefined)

        let icon = (width: number) =>
          spriteIcon(`<path d="M0 0h${width}"/>`).replace("<svg ", '<svg fill="#123" ')

        let other = otherWidths.map((width) => [`other-${width}`, icon(width)] as const)
        let original = [["edited", icon(before)], ...other] as const
        let changed = [["edited", icon(after)], ...other] as const
        let cache = new SpriteRenderCache()
        let withFill = { copyAttrs: ["fill"] }
        let withoutFill = { copyAttrs: false }

        let first = renderSprite(original, withFill, cache)
        assert.equal(first, renderSprite(original, withFill))
        assert.equal(renderSprite(original, withFill, cache), first)
        assert.match(first, /<symbol[^>]*fill="#123"/)

        let next = renderSprite(changed, withFill, cache)
        assert.equal(next, renderSprite(changed, withFill))
        assert.notEqual(next, first)
        assert.match(next, new RegExp(`<symbol[^>]*id="edited"[^>]*><path d="M0 0h${after}"/>`))
        let dropped = renderSprite(other, withFill, cache)
        assert.equal(dropped, renderSprite(other, withFill))
        assert.doesNotMatch(dropped, /id="edited"/)

        let noFill = renderSprite(other, withoutFill, cache)
        assert.equal(noFill, renderSprite(other, withoutFill))
        assert.doesNotMatch(noFill, /fill="#123"/)
      },
    ),
  )
})

test("cached symbols reapply attribute callbacks to the source attributes", () => {
  let icon = spriteIcon('<path d="M0 0h1v1z"/>').replace("<svg ", '<svg aria-label="source" ')
  let entries = [["icon", icon]] satisfies [string, string][]
  let cache = new SpriteRenderCache()
  let label = "first"

  let options = {
    copyAttrs: ["aria-label"],
    symbolAttrs: { "aria-label": (previous: string | undefined) => `${previous} ${label}` },
  }

  let first = renderSprite(entries, options, cache)
  assert.match(first, /aria-label="source first"/)

  label = "second"
  let next = renderSprite(entries, options, cache)
  assert.match(next, /aria-label="source second"/)
  assert.equal(next, renderSprite(entries, options))
})

test("cached symbols are optimized with the current inherited root attributes", () => {
  let icon = spriteIcon('<path fill="#000" d="M0 0h5v5z"/>')
  let entries = [["icon", icon]] satisfies [string, string][]
  let cache = new SpriteRenderCache()
  let fill = "#000"
  let options = { svgAttrs: { fill: () => fill } }
  let first = renderSprite(entries, options, cache)
  assert.doesNotMatch(first, /<path[^>]*fill=/)

  fill = "#f00"
  let next = renderSprite(entries, options, cache)
  assert.match(next, /<path[^>]*fill="#000"/)
  assert.equal(next, renderSprite(entries, options))
})

test("renderSprite uses the default options when omitted", () => {
  let entries = [["icon", spriteIcon('<path d="M0 0h1v1z"/>')]] satisfies [string, string][]
  assert.equal(renderSprite(entries), renderSprite(entries, {}))
})

test("standalone sprites restore missing SVG namespaces after applying root options", () => {
  let icon = spriteIcon('<path id="tile" d="M0 0h1v1z"/><use xlink:href="#tile"/>').replace(
    "<svg ",
    '<svg xmlns:xlink="http://www.w3.org/1999/xlink" ',
  )

  for (let namespace of [null, ""]) {
    let sprite = renderSprite([["icon", icon]], {
      svgAttrs: { xmlns: namespace, "xmlns:xlink": namespace },
    })

    assert.match(sprite, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
    assert.match(sprite, /xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/)
  }
})

test("mixed styles preserve the default fill without overriding conditional CSS", () => {
  let icon = spriteIcon(`<style>
    .square { fill:red }
    @media (prefers-color-scheme:dark) { .square { fill:blue } }
  </style><rect class="square" width="20" height="20" style="fill:green"/>`)

  let sprite = renderSprite([["icon", icon]], { cleanSymbols: true })
  assert.match(sprite, /<rect [^>]*fill="red"/)
  assert.match(sprite, /@media[^{}]+\{[^{}]+\{fill:blue\}/)
  assert.doesNotMatch(sprite, /<rect [^>]*style=/)
})

test("attribute selectors still match rewritten fragment links", () => {
  let icon = spriteIcon(`<style>@supports (fill:red) { [href="#tile"] { fill:red } }</style>
    <defs><rect id="tile" width="20" height="20"/></defs><use href="#tile"/>`)

  let output = renderSprite(
    [
      ["left", icon],
      ["right", icon],
    ],
    {},
  )

  optimize(output, {
    plugins: [
      {
        name: "inspectFragmentSelectors",
        fn(root) {
          let [left, right] = querySelectorAll(root, "use")
          assert.ok(left?.type === "element" && right?.type === "element")
          assert.notEqual(left.attributes.href, right.attributes.href)

          let selectors = querySelectorAll(root, "style").flatMap((style) => {
            assert.equal(style.type, "element")

            let source = style.children
              .map((child) => (child.type === "text" || child.type === "cdata" ? child.value : ""))
              .join("")

            let rule = css.find(css.parse(source), (node) => node.type === "Rule")
            assert.ok(rule?.type === "Rule" && rule.prelude)

            return querySelectorAll(root, css.generate(rule.prelude))
          })

          assert.deepEqual(selectors, [left, right])
        },
      },
    ],
  })
})

test("presentation attribute selectors still match when fragment URLs are rewritten", () => {
  let icon = spriteIcon(`<style>
    @supports (fill:red) { [fill="url(#paint)"] { opacity:.25 } [fill="red"] { opacity:.5 } }
  </style><defs><linearGradient id="paint"/></defs>
    <rect fill="url(#paint)" width="20" height="20"/><rect fill="red" width="10" height="10"/>`)

  let output = renderSprite([["icon", icon]], {})
  optimize(output, {
    plugins: [
      {
        name: "inspectPresentationSelectors",
        fn(root) {
          let [gradient] = querySelectorAll(root, "linearGradient")
          let [first, second] = querySelectorAll(root, "rect")
          let [style] = querySelectorAll(root, "style")
          assert.ok(
            gradient?.type === "element" && first?.type === "element" && style?.type === "element",
          )
          assert.equal(first.attributes.fill, `url(#${gradient.attributes.id})`)

          let source = style.children
            .map((child) => (child.type === "text" || child.type === "cdata" ? child.value : ""))
            .join("")

          let matches = css
            .findAll(css.parse(source), (node) => node.type === "Rule")
            .map((node) => {
              assert.ok(node.type === "Rule" && node.prelude)

              return querySelectorAll(root, css.generate(node.prelude))
            })

          assert.deepEqual(matches, [[first], [second]])
        },
      },
    ],
  })
})

test("animation names in local variables and fallbacks resolve to the icon's keyframes", () => {
  let icon = spriteIcon(`<style>
    rect { --motion:pulse; --effect:var(--motion,pulse); animation:1s var(--effect) paused both; }
    @keyframes pulse { from,to { fill:red } }
  </style><rect width="20" height="20" style="animation-name:var(--other,pulse)"/>`)

  let sprite = renderSprite([["icon", icon]], {})
  let keyframes = sprite.match(/@keyframes ([\w-]+)/)?.[1]
  assert.ok(keyframes)
  assert.match(sprite, /--motion:pulse/)

  let seed = Array.from(sprite.matchAll(/(--[\w-]+):([\w-]+)/g)).find(
    (match) => match[2] === keyframes,
  )?.[1]

  assert.ok(seed)
  assert.ok(sprite.includes(`var(${seed},var(--motion,${keyframes}))`))
  assert.ok(sprite.includes(`animation-name:var(--other,${keyframes})`))
})

test("an animation name with no matching keyframes stays unchanged", () => {
  let icon = spriteIcon(`<style>
    @keyframes pulse { from,to { fill:red } }
    rect { animation-name: missing }
  </style><rect width="20" height="20"/>`)

  let sprite = renderSprite([["icon", icon]])

  assert.match(sprite, /animation-name:missing/)
  assert.match(sprite, /@keyframes [\w-]+/)
})

test("quoted animation names still refer to their rewritten keyframes", () => {
  let icon = spriteIcon(`<style>
    @keyframes "pulse red" { from,to { fill:red } }
    rect { animation-name:"pulse red" }
  </style><rect width="20" height="20"/>`)

  let sprite = renderSprite([["icon", icon]])
  let name = sprite.match(/@keyframes &quot;([\w-]+)&quot;/)?.[1]

  assert.ok(name)
  assert.notEqual(name, "pulse red")
  assert.ok(sprite.includes(`animation-name:&quot;${name}&quot;`))
})

test("encoded fragment links resolve and malformed escapes stay literal", () => {
  let icon = spriteIcon(`
    <defs><path id="café" d="M1 0h3v3z"/></defs>
    <use href="#caf%C3%A9"/><use href="#bad%zz"/>`)

  let sprite = renderSprite([["icon", icon]])
  let id = sprite.match(/<path id="([^"]+)"/)?.[1]

  assert.ok(id)
  assert.notEqual(id, "café")
  assert.ok(sprite.includes(`<use href="#${id}"/>`))
  assert.ok(sprite.includes('<use href="#bad%zz"/>'))
})

test("SMIL animation values keep local SVG fragment targets", () => {
  let icon = spriteIcon(`<linearGradient id="paint"><stop stop-color="red"/></linearGradient>
    <rect width="20" height="20"><animate attributeName="fill" values="url(#paint);red;url(#paint)" dur="1s"/></rect>`)

  let sprite = renderSprite([["icon", icon]], {})
  let id = sprite.match(/<linearGradient id="([^"]+)"/)?.[1]
  assert.ok(id)
  assert.ok(sprite.includes(`values="url(#${id});red;url(#${id})"`))
})

test("SMIL href animation and timing follow rewritten local IDs", () => {
  let icon = spriteIcon(`
    <defs><path id="first" d="M1 0h3v3z"/><path id="second" d="M2 0h3v3z"/></defs>
    <use href="#first"><animate attributeName="href" values="#first; #second"
      begin="first.click;2s;missing.end" end="first.end" dur="1s"/></use>`)

  let sprite = renderSprite([["icon", icon]])
  let [first, second] = Array.from(sprite.matchAll(/<path id="([^"]+)"/g), ([, id]) => id)

  assert.ok(first && second)
  assert.notEqual(first, second)
  assert.ok(sprite.includes(`<use href="#${first}">`))
  assert.ok(sprite.includes(`values="#${first}; #${second}"`))
  assert.ok(sprite.includes(`begin="${first}.click;2s;missing.end"`))
  assert.ok(sprite.includes(`end="${first}.end"`))
})

test("named CSS layers keep each icon's own cascade order", () => {
  let layers = (order: string) =>
    spriteIcon(`<style>@layer ${order};
    @layer low { rect { fill:red } } @layer high { rect { fill:blue } }
  </style><rect width="20" height="20"/>`)

  let output = renderSprite(
    [
      ["first", layers("low,high")],
      ["second", layers("high,low")],
    ],
    {},
  )

  let orders = Array.from(output.matchAll(/@layer ([\w-]+),([\w-]+);/g), ([, first, second]) => [
    first,
    second,
  ])

  assert.equal(orders.length, 2)
  assert.equal(new Set(orders.flat()).size, 4)
  assert.ok(orders[0]?.[0]?.endsWith("_low") && orders[1]?.[0]?.endsWith("_high"))

  for (let [first, second] of orders) {
    assert.ok(output.indexOf(`@layer ${first}{`) < output.indexOf(`@layer ${second}{`))
  }
})

test("invalid icons are skipped and unknown markup stays literal", () => {
  let sprite = renderSprite(
    [
      ["broken", "<div></div>"],
      [
        "icon",
        spriteIcon(
          `<style>rect { fill: red }</style><rect aria-labelledby="missing" width="20" height="20"/>`,
        ),
      ],
      ["also", spriteIcon('<rect width="20" height="20"/>')],
    ],
    {},
  )

  assert.match(sprite, /id="icon"/)
  assert.match(sprite, /id="also"/)
  assert.doesNotMatch(sprite, /id="broken"/)
  assert.equal(renderSymbolMarkup("broken", "<div></div>"), "")
})

test("root ids, nested style markup, and unmatched layers stay local", () => {
  let sprite = renderSprite(
    [
      [
        "icon",
        `<svg xmlns="http://www.w3.org/2000/svg" id="root" viewBox="0 0 20 20"><style><g></g>@layer low, high; @layer high { rect { fill: blue } } @layer other { rect { fill: red } } @layer { rect { fill: green } }</style><rect width="20" height="20"/></svg>`,
      ],
    ],
    {},
  )

  assert.match(sprite, /id="icon"/)
  assert.match(sprite, /data-vite-svg-id="root"/)
})

test("style comments and unknown aria references stay in the sprite", () => {
  let sprite = renderSprite(
    [
      [
        "icon",
        spriteIcon(
          `<!-- keep --><style>/* keep */ rect { fill: red }</style><rect aria-labelledby="missing" width="20" height="20"/>`,
        ),
      ],
    ],
    {},
  )

  assert.match(sprite, /aria-labelledby="missing"/)
})

test("an anonymous layer block stops cascade reordering", () => {
  let sprite = renderSprite(
    [
      [
        "icon",
        spriteIcon(`<style>
          @layer low, high;
          @layer { rect { fill: green } }
          @layer high { rect { fill: blue } }
          @layer low { rect { fill: red } }
        </style><rect width="20" height="20"/>`),
      ],
    ],
    {},
  )

  assert.match(sprite, /@layer/)
  assert.match(sprite, /fill:green|fill: green/)
})

test("incomplete layer rules and empty animation names stay unchanged", () => {
  let sprite = renderSprite(
    [
      [
        "icon",
        spriteIcon(`<style>
          @layer;
          @layer low, high;
          @layer high { rect { fill:blue } }
          rect { fill: red }
          @layer theme.base { rect { fill:red } }
          @layer solo { rect { fill:blue } }
          rect::before { fill: green }
          rect { animation-name: }
        </style><rect width="20" height="20"/>`),
      ],
    ],
    {},
  )

  assert.match(sprite, /@layer/)
  assert.match(sprite, /<symbol /)
})

test("unstyled icons keep their optimizations alongside styled icons", () => {
  let plain = spriteIcon('<g><rect width="20" height="20" fill="red" fill-opacity="1"/></g>')
  let styled = spriteIcon('<style>rect{fill:blue}</style><rect width="20" height="20"/>')
  let solo = renderSprite([["plain", plain]], {})

  let together = renderSprite(
    [
      ["plain", plain],
      ["styled", styled],
    ],
    {},
  )

  let symbol = /<symbol id="plain"[^>]*>.*?<\/symbol>/
  assert.ok(solo.match(symbol))
  assert.equal(together.match(symbol)?.[0], solo.match(symbol)?.[0])
})

const symbolId = fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/)

const alwaysCopied = new Set([
  "viewBox",
  "role",
  "style",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
])

function propertyIcon(extra = "") {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" ${extra}><path d="M0 0h1"/></svg>`
}

test("renderSprite output does not depend on input order", () => {
  fc.assert(
    fc.property(fc.uniqueArray(symbolId, { minLength: 1, maxLength: 12 }), (ids) => {
      let entries = ids.map(
        (id, index) =>
          [id, propertyIcon(`fill="#${(index + 1).toString(16).padStart(3, "0")}"`)] as const,
      )

      assert.equal(renderSprite([...entries].reverse()), renderSprite(entries))
    }),
    { numRuns: 50 },
  )
})

test("renderSprite keeps each input symbol id once", () => {
  fc.assert(
    fc.property(fc.uniqueArray(symbolId, { minLength: 1, maxLength: 12 }), (ids) => {
      let sprite = renderSprite(ids.map((id) => [id, propertyIcon()] as const))

      for (let id of ids) assert.equal(sprite.split(`id="${id}"`).length - 1, 1, id)
    }),
    { numRuns: 40 },
  )
})

test("copyAttrs copies fill onto the symbol and leaves other attributes off it", () => {
  fc.assert(
    fc.property(fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/), (name) => {
      fc.pre(
        !alwaysCopied.has(name) && name !== "id" && name !== "fill" && !name.startsWith("xmlns"),
      )

      let sprite = renderSprite([["icon", propertyIcon(`fill="#123" ${name}="kept"`)]], {
        copyAttrs: ["fill"],
      })

      let start = sprite.indexOf("<symbol")
      let open = sprite.slice(start, sprite.indexOf(">", start))
      assert.match(open, /fill="#123"/)
      assert.doesNotMatch(open, new RegExp(String.raw`(?:^|\s)${name}=`))
    }),
    { numRuns: 30 },
  )
})

test("isolateLocalIds skips a generated local id that another symbol already uses", () => {
  let prefix = `s${createHash("sha256").update("beta").digest("hex").slice(0, 12)}_`
  let reserved = `${prefix}svg0`

  let icon = (color: string) =>
    spriteIcon(
      `<linearGradient id="paint"><stop stop-color="${color}"/></linearGradient><rect fill="url(#paint)" width="20" height="20"/>`,
    )

  let sprite = renderSprite(
    [
      ["beta", icon("blue")],
      [reserved, icon("red")],
    ],
    { isolateLocalIds: true },
  )

  let beta = sprite.match(/<symbol id="beta"[\s\S]*?<\/symbol>/)?.[0]

  assert.ok(beta)
  assert.match(beta, new RegExp(`id="${prefix}svg1"`))
  assert.doesNotMatch(beta, new RegExp(`id="${reserved}"`))
})

test("isolateLocalIds keeps an icon's local ids when another icon joins the sprite", () => {
  let icon = (color: string) =>
    spriteIcon(
      `<linearGradient id="paint"><stop stop-color="${color}"/></linearGradient><rect fill="url(#paint)" width="20" height="20"/>`,
    )

  let alone = renderSprite([["beta", icon("blue")]], { isolateLocalIds: true })

  let together = renderSprite(
    [
      ["alpha", icon("red")],
      ["beta", icon("blue")],
    ],
    { isolateLocalIds: true },
  )

  let localId = alone.match(/linearGradient id="([^"]+)"/)?.[1]
  let beta = together.match(/<symbol id="beta"[\s\S]*?<\/symbol>/)?.[0]

  assert.ok(localId)
  assert.ok(beta?.includes(`id="${localId}"`))
  assert.equal(together.split(`id="${localId}"`).length - 1, 1)
})

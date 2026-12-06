import assert from "node:assert/strict"
import { test } from "node:test"

import * as css from "css-tree"
import { optimize, querySelectorAll } from "svgo"

import { renderSprite, SpriteRenderCache } from "./index.ts"

function spriteIcon(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">${content}</svg>`
}

test("a render cache matches a fresh sprite and drops changed options and icons", () => {
  let icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" fill="#123"><path d="M0 0h1"/></svg>`
  let other = icon.replace("h1", "h2")
  let cache = new SpriteRenderCache()
  let withFill = { copyAttrs: ["fill"] }
  let first = renderSprite(
    [
      ["a", icon],
      ["b", other],
    ],
    withFill,
    cache,
  )
  assert.equal(
    renderSprite(
      [
        ["a", icon],
        ["b", other],
      ],
      withFill,
      cache,
    ),
    first,
  )
  assert.equal(
    first,
    renderSprite(
      [
        ["a", icon],
        ["b", other],
      ],
      withFill,
    ),
  )
  assert.match(first, /fill="#123"/)

  let edited = icon.replace("h1", "h3")
  let next = renderSprite(
    [
      ["a", edited],
      ["b", other],
    ],
    withFill,
    cache,
  )
  assert.equal(
    next,
    renderSprite(
      [
        ["a", edited],
        ["b", other],
      ],
      withFill,
    ),
  )
  assert.match(next, /h3/)

  let dropped = renderSprite([["b", other]], withFill, cache)
  assert.equal(dropped, renderSprite([["b", other]], withFill))
  assert.doesNotMatch(dropped, /id="a"/)

  let noFill = renderSprite([["b", other]], { copyAttrs: false }, cache)
  assert.equal(noFill, renderSprite([["b", other]], { copyAttrs: false }))
  assert.doesNotMatch(noFill, /fill="#123"/)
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

test("SMIL animation values keep local SVG fragment targets", () => {
  let icon = spriteIcon(`<linearGradient id="paint"><stop stop-color="red"/></linearGradient>
    <rect width="20" height="20"><animate attributeName="fill" values="url(#paint);red;url(#paint)" dur="1s"/></rect>`)
  let sprite = renderSprite([["icon", icon]], {})
  let id = sprite.match(/<linearGradient id="([^"]+)"/)?.[1]
  assert.ok(id)
  assert.ok(sprite.includes(`values="url(#${id});red;url(#${id})"`))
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

function elements(sprite: string, selector: string) {
  let found: ReturnType<typeof querySelectorAll> = []
  optimize(sprite, {
    plugins: [
      {
        name: "inspectSprite",
        fn(root) {
          found = querySelectorAll(root, selector)
        },
      },
    ],
  })
  return found.flatMap((node) => (node.type === "element" ? [node] : []))
}

test("local ids and classes are prefixed with the symbol id", () => {
  let sprite = renderSprite([
    [
      "icon-arrow",
      spriteIcon(
        `<linearGradient id="g"><stop stop-color="red"/></linearGradient><rect fill="url(#g)" class="box" width="10" height="10"/>`,
      ),
    ],
  ])
  assert.match(sprite, /id="icon-arrow__g"/)
  assert.match(sprite, /fill="url\(#icon-arrow__g\)"/)
  assert.match(sprite, /class="icon-arrow__box"/)
})

test("prefix encoding keeps names that would otherwise join apart", () => {
  let paint = (color: string, id: string) =>
    spriteIcon(
      `<linearGradient id="${id}"><stop stop-color="${color}"/></linearGradient><rect fill="url(#${id})" width="10" height="10"/>`,
    )
  let sprite = renderSprite([
    ["a", paint("red", "b_paint")],
    ["a_b", paint("blue", "paint")],
    ["icon-arrow left", paint("green", "paint")],
    ["icon-arrow_20_left", paint("orange", "paint")],
  ])
  assert.match(sprite, /id="a__b_5f_paint"/)
  assert.match(sprite, /id="a_5f_b__paint"/)
  assert.match(sprite, /id="icon-arrow_20_left__paint"/)
  assert.match(sprite, /id="icon-arrow_5f_20_5f_left__paint"/)
  assert.match(sprite, /<linearGradient id="a__b_5f_paint"><stop stop-color="red"/)
  assert.match(sprite, /fill="url\(#a__b_5f_paint\)"/)
  assert.match(sprite, /fill="url\(#a_5f_b__paint\)"/)
  assert.match(sprite, /fill="url\(#icon-arrow_20_left__paint\)"/)
  assert.match(sprite, /fill="url\(#icon-arrow_5f_20_5f_left__paint\)"/)
})

test("aria id lists are rewritten token by token", () => {
  let sprite = renderSprite([
    [
      "icon",
      spriteIcon(
        `<title id="label">Label</title><desc id="desc">Description</desc><text id="extra">Extra</text><rect width="10" height="10" aria-labelledby=" extra  label " aria-describedby="desc"/>`,
      ),
    ],
  ])
  assert.match(sprite, /id="icon__label"/)
  assert.match(sprite, /id="icon__extra"/)
  assert.match(sprite, /id="icon__desc"/)
  assert.match(sprite, /aria-labelledby="icon__extra\s+icon__label"/)
  assert.match(sprite, /aria-describedby="icon__desc"/)
})

test("fragment urls with whitespace resolve to the renamed id", () => {
  let sprite = renderSprite([
    [
      "icon",
      spriteIcon(
        `<linearGradient id="paint"><stop stop-color="red"/></linearGradient><rect width="10" height="10" style="fill:url( #paint )" fill="url( #paint )"/>`,
      ),
    ],
  ])
  assert.match(sprite, /id="icon__paint"/)
  assert.equal(sprite.match(/url\(#icon__paint\)/g)?.length, 2)
})

test("SMIL syncbase references use the same id characters as the renamed id", () => {
  let sprite = renderSprite([
    [
      "icon",
      spriteIcon(
        `<rect id="a-1" width="10" height="10"><set attributeName="fill" to="red" begin="a.b.end" dur="1s"/></rect><rect id="a.b" width="10" height="10"><set attributeName="fill" to="blue" begin="a-1.end+1s" dur="1s"/></rect>`,
      ),
    ],
  ])
  assert.match(sprite, /id="icon__a-1"/)
  assert.match(sprite, /id="icon__a_2e_b"/)
  assert.match(sprite, /begin="icon__a_2e_b\.end"/)
  assert.match(sprite, /begin="icon__a-1\.end\+1s"/)
})

test("escaped id and class selectors match the renamed elements", () => {
  let sprite = renderSprite([
    [
      "icon",
      spriteIcon(
        `<style>#a\\:b{fill:red}.x\\.y{fill:blue}</style><rect id="a:b" width="10" height="10"/><rect class="x.y" y="10" width="10" height="10"/>`,
      ),
    ],
  ])
  let [identified, classified] = elements(sprite, "rect")
  assert.ok(identified && classified)
  assert.equal(identified.attributes.id, "icon__a_3a_b")
  assert.equal(classified.attributes.class, "icon__x_2e_y")
  assert.match(identified.attributes.style ?? "", /fill:\s*red/)
  assert.match(classified.attributes.style ?? "", /fill:\s*blue/)
  let styled = elements(sprite, "style")[0]
  assert.ok(styled)
  let source = styled.children
    .map((child) => (child.type === "text" || child.type === "cdata" ? child.value : ""))
    .join("")
  assert.match(source, /#icon__a_3a_b/)
  assert.match(source, /\.icon__x_2e_y/)
})

test("class and id attribute selectors match the renamed names", () => {
  let sprite = renderSprite([
    [
      "accent",
      spriteIcon(
        `<style>[class~="accent"]{fill:red}[id^=dot]{fill:green}[class$="-1"]{stroke-width:2}</style><rect class="accent" width="10" height="10"/><rect class="accent" y="10" width="10" height="10"/><circle id="dot-1" cx="4" cy="4" r="2"/><circle id="dot-2" cx="4" cy="14" r="2"/><rect class="b-1" y="20" width="4" height="4"/><rect class="c-1" y="24" width="4" height="4"/>`,
      ),
    ],
  ])
  let rects = elements(sprite, "rect")
  let circles = elements(sprite, "circle")
  assert.equal(rects[0]?.attributes.class, "accent__accent")
  assert.equal(rects[1]?.attributes.class, "accent__accent")
  assert.equal(circles[0]?.attributes.id, "accent__dot-1")
  assert.equal(circles[1]?.attributes.id, "accent__dot-2")
  assert.equal(rects[2]?.attributes.class, "accent__b-1")
  let style = elements(sprite, "style")[0]
  assert.ok(style)
  let source = style.children
    .map((child) => (child.type === "text" || child.type === "cdata" ? child.value : ""))
    .join("")
  let matches = css
    .findAll(css.parse(source), (node) => node.type === "Rule")
    .map((rule) => {
      assert.ok(rule.type === "Rule" && rule.prelude)
      return elements(sprite, css.generate(rule.prelude))
    })
  assert.deepEqual(matches[0], rects.slice(0, 2))
  assert.deepEqual(matches[1], circles)
  assert.deepEqual(matches[2], rects.slice(2))
})

test("renameDefs false keeps the original ids and classes", () => {
  let sprite = renderSprite(
    [["icon", spriteIcon(`<rect id="g" class="box" width="10" height="10" fill="url(#g)"/>`)]],
    { renameDefs: false },
  )
  assert.match(sprite, /id="g"/)
  assert.match(sprite, /class="box"/)
  assert.match(sprite, /fill="url\(#g\)"/)
  assert.doesNotMatch(sprite, /icon__/)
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

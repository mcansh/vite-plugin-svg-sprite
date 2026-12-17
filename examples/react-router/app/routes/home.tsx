import { href as beakerIconHref } from "heroicons/24/outline/beaker.svg"
import { href as boltIconHref } from "heroicons/24/outline/bolt.svg"
import { href as sparklesIconHref } from "heroicons/24/outline/sparkles.svg"
import { href as wrenchHeroiconHref } from "heroicons/24/solid/wrench.svg"
import { href as alarmClockIconHref } from "lucide-static/icons/alarm-clock.svg"
import { href as eyeIconHref } from "lucide-static/icons/eye.svg"
import { href as houseIconHref } from "lucide-static/icons/house.svg"
import { href as wrenchIconHref } from "lucide-static/icons/wrench.svg"
import * as React from "react"

import { href as archiveIconHref } from "~/assets/archive-box-arrow-down.svg"
import { Icon } from "~/icon.tsx"

import type { Route } from "./+types/home"

const localIcons = import.meta.glob<string>("../assets/sprite-*.svg", {
  eager: true,
  import: "href",
})

const lazyIcons = import.meta.glob<string>("../assets/lazy/*.svg", { import: "href" })

const localPreviews = [
  { name: "Sunrise", href: localIcons["../assets/sprite-sunrise.svg"] },
  { name: "Twilight", href: localIcons["../assets/sprite-twilight.svg"] },
  { name: "Imported CSS", href: localIcons["../assets/sprite-imported-style.svg"] },
]

type GalleryIcon = {
  name: string
  href: string
  source: string
}

export async function clientLoader(ctx: Route.ClientLoaderArgs) {
  let server = await ctx.serverLoader()

  return {
    ...server,
    heroicon: { name: "Wrench", href: wrenchHeroiconHref, source: "Client loader" },
    lucideIcon: { name: "Wrench", href: wrenchIconHref, source: "Client loader" },
  }
}

clientLoader.hydrate = true as const

export function loader() {
  return {
    alarmClock: { name: "Alarm clock", href: alarmClockIconHref, source: "Server loader" },
  }
}

export function meta() {
  return [
    { title: "SVG Sprite Gallery" },
    {
      name: "description",
      content: "A React Router demo of SVG sprites, style isolation, and lazy imports in Vite.",
    },
  ]
}

function IconCollection({ title, icons }: { title: string; icons: Array<GalleryIcon> }) {
  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-xl border border-stone-300 bg-white dark:border-slate-700 dark:bg-slate-900"
    >
      <h3 className="border-b border-stone-200 px-5 py-4 font-semibold dark:border-slate-700">
        {title}
      </h3>
      <ul className="divide-y divide-stone-200 dark:divide-slate-700">
        {icons.map(({ name, href, source }) => (
          <li key={name} className="flex items-center gap-3.5 px-5 py-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-stone-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100">
              <Icon icon={href} width={22} height={22} />
            </span>
            <span>
              <span className="block text-sm font-medium">{name}</span>
              <span className="block text-xs text-slate-600 dark:text-slate-300">{source}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function LazyImport() {
  let [star, setStar] = React.useState<
    { status: "idle" | "loading" | "error" } | { status: "loaded"; href: string }
  >({ status: "idle" })

  async function loadStar() {
    setStar({ status: "loading" })

    try {
      let href = await lazyIcons["../assets/lazy/star.svg"]()
      setStar({ status: "loaded", href })
    } catch {
      setStar({ status: "error" })
    }
  }

  return (
    <section
      aria-labelledby="lazy-import"
      className="grid min-w-0 gap-5 rounded-xl border border-stone-300 bg-white p-5 sm:grid-cols-2 sm:p-7 dark:border-slate-700 dark:bg-slate-900"
    >
      <div>
        <h2 id="lazy-import" className="text-xl font-semibold">
          Lazy SVG import
        </h2>
        <p className="mt-2 max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-300">
          Vite’s <code>import.meta.glob</code> returns a loader for each SVG. Calling the loader
          retrieves the star’s symbol URL.
        </p>
        <button
          type="button"
          onClick={loadStar}
          disabled={star.status === "loading" || star.status === "loaded"}
          className="mt-4 min-h-11 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-600 disabled:opacity-65 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-300"
        >
          {star.status === "loading"
            ? "Loading star…"
            : star.status === "loaded"
              ? "Star loaded"
              : "Load star icon"}
        </button>
      </div>
      <div
        role="status"
        className="grid min-h-32 min-w-0 place-items-center rounded-lg border border-dashed border-stone-300 bg-stone-50 p-4 text-center dark:border-slate-600 dark:bg-slate-800"
      >
        {star.status === "loaded" ? (
          <div className="grid min-w-0 justify-items-center gap-2">
            <Icon
              icon={star.href}
              width={36}
              height={36}
              className="text-amber-600 dark:text-amber-300"
            />
            <span className="sr-only">Star symbol loaded</span>
            <code className="text-xs wrap-anywhere text-slate-700 dark:text-slate-200">
              {star.href}
            </code>
          </div>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {star.status === "error"
              ? "Could not load the star. Try again."
              : star.status === "loading"
                ? "Loading symbol URL…"
                : "The symbol URL will appear here."}
          </p>
        )}
      </div>
    </section>
  )
}

export default function Home({ loaderData }: Route.ComponentProps) {
  let heroicons = [
    { name: "Beaker", href: beakerIconHref, source: "Outline import" },
    { name: "Bolt", href: boltIconHref, source: "Outline import" },
    { name: "Sparkles", href: sparklesIconHref, source: "Outline import" },
  ]

  let lucide = [
    { name: "Eye", href: eyeIconHref, source: "Static import" },
    { name: "House", href: houseIconHref, source: "Static import" },
    loaderData.alarmClock,
  ]

  if ("heroicon" in loaderData) heroicons.push(loaderData.heroicon)

  if ("lucideIcon" in loaderData) lucide.push(loaderData.lucideIcon)

  return (
    <main className="min-h-dvh bg-stone-100 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-8 sm:py-10">
        <header className="grid gap-px overflow-hidden rounded-2xl bg-slate-700 text-white lg:grid-cols-[1.1fr_1fr]">
          <div className="bg-slate-950 p-6 sm:p-9">
            <p className="font-mono text-sm text-sky-300">vite-plugin-inline-svg-sprite</p>
            <h1 className="mt-3 text-4xl leading-none font-semibold tracking-tight sm:text-5xl">
              SVG Sprite Gallery
            </h1>
            <p className="mt-4 max-w-sm text-base leading-7 text-slate-300">
              Turn app artwork, Heroicons, and Lucide into SVG sprite symbols with Vite.
            </p>
            <a
              href="#inline-svg-sprite"
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-500 px-3 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-400"
            >
              <Icon icon={eyeIconHref} width={18} height={18} />
              Open the inline sprite
            </a>
          </div>
          <section aria-labelledby="sprite-isolation" className="bg-slate-900 p-6 sm:p-9">
            <h2 id="sprite-isolation" className="text-lg font-semibold">
              Style isolation
            </h2>
            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
              {localPreviews.map(({ name, href }) => (
                <figure
                  key={name}
                  className="flex min-w-0 flex-col items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/60 px-1 py-3 text-center sm:py-4"
                >
                  <Icon icon={href} width={64} height={64} className="size-10 sm:size-14" />
                  <figcaption className="text-xs text-slate-200">{name}</figcaption>
                </figure>
              ))}
            </div>
            <p className="mt-3 text-sm leading-6 text-slate-300">
              Sunrise and Twilight share a gradient ID and a CSS class. Each keeps its own colors.
              Imported CSS shows a teal center when the browser supports SVG stylesheet imports and
              slate when it skips them.
            </p>
          </section>
        </header>

        <section aria-labelledby="icon-collections" className="space-y-3">
          <h2 id="icon-collections" className="text-xl font-semibold">
            Icon collections
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            The alarm clock is in the same inline sprite as the other icons on this route.
          </p>
          <div className="grid items-start gap-4 md:grid-cols-3">
            <IconCollection
              title="App assets"
              icons={[
                { name: "Archive box", href: archiveIconHref, source: "Static import" },
                ...localPreviews.map((icon) => ({ ...icon, source: "Eager glob" })),
              ]}
            />
            <IconCollection title="Heroicons" icons={heroicons} />
            <IconCollection title="Lucide" icons={lucide} />
          </div>
        </section>

        <LazyImport />
      </div>
    </main>
  )
}

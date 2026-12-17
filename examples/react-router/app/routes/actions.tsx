import { href as pauseHref } from "heroicons/24/outline/pause.svg"
import { href as playHref } from "heroicons/24/outline/play.svg"
import { href as stopHref } from "heroicons/24/outline/stop.svg"

import { Icon } from "~/icon.tsx"

const actions = [
  { name: "Play", href: playHref },
  { name: "Pause", href: pauseHref },
  { name: "Stop", href: stopHref },
]

export function meta() {
  return [
    { title: "Actions" },
    { name: "description", content: "Play, pause, and stop symbols for this route." },
  ]
}

export default function Actions() {
  return (
    <main className="min-h-dvh bg-stone-100 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 sm:py-10">
        <header>
          <p className="font-mono text-sm text-sky-700 dark:text-sky-300">
            vite-plugin-inline-svg-sprite
          </p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">Actions</h1>
          <p className="mt-3 max-w-lg text-sm leading-6 text-slate-600 dark:text-slate-300">
            This route renders play, pause, and stop. A full load of this page injects only those
            symbols.
          </p>
        </header>
        <ul className="grid gap-3 sm:grid-cols-3">
          {actions.map((action) => (
            <li
              key={action.name}
              className="flex items-center gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900"
            >
              <Icon icon={action.href} width={28} height={28} />
              <span className="font-medium">{action.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}

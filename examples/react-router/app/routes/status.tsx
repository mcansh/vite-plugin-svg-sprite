import { href as checkHref } from "lucide-static/icons/circle-check.svg"
import { href as infoHref } from "lucide-static/icons/info.svg"
import { href as alertHref } from "lucide-static/icons/triangle-alert.svg"

import { Icon } from "~/icon.tsx"

const statuses = [
  { name: "Ready", href: checkHref },
  { name: "Info", href: infoHref },
  { name: "Alert", href: alertHref },
]

export function meta() {
  return [
    { title: "Status" },
    { name: "description", content: "Ready, info, and alert symbols for this route." },
  ]
}

export default function Status() {
  return (
    <main className="min-h-dvh bg-stone-100 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8 sm:py-10">
        <header>
          <p className="font-mono text-sm text-sky-700 dark:text-sky-300">
            vite-plugin-inline-svg-sprite
          </p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">Status</h1>
          <p className="mt-3 max-w-lg text-sm leading-6 text-slate-600 dark:text-slate-300">
            This route renders ready, info, and alert. Those symbols stay off the gallery and
            actions pages.
          </p>
        </header>
        <ul className="grid gap-3 sm:grid-cols-3">
          {statuses.map((status) => (
            <li
              key={status.name}
              className="flex items-center gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900"
            >
              <Icon icon={status.href} width={28} height={28} />
              <span className="font-medium">{status.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}

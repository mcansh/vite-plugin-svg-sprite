import { useLocation } from "react-router"

const links = [
  { href: "/", label: "Gallery" },
  { href: "/actions", label: "Actions" },
  { href: "/status", label: "Status" },
]

export function RouteNav() {
  let { pathname } = useLocation()

  return (
    <nav aria-label="Pages" className="mx-auto flex max-w-6xl flex-wrap gap-2 px-4 pt-6 sm:px-8">
      {links.map((link) => {
        let current = pathname === link.href

        return (
          <a
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded-full border border-stone-300 px-3.5 text-sm font-semibold text-slate-950 hover:bg-white aria-[current=page]:border-slate-950 aria-[current=page]:bg-slate-950 aria-[current=page]:text-white dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-900 dark:aria-[current=page]:border-slate-100 dark:aria-[current=page]:bg-slate-100 dark:aria-[current=page]:text-slate-950"
          >
            {link.label}
          </a>
        )
      })}
    </nav>
  )
}

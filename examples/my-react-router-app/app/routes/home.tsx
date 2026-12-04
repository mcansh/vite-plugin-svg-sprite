import beakerIconHref from "heroicons/24/outline/beaker.svg"
import wrenchHeroiconHref from "heroicons/24/solid/wrench.svg"
import alarmClockIconHref from "lucide-static/icons/alarm-clock.svg"
import eyeIconHref from "lucide-static/icons/eye.svg"
import houseIconHref from "lucide-static/icons/house.svg"
import wrenchIconHref from "lucide-static/icons/wrench.svg"

import archiveBoxArrowDownIconHref from "~/assets/archive-box-arrow-down.svg"
import importedStyleIconHref from "~/assets/sprite-imported-style.svg"
import sunriseIconHref from "~/assets/sprite-sunrise.svg"
import twilightIconHref from "~/assets/sprite-twilight.svg"
import { Icon } from "~/icon.tsx"

import type { Route } from "./+types/home"

const CLIENT_ICONS = [
  archiveBoxArrowDownIconHref,
  beakerIconHref,
  eyeIconHref,
  houseIconHref,
] as const

export async function clientLoader(ctx: Route.ClientLoaderArgs) {
  let serverIcons = await ctx.serverLoader()
  return [...serverIcons, wrenchIconHref, wrenchHeroiconHref]
}

clientLoader.hydrate = true as const

export function loader() {
  return [alarmClockIconHref] as const
}

export function meta({}: Route.MetaArgs) {
  return [
    { title: "New React Router App" },
    { name: "description", content: "Welcome to React Router!" },
  ]
}

export default function Home({ loaderData }: Route.ComponentProps) {
  let icons = [...CLIENT_ICONS, ...loaderData]
  return (
    <>
      <section aria-labelledby="sprite-isolation" className="space-y-3 p-6">
        <h1 id="sprite-isolation" className="text-lg font-semibold">
          Sprite style isolation
        </h1>
        <p className="max-w-prose text-sm">
          Sunrise and Twilight reuse the gradient ID <code>paint</code> and the CSS class
          <code>.accent</code>. Each keeps its own gradient stroke and fill in the shared sprite.
        </p>
        <div className="flex flex-wrap gap-6">
          <figure className="flex flex-col items-center gap-1">
            <Icon icon={sunriseIconHref} width={64} height={64} />
            <figcaption className="text-sm">Sunrise</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-1">
            <Icon icon={twilightIconHref} width={64} height={64} />
            <figcaption className="text-sm">Twilight</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-1">
            <Icon icon={importedStyleIconHref} width={64} height={64} />
            <figcaption className="text-sm">Imported CSS</figcaption>
          </figure>
        </div>
        <p className="max-w-prose text-sm">
          The third icon uses <code>@import</code> for its teal fill. Its center stays slate if the
          browser skips the stylesheet.
        </p>
      </section>
      {icons.map((icon) => (
        <Icon key={icon} icon={icon} width={100} height={100} />
      ))}
    </>
  )
}

import { useLocation } from "@tanstack/react-router"
import { GlobeIcon } from "lucide-react"

import { homeRegions } from "@/api/types"
import { useInstanceChoice } from "@/components/instance-provider"
import { serviceAt } from "@/components/nav-paths"
import { serviceViews } from "@/features/service-views"

/** Each custom console's pages, with the service they belong to. */
const pages = serviceViews.flatMap((view) =>
  view.pages.map((page) => ({ path: page.path, service: view.service })),
)

/**
 * Beside the region dropdown, on a global service's pages (its custom
 * console, its operations and its generic console): says its calls go to its
 * home region whichever region is chosen (rule 16). Nothing on any other page.
 */
export function GlobalServiceNote() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const { region } = useInstanceChoice()
  const service = serviceAt(pathname, pages)
  const home = service === undefined ? undefined : homeRegions[service]
  if (service === undefined || home === undefined) {
    return null
  }
  const label = serviceViews.find((view) => view.service === service)?.label ?? service
  const elsewhere = region !== undefined && region !== home
  return (
    <span
      className="flex items-center gap-1 text-muted-foreground text-xs"
      title={`${label} is a global service: AWS calls it in ${home}, whichever region is chosen`}
    >
      <GlobeIcon aria-hidden="true" className="size-3.5" />
      {label} is global: calls go to {home}
      {elsewhere && `, not ${region}`}
    </span>
  )
}

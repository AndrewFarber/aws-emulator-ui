import { useLocation, useNavigate } from "@tanstack/react-router"
import { InboxIcon, ListChecksIcon, RadarIcon, SettingsIcon } from "lucide-react"

import { useServices } from "@/api/queries"
import { Button } from "@/components/ui/button"
import { useEnabledServices } from "@/features/services/enabled-services"
import { catalogIsCurrent, listedServices } from "./nav-paths"

/**
 * The top bar's entries beside the instance dropdown: the catalog, Active
 * services, and Settings, which opens Choose services. Catalog is current for
 * the catalog's pages except those of a service the left panel lists, which
 * count as that service's.
 */
export function TopNav({ instance }: { instance: string }) {
  const pathname = useLocation({ select: (l) => l.pathname })
  const navigate = useNavigate()
  const enabled = useEnabledServices()
  const services = useServices(instance)
  const catalog = services.data?.services.map((summary) => summary.service)
  const catalogCurrent = catalogIsCurrent(pathname, listedServices(enabled, catalog))
  const activeCurrent = pathname === "/active"
  const settingsCurrent = pathname === "/services"

  return (
    <nav aria-label="Top" className="flex items-center gap-1">
      <Button
        variant={catalogCurrent ? "secondary" : "ghost"}
        size="sm"
        aria-current={catalogCurrent ? "page" : undefined}
        onClick={() => navigate({ to: "/catalog" })}
      >
        <ListChecksIcon data-icon="inline-start" />
        Catalog
      </Button>
      <Button
        variant={activeCurrent ? "secondary" : "ghost"}
        size="sm"
        aria-current={activeCurrent ? "page" : undefined}
        onClick={() => navigate({ to: "/active" })}
      >
        <RadarIcon data-icon="inline-start" />
        Active services
      </Button>
      <Button
        variant={settingsCurrent ? "secondary" : "ghost"}
        size="sm"
        aria-current={settingsCurrent ? "page" : undefined}
        onClick={() => navigate({ to: "/services" })}
      >
        <SettingsIcon data-icon="inline-start" />
        Settings
      </Button>
    </nav>
  )
}

/** The top bar's Inbox entry, on its right beside the theme toggle. */
export function InboxButton() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const navigate = useNavigate()
  const current = pathname === "/inbox"

  return (
    <Button
      variant={current ? "secondary" : "ghost"}
      size="sm"
      aria-current={current ? "page" : undefined}
      onClick={() => navigate({ to: "/inbox" })}
    >
      <InboxIcon data-icon="inline-start" />
      Inbox
    </Button>
  )
}

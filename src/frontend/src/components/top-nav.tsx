import { useLocation, useNavigate } from "@tanstack/react-router"
import { ListChecksIcon, SquareCheckIcon } from "lucide-react"

import { useServices } from "@/api/queries"
import { Button } from "@/components/ui/button"
import { useEnabledServices } from "@/features/services/enabled-services"
import { catalogIsCurrent, listedServices } from "./nav-paths"

/**
 * The top bar's entries beside the instance dropdown: the catalog and Choose
 * services. Catalog is current for the catalog's pages except those of a
 * service the left panel lists, which count as that service's.
 */
export function TopNav({ instance }: { instance: string }) {
  const pathname = useLocation({ select: (l) => l.pathname })
  const navigate = useNavigate()
  const enabled = useEnabledServices()
  const services = useServices(instance)
  const catalog = services.data?.services.map((summary) => summary.service)
  const catalogCurrent = catalogIsCurrent(pathname, listedServices(enabled, catalog))
  const servicesCurrent = pathname === "/services"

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
        variant={servicesCurrent ? "secondary" : "ghost"}
        size="sm"
        aria-current={servicesCurrent ? "page" : undefined}
        onClick={() => navigate({ to: "/services" })}
      >
        <SquareCheckIcon data-icon="inline-start" />
        Choose services
      </Button>
    </nav>
  )
}

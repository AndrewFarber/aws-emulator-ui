import { useLocation, useNavigate } from "@tanstack/react-router"
import { ChevronDownIcon, ChevronRightIcon, ListChecksIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { type ServiceView, serviceViews } from "@/features/service-views"

/** Whether the route at pathname is path itself or a page under it. */
function isUnder(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** The catalog route of one service: its operations and the call panel. */
function operationsPath(service: string): string {
  return `/catalog/${service}`
}

/**
 * The left panel: the catalog, then each service with its own UI. A service
 * opens out to its pages while one of them is showing.
 * Navigation uses Buttons, not links: the agent bridge only sees ui-sdk
 * components, so this keeps every route reachable by an agent too.
 */
export function SideNav() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const navigate = useNavigate()
  // A service with its own UI gets its operations under its own entry, so
  // Catalog is current only for the list and the services without one.
  const onServiceOperations = serviceViews.some((v) => pathname === operationsPath(v.service))
  const catalogCurrent = isUnder(pathname, "/catalog") && !onServiceOperations

  return (
    <nav aria-label="Main" className="flex flex-col gap-4 p-2">
      <NavButton
        label="Catalog"
        icon={<ListChecksIcon data-icon="inline-start" />}
        current={catalogCurrent}
        onClick={() => navigate({ to: "/catalog" })}
      />
      <div className="flex flex-col gap-0.5">
        <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">Services</h2>
        {serviceViews.map((view) => (
          <ServiceEntry key={view.service} view={view} pathname={pathname} />
        ))}
      </div>
    </nav>
  )
}

function ServiceEntry({ view, pathname }: { view: ServiceView; pathname: string }) {
  const navigate = useNavigate()
  const operations = operationsPath(view.service)
  const open = pathname === operations || view.pages.some((p) => isUnder(pathname, p.path))
  const Icon = view.icon
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  const firstPage = view.pages[0]

  return (
    <div className="flex flex-col gap-0.5">
      <NavButton
        label={view.label}
        icon={<Icon data-icon="inline-start" />}
        trailing={<Chevron className="ml-auto text-muted-foreground" />}
        current={false}
        onClick={() => navigate({ to: firstPage.path })}
      />
      {open && (
        <div className="ml-4 flex flex-col gap-0.5 border-l pl-2">
          {view.pages.map((page) => (
            <NavButton
              key={page.path}
              label={page.label}
              current={isUnder(pathname, page.path)}
              onClick={() => navigate({ to: page.path })}
            />
          ))}
          <NavButton
            label="Operations"
            current={pathname === operations}
            onClick={() => navigate({ to: "/catalog/$service", params: { service: view.service } })}
          />
        </div>
      )}
    </div>
  )
}

function NavButton({
  label,
  icon,
  trailing,
  current,
  onClick,
}: {
  label: string
  icon?: React.ReactNode
  trailing?: React.ReactNode
  current: boolean
  onClick: () => void
}) {
  // A service entry opens its first page rather than toggling, so it carries
  // no aria-expanded; its pages show while one of them is open.
  return (
    <Button
      variant={current ? "secondary" : "ghost"}
      size="sm"
      className="justify-start"
      aria-current={current ? "page" : undefined}
      onClick={onClick}
    >
      {icon}
      {label}
      {trailing}
    </Button>
  )
}

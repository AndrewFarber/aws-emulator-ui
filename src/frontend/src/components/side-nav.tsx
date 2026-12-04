import { useLocation, useNavigate } from "@tanstack/react-router"
import { ChevronDownIcon, ChevronRightIcon, ListChecksIcon } from "lucide-react"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { type ServiceView, serviceSections, serviceViews } from "@/features/service-views"

/** Whether the route at pathname is path itself or a page under it. */
function isUnder(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** The catalog route of one service: its operations and the call panel. */
function operationsPath(service: string): string {
  return `/catalog/${service}`
}

/**
 * The left panel: the catalog, then each service with its own UI, under its
 * section (serviceSections, in order). A service opens out to its pages while
 * one of them is showing; its chevron collapses or expands it, so every service
 * can be collapsed.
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
      {serviceSections.map((section) => (
        <div key={section} className="flex flex-col gap-0.5">
          <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{section}</h2>
          {serviceViews
            .filter((view) => view.section === section)
            .map((view) => (
              <ServiceEntry key={view.service} view={view} pathname={pathname} />
            ))}
        </div>
      ))}
    </nav>
  )
}

/**
 * One service: its name opens its first page, and the chevron beside it
 * expands or collapses its pages. A service starts expanded while one of its
 * pages is showing; once toggled, it stays as the person left it.
 */
function ServiceEntry({ view, pathname }: { view: ServiceView; pathname: string }) {
  const navigate = useNavigate()
  const operations = operationsPath(view.service)
  const showing = pathname === operations || view.pages.some((p) => isUnder(pathname, p.path))
  const [toggled, setToggled] = useState<boolean | undefined>(undefined)
  const open = toggled ?? showing
  const Icon = view.icon
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  const firstPage = view.pages[0]
  const pagesId = `nav-${view.service}-pages`

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-0.5">
        <div className="flex flex-1 flex-col">
          <NavButton
            label={view.label}
            icon={<Icon data-icon="inline-start" />}
            current={false}
            onClick={() => navigate({ to: firstPage.path })}
          />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`${open ? "Collapse" : "Expand"} ${view.label}`}
          aria-expanded={open}
          aria-controls={pagesId}
          onClick={() => setToggled(!open)}
        >
          <Chevron className="text-muted-foreground" />
        </Button>
      </div>
      {open && (
        <div id={pagesId} className="ml-4 flex flex-col gap-0.5 border-l pl-2">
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

/** One entry that opens a page. Expanding a service is its chevron's job. */
function NavButton({
  label,
  icon,
  current,
  onClick,
}: {
  label: string
  icon?: React.ReactNode
  current: boolean
  onClick: () => void
}) {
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
    </Button>
  )
}

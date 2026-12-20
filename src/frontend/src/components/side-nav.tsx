import { useLocation, useNavigate } from "@tanstack/react-router"
import {
  BoxIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ListChecksIcon,
  type LucideIcon,
  SquareCheckIcon,
} from "lucide-react"

import { useState } from "react"

import { useServices } from "@/api/queries"
import { type Category, categories, type ServiceSummary } from "@/api/types"
import { useHealthyInstance } from "@/components/instance-provider"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { type ServicePage, serviceViews } from "@/features/service-views"
import { useEnabledServices } from "@/features/services/enabled-services"
import {
  catalogEntries,
  catalogIsCurrent,
  consoleRoute,
  isUnder,
  listedServices,
  onCatalogPageOf,
  operationsRoute,
} from "./nav-paths"

/** One enabled service as the left panel lists it. */
interface NavService {
  service: string
  /** Its custom console's label if it has one, otherwise its catalog name. */
  label: string
  icon: LucideIcon
  category: Category
  /** Its custom console's pages; none for a service with only the generic console. */
  pages: ServicePage[]
}

/** The enabled services the catalog knows, each with its custom console's label and pages. */
function navServices(enabled: readonly string[], summaries: ServiceSummary[]): NavService[] {
  const enabledSet = new Set(enabled)
  return summaries
    .filter((summary) => enabledSet.has(summary.service))
    .map((summary) => {
      const view = serviceViews.find((v) => v.service === summary.service)
      return {
        service: summary.service,
        label: view?.label ?? summary.name,
        icon: view?.icon ?? BoxIcon,
        category: summary.category,
        pages: view?.pages ?? [],
      }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

/**
 * The left panel: the catalog, the way to choose services, then each enabled
 * service under its category (in the protocol's order). A service opens out to
 * its pages while one of them is showing; its chevron collapses or expands it,
 * so every service can be collapsed. A service lists its operations, then its
 * custom console's pages; one without a custom console lists its generic
 * console first.
 * Navigation uses Buttons, not links: the agent bridge only sees ui-sdk
 * components, so this keeps every route reachable by an agent too.
 */
export function SideNav() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const instance = useHealthyInstance()
  const enabled = useEnabledServices()
  return (
    <nav aria-label="Main" className="flex flex-col gap-4 p-2">
      {instance ? (
        <EnabledServices instance={instance} pathname={pathname} />
      ) : (
        <MainEntries pathname={pathname} listed={listedServices(enabled, undefined)} />
      )}
    </nav>
  )
}

/** Catalog and Choose services. `listed` are the services the panel lists below them. */
function MainEntries({ pathname, listed }: { pathname: string; listed: readonly string[] }) {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-0.5">
      <NavButton
        label="Catalog"
        icon={<ListChecksIcon data-icon="inline-start" />}
        current={catalogIsCurrent(pathname, listed)}
        onClick={() => navigate({ to: "/catalog" })}
      />
      <NavButton
        label="Choose services"
        icon={<SquareCheckIcon data-icon="inline-start" />}
        current={pathname === "/services"}
        onClick={() => navigate({ to: "/services" })}
      />
    </div>
  )
}

/** The main entries, then the enabled services under their categories; or a word on choosing some. */
function EnabledServices({ instance, pathname }: { instance: string; pathname: string }) {
  const enabled = useEnabledServices()
  const services = useServices(instance)
  const list = navServices(enabled, services.data?.services ?? [])
  const catalog = services.data?.services.map((summary) => summary.service)
  const main = <MainEntries pathname={pathname} listed={listedServices(enabled, catalog)} />

  if (enabled.length === 0) {
    return (
      <>
        {main}
        <p className="px-2 text-sm text-muted-foreground">
          No services enabled yet. Pick the ones you work with in Choose services.
        </p>
      </>
    )
  }
  if (services.isPending) {
    return (
      <>
        {main}
        <Skeleton className="h-24" />
      </>
    )
  }
  if (services.isError) {
    return (
      <>
        {main}
        <p className="px-2 text-sm text-destructive">Couldn&apos;t read the services.</p>
      </>
    )
  }

  const shownCategories = categories.filter((category) =>
    list.some((entry) => entry.category === category),
  )
  return (
    <>
      {main}
      {shownCategories.map((category) => (
        <section key={category} aria-label={category} className="flex flex-col gap-0.5">
          <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{category}</h2>
          {list
            .filter((entry) => entry.category === category)
            .map((entry) => (
              <ServiceEntry key={entry.service} entry={entry} pathname={pathname} />
            ))}
        </section>
      ))}
    </>
  )
}

/**
 * One service: its name opens its first custom page (its generic console if it
 * has none), and the chevron beside it expands or collapses its pages. A
 * service is expanded while one of its pages is showing; once toggled, it stays
 * as the person left it until one of its pages opens or closes, or its name is
 * clicked, which always opens it out.
 */
function ServiceEntry({ entry, pathname }: { entry: NavService; pathname: string }) {
  const navigate = useNavigate()
  const service = entry.service
  const showing =
    onCatalogPageOf(pathname, service) || entry.pages.some((p) => isUnder(pathname, p.path))
  // A toggle holds while the service stays as it was when toggled (showing one
  // of its pages, or not): opening one of its pages opens it out again.
  const [toggled, setToggled] = useState<{ open: boolean; showing: boolean } | undefined>()
  const open = toggled?.showing === showing ? toggled.open : showing
  const Icon = entry.icon
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon
  const firstPage = entry.pages.at(0)
  const pagesId = `nav-${service}-pages`
  const openConsole = () => navigate({ to: consoleRoute, params: { service } })
  const openFirst = () => {
    // Forget the toggle: the page it opens is one of its own, so it opens out.
    setToggled(undefined)
    if (firstPage) {
      void navigate({ to: firstPage.path })
    } else {
      void openConsole()
    }
  }

  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-0.5">
        <div className="flex min-w-0 flex-1 flex-col">
          <NavButton
            label={entry.label}
            icon={<Icon data-icon="inline-start" />}
            current={false}
            onClick={openFirst}
          />
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`${open ? "Collapse" : "Expand"} ${entry.label}`}
          aria-expanded={open}
          aria-controls={pagesId}
          onClick={() => setToggled({ open: !open, showing })}
        >
          <Chevron className="text-muted-foreground" />
        </Button>
      </div>
      {open && (
        <div id={pagesId} className="ml-4 flex flex-col gap-0.5 border-l pl-2">
          {catalogEntries(service, entry.pages.length > 0, pathname).map((e) => (
            <NavButton
              key={e.label}
              label={e.label}
              current={e.current}
              onClick={() =>
                e.label === "Console"
                  ? openConsole()
                  : navigate({ to: operationsRoute, params: { service } })
              }
            />
          ))}
          {entry.pages.map((page) => (
            <NavButton
              key={page.path}
              label={page.label}
              current={isUnder(pathname, page.path)}
              onClick={() => navigate({ to: page.path })}
            />
          ))}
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
      title={label}
      onClick={onClick}
    >
      {icon}
      <span className="truncate">{label}</span>
    </Button>
  )
}

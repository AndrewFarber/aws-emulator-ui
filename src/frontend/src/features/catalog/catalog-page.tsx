import { Link } from "@tanstack/react-router"
import { createHoverCardController } from "@ui-sdk/react/hover-card"
import { ListChecksIcon } from "lucide-react"
import { useState } from "react"
import { useHello, useServices } from "@/api/queries"
import type { RegionParams } from "@/api/types"
import { categories, type ServiceSummary } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { useInstanceChoice, useWhere } from "@/components/instance-provider"
import { operationsRoute } from "@/components/nav-paths"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  allCategories,
  type CategoryFilter,
  CategorySelect,
  inCategory,
} from "@/features/services/category-select"
import { matchesSearch } from "@/features/services/search"
import { whereText } from "@/lib/region-choice"
import { notImplementedDescription, releaseText } from "./coverage"
import { DownloadCatalog } from "./download-catalog"
import { catalogsText, catalogToDownload } from "./releases"

/** The catalog: each service the instance's release covers, by category, with its coverage. */
export function CatalogPage() {
  const where = useWhere()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="catalog-title">
      <PageBreadcrumb crumbs={[{ label: "Catalog" }]} />
      <h1 id="catalog-title" className="font-heading text-lg font-medium">
        Catalog
      </h1>
      <ServiceCards where={where} />
    </section>
  )
}

/** One hover card for every service card: it shows the service its card was hovered for. */
const serviceDocs = createHoverCardController<ServiceSummary>()

function ServiceCards({ where }: { where: RegionParams }) {
  const services = useServices(where.instance)
  const release = useInstanceChoice().current?.release
  const hello = useHello().data
  const catalogs = hello?.catalogs ?? []
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState<CategoryFilter>(allCategories)

  if (services.isPending) {
    return <Skeleton className="h-24" />
  }
  if (services.isError) {
    return <CallFailed error={services.error}>Couldn't read the coverage</CallFailed>
  }

  const { catalog } = services.data
  const all = services.data.services
  const shown = all
    .filter((service) => matchesSearch(service, search))
    .filter((service) => inCategory(category, service.category))
    .sort((a, b) => a.name.localeCompare(b.name))
  const shownCategories = categories.filter((c) => shown.some((s) => s.category === c))
  const assumed = release !== catalog
  const downloadable = catalogToDownload(release, catalog, hello?.canDownload ?? false)
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {whereText(where)} runs {releaseText(release, catalog)}.
        {assumed &&
          " AWS Emulator UI has no catalog for its release, so it uses the newest catalog it has."}{" "}
        {catalogsText(catalogs)}
      </p>
      {downloadable && <DownloadCatalog release={downloadable} />}
      {all.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ListChecksIcon />
            </EmptyMedia>
            <EmptyTitle>No catalog for this release</EmptyTitle>
            <EmptyDescription>
              AWS Emulator UI doesn't know what this release covers. Calls still work.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4">
            <Input
              aria-label="Find a service"
              placeholder="Find a service by name or ID"
              className="max-w-sm"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <CategorySelect value={category} onChange={setCategory} />
          </div>
          {shownCategories.length === 0 && (
            <p className="text-sm text-muted-foreground">No service matches.</p>
          )}
          {shownCategories.map((c) => (
            <section key={c} aria-label={c} className="flex flex-col gap-2">
              <h2 className="font-heading text-sm font-medium">{c}</h2>
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {shown
                  .filter((service) => service.category === c)
                  .map((service) => (
                    <li key={service.service}>
                      <ServiceCard service={service} />
                    </li>
                  ))}
              </ul>
            </section>
          ))}
          <HoverCard controller={serviceDocs}>
            <HoverCardContent className="max-h-80 w-96 overflow-y-auto">
              {/* The shadcn wrapper drops the payload's type; every trigger passes a service. */}
              {(state) => <ServiceDocs service={state.payload as ServiceSummary | undefined} />}
            </HoverCardContent>
          </HoverCard>
        </>
      )}
    </div>
  )
}

/**
 * One service: its name and ID, how many of its operations the release
 * implements, and a bar of the share. It opens the service's operations; a
 * pause on it shows its documentation.
 */
function ServiceCard({ service }: { service: ServiceSummary }) {
  const implemented = service.operations - service.notImplemented
  const share = service.operations === 0 ? 0 : (implemented / service.operations) * 100
  return (
    <HoverCardTrigger
      controller={serviceDocs}
      payload={service}
      render={(props) => (
        <Link {...props} to={operationsRoute} params={{ service: service.service }} />
      )}
      className="flex h-full flex-col gap-2 rounded-lg border p-3 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{service.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{service.service}</span>
      </span>
      <span className="text-sm tabular-nums text-muted-foreground">
        {implemented} implemented ·{" "}
        <span title={notImplementedDescription}>{service.notImplemented} not implemented</span>
      </span>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
        <span className="block h-full bg-primary" style={{ width: `${share}%` }} />
      </span>
    </HoverCardTrigger>
  )
}

/** The hover card's content: the service's documentation, or a word that it has none. */
function ServiceDocs({ service }: { service: ServiceSummary | undefined }) {
  if (!service) {
    return null
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">{service.name}</p>
      <p className="whitespace-pre-line text-muted-foreground">
        {service.docs ?? "Its model has no documentation."}
      </p>
    </div>
  )
}

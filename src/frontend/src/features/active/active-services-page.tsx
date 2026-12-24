import { Link } from "@tanstack/react-router"
import { RefreshCwIcon } from "lucide-react"
import { useActiveServices, useServices } from "@/api/queries"
import type { RegionParams } from "@/api/types"
import { categories } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { useWhere } from "@/components/instance-provider"
import { consoleRoute } from "@/components/nav-paths"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { type ServicePage, serviceViews } from "@/features/service-views"
import { formatDate } from "@/lib/format"
import { type ActiveRow, activeCategories, type CustomConsole } from "./active-services"

/** Each custom console's label and first page, by service. */
const customConsoles = new Map<string, CustomConsole<ServicePage["path"]>>(
  serviceViews.flatMap((view) => {
    const first = view.pages.at(0)
    return first ? [[view.service, { label: view.label, path: first.path }]] : []
  }),
)

/**
 * Active services: every service with a successful write call in the
 * instance's CloudTrail event history (ontology rule 14), under its category,
 * each opening its custom console or else its generic console.
 */
export function ActiveServicesPage() {
  const where = useWhere()
  const active = useActiveServices(where)
  return (
    <section className="flex flex-col gap-4" aria-labelledby="active-title">
      <PageBreadcrumb crumbs={[{ label: "Active services" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="active-title" className="font-heading text-lg font-medium">
          Active services
        </h1>
        <Button
          variant="outline"
          size="sm"
          disabled={active.isFetching}
          onClick={() => void active.refetch()}
        >
          <RefreshCwIcon data-icon="inline-start" />
          Refresh
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        The services this instance&apos;s CloudTrail event history shows a successful write call to,
        since the instance started.
      </p>
      <ActiveList where={where} />
    </section>
  )
}

function ActiveList({ where }: { where: RegionParams }) {
  const active = useActiveServices(where)
  const services = useServices(where.instance)

  if (active.isPending || services.isPending) {
    return <Skeleton className="h-64" />
  }
  if (active.isError) {
    return <CallFailed error={active.error}>Couldn't read the event history</CallFailed>
  }
  if (services.isError) {
    return <CallFailed error={services.error}>Couldn't read the services</CallFailed>
  }

  const groups = activeCategories(
    active.data.services,
    services.data.services,
    categories,
    customConsoles,
  )
  if (groups.length === 0) {
    return <p className="text-sm text-muted-foreground">No service is active yet.</p>
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.map(({ category, rows }) => (
        <section key={category} className="flex flex-col gap-1" aria-label={category}>
          <h2 className="font-heading text-sm font-medium">{category}</h2>
          <Table aria-label={`${category} active services`}>
            <TableHeader>
              <TableRow>
                <TableHead>Service</TableHead>
                <TableHead>ID</TableHead>
                <TableHead className="text-right">Write calls</TableHead>
                <TableHead className="text-right">Last call</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.service}>
                  <TableCell className="w-full">
                    <ServiceLink row={row} />
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {row.service}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.calls}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {formatDate(row.lastCall)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ))}
    </div>
  )
}

/** A service's name, opening its custom console's first page, or else its generic console. */
function ServiceLink({ row }: { row: ActiveRow<ServicePage["path"]> }) {
  const className = "underline-offset-4 hover:underline"
  if (row.customPath) {
    return (
      <Link to={row.customPath} className={className}>
        {row.label}
      </Link>
    )
  }
  return (
    <Link to={consoleRoute} params={{ service: row.service }} className={className}>
      {row.label}
    </Link>
  )
}

import { useNavigate } from "@tanstack/react-router"
import { ListChecksIcon } from "lucide-react"

import { useServices } from "@/api/queries"
import type { ServiceSummary } from "@/api/types"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"
import { levelDescriptions, levelLabels, releaseText } from "./level-badge"

/** Shown levels, in column order; the engine counts every level. */
const columns = ["works", "partial", "none"] as const

/** The catalog: each service the instance's release covers, with its coverage counts. */
export function CatalogPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="catalog-title">
      <PageBreadcrumb crumbs={[{ label: "Catalog" }]} />
      <h1 id="catalog-title" className="font-heading text-lg font-medium">
        Catalog
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ServiceTable instance={instance} />}
    </section>
  )
}

function ServiceTable({ instance }: { instance: string }) {
  const services = useServices(instance)
  const navigate = useNavigate()

  if (services.isPending) {
    return <Skeleton className="h-24" />
  }
  if (services.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the coverage</AlertTitle>
        <AlertDescription>{errorMessage(services.error)}</AlertDescription>
      </Alert>
    )
  }

  const { release, releaseBasis } = services.data
  const list = services.data.services ?? []
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {instance} runs {releaseText(release, releaseBasis)}.
        {releaseBasis === "assumed" &&
          " Its release can't be read from the instance, so it is assumed to be the newest one Slipwork has a catalog for."}
      </p>
      {list.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ListChecksIcon />
            </EmptyMedia>
            <EmptyTitle>No catalog for this release</EmptyTitle>
            <EmptyDescription>
              Slipwork doesn't know what this release covers. Calls still work.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Service</TableHead>
              <TableHead className="text-right">Operations</TableHead>
              {columns.map((level) => (
                <TableHead key={level} className="text-right" title={levelDescriptions[level]}>
                  {levelLabels[level]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((service: ServiceSummary) => (
              <TableRow key={service.service}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() =>
                      navigate({ to: "/catalog/$service", params: { service: service.service } })
                    }
                  >
                    {service.name}
                  </Button>
                  <span className="ml-2 text-muted-foreground">{service.service}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{service.operations}</TableCell>
                {columns.map((level) => (
                  <TableCell key={level} className="text-right tabular-nums">
                    {service.counts?.[level] ?? 0}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

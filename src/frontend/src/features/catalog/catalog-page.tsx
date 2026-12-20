import { useNavigate } from "@tanstack/react-router"
import { ListChecksIcon } from "lucide-react"
import { useState } from "react"

import { useHello, useServices } from "@/api/queries"
import type { ServiceSummary } from "@/api/types"
import { useHealthyInstance, useInstanceChoice } from "@/components/instance-provider"
import { operationsRoute } from "@/components/nav-paths"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { matchesSearch } from "@/features/services/search"
import { errorMessage } from "@/lib/format"
import { notImplementedDescription, notImplementedText, releaseText } from "./coverage"
import { catalogsText } from "./releases"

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
  const release = useInstanceChoice().current?.release
  const catalogs = useHello().data?.catalogs ?? []
  const navigate = useNavigate()
  const [search, setSearch] = useState("")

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

  const { catalog } = services.data
  const all = services.data.services
  const list = all.filter((service) => matchesSearch(service, search))
  const assumed = release !== catalog
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {instance} runs {releaseText(release, catalog)}.
        {assumed &&
          " Slipwork has no catalog for its release, so it uses the newest catalog it has."}{" "}
        {catalogsText(catalogs)}
      </p>
      {all.length > 0 && (
        <Input
          aria-label="Find a service"
          placeholder="Find a service by name or ID"
          className="max-w-sm"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {all.length > 0 && list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No service matches.</p>
      ) : list.length === 0 ? (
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
              <TableHead className="text-right" title={notImplementedDescription}>
                {notImplementedText}
              </TableHead>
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
                      navigate({ to: operationsRoute, params: { service: service.service } })
                    }
                  >
                    {service.name}
                  </Button>
                  <span className="ml-2 text-muted-foreground">{service.service}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{service.operations}</TableCell>
                <TableCell className="text-right tabular-nums">{service.notImplemented}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

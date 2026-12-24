import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react"
import { useState } from "react"
import { useServices } from "@/api/queries"
import type { RegionParams } from "@/api/types"
import { categories } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { notImplementedDescription, notImplementedText } from "@/features/catalog/coverage"
import { allCategories, type CategoryFilter, CategorySelect, inCategory } from "./category-select"
import { setServiceEnabled, useEnabledServices } from "./enabled-services"
import { matchesSearch } from "./search"
import { defaultSort, nextSort, type Sort, type SortColumn, sortServices } from "./sort"

/**
 * Choose services: every catalogued service by category, each with a checkbox
 * that enables it, so the left panel lists it. Enabling changes only what the
 * person sees (ontology rule 12): the catalog still lists every service.
 */
export function ServicesPage() {
  const where = useWhere()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="services-title">
      <PageBreadcrumb crumbs={[{ label: "Choose services" }]} />
      <h1 id="services-title" className="font-heading text-lg font-medium">
        Choose services
      </h1>
      <p className="text-sm text-muted-foreground">
        The left panel shows only the services you enable here. The catalog still lists every
        service, and you can call any of them whether it&apos;s enabled or not.
      </p>
      <ServiceChoices where={where} />
    </section>
  )
}

function ServiceChoices({ where }: { where: RegionParams }) {
  const services = useServices(where.instance)
  const enabled = useEnabledServices()
  const [search, setSearch] = useState("")
  const [onlyEnabled, setOnlyEnabled] = useState(false)
  const [category, setCategory] = useState<CategoryFilter>(allCategories)
  const [sort, setSort] = useState<Sort>(defaultSort)

  if (services.isPending) {
    return <Skeleton className="h-64" />
  }
  if (services.isError) {
    return <CallFailed error={services.error}>Couldn't read the services</CallFailed>
  }

  const all = services.data.services
  const enabledSet = new Set(enabled)
  const enabledCount = all.filter((service) => enabledSet.has(service.service)).length
  const filtered = all
    .filter((service) => matchesSearch(service, search))
    .filter((service) => !onlyEnabled || enabledSet.has(service.service))
    .filter((service) => inCategory(category, service.category))
  const shown = sortServices(filtered, sort)
  const shownCategories = categories.filter((category) =>
    shown.some((service) => service.category === category),
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Input
          aria-label="Find a service"
          placeholder="Find a service by name or ID"
          className="max-w-sm"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <CategorySelect value={category} onChange={setCategory} />
        <div className="flex items-center gap-2 text-sm">
          <Switch
            aria-label="Only enabled services"
            checked={onlyEnabled}
            onCheckedChange={setOnlyEnabled}
          />
          <span>Only enabled</span>
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {enabledCount} of {all.length} services enabled
        </p>
      </div>
      {shownCategories.length === 0 && (
        <p className="text-sm text-muted-foreground">No service matches.</p>
      )}
      {shownCategories.map((category) => (
        <section key={category} className="flex flex-col gap-1" aria-label={category}>
          <h2 className="font-heading text-sm font-medium">{category}</h2>
          <Table aria-label={`${category} services`}>
            <TableHeader>
              <TableRow>
                <SortableHead column="name" sort={sort} onSort={setSort}>
                  Service
                </SortableHead>
                <SortableHead column="service" sort={sort} onSort={setSort}>
                  ID
                </SortableHead>
                <SortableHead
                  column="notImplemented"
                  sort={sort}
                  onSort={setSort}
                  className="text-right"
                  title={notImplementedDescription}
                >
                  {notImplementedText}
                </SortableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown
                .filter((service) => service.category === category)
                .map((service) => (
                  <TableRow key={service.service}>
                    <TableCell className="w-full">
                      <Label className="font-normal">
                        <Checkbox
                          checked={enabledSet.has(service.service)}
                          onCheckedChange={(next) =>
                            setServiceEnabled(service.service, next === true)
                          }
                        />
                        {service.name}
                      </Label>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{service.service}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {service.notImplemented} of {service.operations}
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

/** A column header whose button orders the rows by it, or flips the order. */
function SortableHead({
  column,
  sort,
  onSort,
  className,
  title,
  children,
}: {
  column: SortColumn
  sort: Sort
  onSort: (sort: Sort) => void
  className?: string
  title?: string
  children: React.ReactNode
}) {
  const sorted = sort.column === column
  const Icon = sorted
    ? sort.direction === "ascending"
      ? ArrowUpIcon
      : ArrowDownIcon
    : ArrowUpDownIcon
  return (
    <TableHead className={className} title={title} aria-sort={sorted ? sort.direction : undefined}>
      <Button
        variant="ghost"
        size="sm"
        className="-mx-2"
        onClick={() => onSort(nextSort(sort, column))}
      >
        {children}
        <Icon data-icon="inline-end" className={sorted ? undefined : "text-muted-foreground"} />
      </Button>
    </TableHead>
  )
}

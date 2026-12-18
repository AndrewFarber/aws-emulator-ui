import { useState } from "react"

import { useServices } from "@/api/queries"
import { type Category, categories } from "@/api/types"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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
import { errorMessage } from "@/lib/format"
import { setServiceEnabled, useEnabledServices } from "./enabled-services"
import { matchesSearch } from "./search"

/**
 * Choose services: every catalogued service by category, each with a checkbox
 * that enables it, so the left panel lists it. Enabling changes only what the
 * person sees (ontology rule 12): the catalog still lists every service.
 */
export function ServicesPage() {
  const instance = useHealthyInstance()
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
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ServiceChoices instance={instance} />}
    </section>
  )
}

/** The category filter's value for every category. */
const allCategories = "all"

function ServiceChoices({ instance }: { instance: string }) {
  const services = useServices(instance)
  const enabled = useEnabledServices()
  const [search, setSearch] = useState("")
  const [onlyEnabled, setOnlyEnabled] = useState(false)
  const [category, setCategory] = useState<Category | typeof allCategories>(allCategories)

  if (services.isPending) {
    return <Skeleton className="h-64" />
  }
  if (services.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the services</AlertTitle>
        <AlertDescription>{errorMessage(services.error)}</AlertDescription>
      </Alert>
    )
  }

  const all = services.data.services
  const enabledSet = new Set(enabled)
  const enabledCount = all.filter((service) => enabledSet.has(service.service)).length
  const shown = all
    .filter((service) => matchesSearch(service, search))
    .filter((service) => !onlyEnabled || enabledSet.has(service.service))
    .filter((service) => category === allCategories || service.category === category)
    .sort((a, b) => a.name.localeCompare(b.name))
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
        <Select
          value={category}
          onValueChange={(next) => setCategory((next as Category | null) ?? allCategories)}
        >
          <SelectTrigger aria-label="Category" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allCategories} label="All categories">
              All categories
            </SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c} label={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
                <TableHead>Service</TableHead>
                <TableHead>ID</TableHead>
                <TableHead className="text-right" title={notImplementedDescription}>
                  {notImplementedText}
                </TableHead>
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

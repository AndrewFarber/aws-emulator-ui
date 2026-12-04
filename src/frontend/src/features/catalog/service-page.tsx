import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { MousePointerClickIcon } from "lucide-react"
import { useState } from "react"

import { useServiceDescription } from "@/api/queries"
import type { Level, OperationDescription } from "@/api/types"
import { useHealthyInstance } from "@/components/instance-provider"
import { type Crumb, PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { serviceViews } from "@/features/service-views"
import { errorMessage } from "@/lib/format"
import { CallPanel } from "./call-panel"
import { LevelBadge, levelDescriptions, levelLabels, releaseText } from "./level-badge"

/** The levels to filter by, best first. */
const levels: Level[] = ["verified", "works", "partial", "none", "unknown"]

/** The level filter's choice for "show every level"; never a real level. */
const anyLevel = "any"

/** One service: its operations with their coverage, and a call to any of them. */
export function ServicePage() {
  const instance = useHealthyInstance()
  const { service } = useParams({ from: "/catalog/$service" })
  const { operation } = useSearch({ from: "/catalog/$service" })
  const navigate = useNavigate()
  // A service with its own UI goes by that UI's name ("S3"), else by its ID.
  const label = serviceViews.find((v) => v.service === service)?.label ?? service

  const crumbs: Crumb[] = [{ label: "Catalog", onOpen: () => navigate({ to: "/catalog" }) }]
  if (operation) {
    crumbs.push(
      { label, onOpen: () => navigate({ to: "/catalog/$service", params: { service } }) },
      { label: operation },
    )
  } else {
    crumbs.push({ label })
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="service-title">
      <PageBreadcrumb crumbs={crumbs} />
      <h1 id="service-title" className="font-heading text-lg font-medium">
        {label}
      </h1>
      {instance && <ServiceView instance={instance} service={service} />}
    </section>
  )
}

function ServiceView({ instance, service }: { instance: string; service: string }) {
  const description = useServiceDescription(instance, service)
  const { operation: chosen } = useSearch({ from: "/catalog/$service" })
  const navigate = useNavigate()

  if (description.isPending) {
    return <Skeleton className="h-64" />
  }
  if (description.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't describe {service}</AlertTitle>
        <AlertDescription>{errorMessage(description.error)}</AlertDescription>
      </Alert>
    )
  }

  const data = description.data
  const operations = data.operations ?? []
  const selected = operations.find((o) => o.name === chosen)
  const choose = (name: string) =>
    navigate({ to: "/catalog/$service", params: { service }, search: { operation: name } })

  return (
    <div className="flex flex-col gap-6">
      <p className="-mt-2 text-sm text-muted-foreground">
        {data.name} · API {data.apiVersion} · {releaseText(data.release, data.releaseBasis)}
      </p>
      <div className="grid items-start gap-6 md:grid-cols-[20rem_1fr]">
        <OperationList operations={operations} selected={selected?.name} onChoose={choose} />
        {selected ? (
          <OperationDetail
            // A new operation starts with a fresh form.
            key={selected.name}
            instance={instance}
            service={service}
            operation={selected}
          />
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MousePointerClickIcon />
              </EmptyMedia>
              <EmptyTitle>Choose an operation</EmptyTitle>
              <EmptyDescription>
                See how well this release covers it, then call it with a form built from its input.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>
    </div>
  )
}

function OperationList({
  operations,
  selected,
  onChoose,
}: {
  operations: OperationDescription[]
  selected?: string
  onChoose: (name: string) => void
}) {
  const [filter, setFilter] = useState("")
  const [level, setLevel] = useState<Level | null>(null)
  const shown = operations.filter(
    (o) =>
      o.name.toLowerCase().includes(filter.toLowerCase()) &&
      (level === null || o.coverage.level === level),
  )
  const filtered = filter !== "" || level !== null
  const clearFilters = () => {
    setFilter("")
    setLevel(null)
  }
  // How many operations each level has, shown beside it in the list of levels.
  const counts = (l: Level) => operations.filter((o) => o.coverage.level === l).length

  // Sticky, so the list stays in view while a long operation scrolls by.
  return (
    <nav aria-label="Operations" className="flex flex-col gap-2 md:sticky md:top-6">
      <Input
        aria-label="Find an operation"
        placeholder="Find an operation by name"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <Select
        value={level ?? anyLevel}
        onValueChange={(next) =>
          setLevel(next === anyLevel ? null : ((next as Level | null) ?? null))
        }
      >
        <SelectTrigger aria-label="Coverage level" className="w-full">
          <span className="text-muted-foreground">Coverage:</span>
          <SelectValue />
        </SelectTrigger>
        {/* The select draws only an item's label, so its count is part of the label. */}
        <SelectContent>
          <SelectItem value={anyLevel} label="Any level">
            Any level
          </SelectItem>
          {levels.map((l) => (
            <SelectItem
              key={l}
              value={l}
              label={`${levelLabels[l]} (${counts(l)})`}
              title={levelDescriptions[l]}
              disabled={counts(l) === 0}
            >
              {`${levelLabels[l]} (${counts(l)})`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        {filtered
          ? `${shown.length} of ${operations.length} operations match`
          : `${operations.length} operations`}
      </p>
      {shown.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          No operation matches these filters.
          <Button variant="outline" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>
      ) : (
        // As tall as the window allows, below the search, level and count.
        <div className="-mx-1 flex max-h-[calc(100svh-11rem)] flex-col overflow-y-auto rounded-lg border p-1 [scrollbar-width:thin]">
          {shown.map((o) => (
            <Button
              key={o.name}
              variant={o.name === selected ? "secondary" : "ghost"}
              size="sm"
              className="shrink-0 justify-between"
              title={o.name}
              aria-current={o.name === selected ? "page" : undefined}
              onClick={() => onChoose(o.name)}
            >
              <span className="truncate">{o.name}</span>
              <LevelBadge level={o.coverage.level} />
            </Button>
          ))}
        </div>
      )}
    </nav>
  )
}

function OperationDetail({
  instance,
  service,
  operation,
}: {
  instance: string
  service: string
  operation: OperationDescription
}) {
  const { coverage } = operation
  return (
    <article className="flex min-w-0 flex-col gap-4" aria-labelledby="operation-title">
      <header className="flex flex-wrap items-center gap-3">
        <h2 id="operation-title" className="font-heading text-base font-medium">
          {operation.name}
        </h2>
        <LevelBadge level={coverage.level} />
        <span className="text-sm text-muted-foreground">
          {levelDescriptions[coverage.level]} · {coverage.tests} fidelity tests call it
        </span>
      </header>

      {coverage.notes && <p className="text-sm">{coverage.notes}</p>}
      {(coverage.refused ?? []).map((r) => (
        <Alert key={`${r.location} ${r.name ?? ""}`}>
          <AlertTitle>Refused a {r.location}</AlertTitle>
          <AlertDescription>
            The instance answered 501 to a {r.location}
            {r.name ? ` (${r.name})` : ""} in an earlier call: the operation works, but not with
            that input.
          </AlertDescription>
        </Alert>
      ))}
      {(coverage.issues ?? []).length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Open issues in this release</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {(coverage.issues ?? []).map((issue) => (
              <li key={issue.id} title={issue.id}>
                {issue.title}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Separator />
      <h3 className="text-sm font-medium">Call</h3>
      <CallPanel instance={instance} service={service} operation={operation} />

      {operation.docs && (
        <>
          <Separator />
          <h3 className="text-sm font-medium">AWS documentation</h3>
          <p className="text-sm whitespace-pre-line text-muted-foreground">{operation.docs}</p>
        </>
      )}
    </article>
  )
}

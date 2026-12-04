import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { useState } from "react"

import { useServiceDescription } from "@/api/queries"
import type { Level, OperationDescription } from "@/api/types"
import { useHealthyInstance } from "@/components/instance-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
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
import { errorMessage } from "@/lib/format"
import { CallPanel } from "./call-panel"
import { LevelBadge, levelDescriptions, releaseText } from "./level-badge"

const levels: Level[] = ["works", "partial", "none", "verified", "unknown"]

/** One service: its operations with their coverage, and a call to any of them. */
export function ServicePage() {
  const instance = useHealthyInstance()
  const { service } = useParams({ from: "/services/$service" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="service-title">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Button
              variant="link"
              className="h-auto px-0"
              onClick={() => navigate({ to: "/services" })}
            >
              Services
            </Button>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage id="service-title">{service}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {instance && <ServiceView instance={instance} service={service} />}
    </section>
  )
}

function ServiceView({ instance, service }: { instance: string; service: string }) {
  const description = useServiceDescription(instance, service)
  const { operation: chosen } = useSearch({ from: "/services/$service" })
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
    navigate({ to: "/services/$service", params: { service }, search: { operation: name } })

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {data.name}, API {data.apiVersion}, in {releaseText(data.release, data.releaseBasis)}.
      </p>
      <div className="grid gap-6 md:grid-cols-[18rem_1fr]">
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
          <p className="text-sm text-muted-foreground">
            Choose an operation to see its coverage and call it.
          </p>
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

  return (
    <nav aria-label="Operations" className="flex flex-col gap-2">
      <Input
        aria-label="Find an operation"
        placeholder="Find an operation"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <Select
        value={level}
        placeholder="Every level"
        onValueChange={(next) => setLevel((next as Level | null) ?? null)}
      >
        <SelectTrigger aria-label="Level" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {levels.map((l) => (
            <SelectItem key={l} value={l}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        {shown.length} of {operations.length} operations
      </p>
      <div className="flex max-h-[32rem] flex-col overflow-y-auto">
        {shown.map((o) => (
          <Button
            key={o.name}
            variant={o.name === selected ? "secondary" : "ghost"}
            size="sm"
            className="justify-between"
            aria-current={o.name === selected ? "page" : undefined}
            onClick={() => onChoose(o.name)}
          >
            <span className="truncate">{o.name}</span>
            <LevelBadge level={o.coverage.level} />
          </Button>
        ))}
      </div>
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

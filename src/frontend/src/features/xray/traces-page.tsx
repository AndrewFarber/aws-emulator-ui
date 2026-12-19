import { useNavigate, useSearch } from "@tanstack/react-router"
import {
  ChevronDownIcon,
  EyeOffIcon,
  PauseIcon,
  PlayIcon,
  RouteIcon,
  SearchIcon,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"

import type {
  TraceDestinationName,
  TraceQuery,
  TraceService,
  TraceSummary,
  XRayGroup,
} from "@/api/xray/client"
import {
  useServiceGraph,
  useTraceDestination,
  useTraceSummaries,
  useUpdateTraceDestination,
  useXRayGroups,
} from "@/api/xray/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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
import {
  bothMatch,
  edgeClause,
  filterExamples,
  serviceClause,
  statusClause,
  type TracesSearch,
  traceIdFrom,
  urlClause,
  userClause,
  withClause,
} from "./filters"
import { formatSeconds, formatStart } from "./format"
import { SendTraceDialog } from "./send-trace-dialog"

const minute = 60_000

/** How far back the list looks. X-Ray searches at most 24 hours at a time. */
const ranges = [
  { value: "5m", label: "Last 5 minutes", ms: 5 * minute },
  { value: "15m", label: "Last 15 minutes", ms: 15 * minute },
  { value: "1h", label: "Last hour", ms: 60 * minute },
  { value: "6h", label: "Last 6 hours", ms: 6 * 60 * minute },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * minute },
] as const

type Range = (typeof ranges)[number]["value"]

/** The group picker's value for every trace; a group's name can't hold parentheses. */
const allTraces = "(all)"

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" })

/**
 * X-Ray: where segments go, and the recent traces, filtered by a group and a
 * filter expression, with the services they passed through.
 */
export function TracesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const search = useSearch({ from: "/xray/traces" })
  const [paused, setPaused] = useState(false)
  const openTrace = (trace: string) => navigate({ to: "/xray/traces/$trace", params: { trace } })
  /** Changes part of the page's search, keeping the rest. */
  const setSearch = (change: TracesSearch) =>
    navigate({ to: "/xray/traces", search: { ...search, ...change } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="traces-title">
      <PageBreadcrumb crumbs={[{ label: "X-Ray" }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="traces-title" className="font-heading text-lg font-medium">
          Traces
        </h1>
        <div className="flex items-center gap-2">
          <Button variant="outline" aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? (
              <PlayIcon data-icon="inline-start" />
            ) : (
              <PauseIcon data-icon="inline-start" />
            )}
            {paused ? "Resume" : "Pause"}
          </Button>
          <Button
            variant="outline"
            title="Traces can't be deleted; this hides every trace so far"
            onClick={() => setSearch({ since: Date.now() })}
          >
            <EyeOffIcon data-icon="inline-start" />
            Hide earlier traces
          </Button>
          {instance && <SendTraceDialog instance={instance} onOpen={openTrace} />}
        </div>
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <DestinationCard instance={instance} />}
      {instance && (
        <TraceTable
          instance={instance}
          search={search}
          paused={paused}
          onSearch={setSearch}
          onOpen={openTrace}
        />
      )}
    </section>
  )
}

/** The other destination, which "Change destination" switches to. */
function otherDestination(current: string): TraceDestinationName {
  return current === "CloudWatchLogs" ? "XRay" : "CloudWatchLogs"
}

/** What switching to a destination does, for the question before it. */
function destinationChange(next: TraceDestinationName): string {
  if (next === "XRay") {
    return "Every later segment goes to X-Ray again. Spans already in aws/spans stay there."
  }
  return (
    "Every later segment goes to the aws/spans log group in CloudWatch Logs (Transaction " +
    "Search). Segments already sent stay where they are."
  )
}

/** Where X-Ray sends the segments it receives: X-Ray itself, or CloudWatch Logs. */
function DestinationCard({ instance }: { instance: string }) {
  const destination = useTraceDestination(instance)
  const update = useUpdateTraceDestination(instance)
  const navigate = useNavigate()

  if (destination.isPending) {
    return <Skeleton className="h-16 sm:max-w-md" />
  }
  if (destination.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the segment destination</AlertTitle>
        <AlertDescription>{errorMessage(destination.error)}</AlertDescription>
      </Alert>
    )
  }
  const current = destination.data.destination
  const next = otherDestination(current)
  return (
    <div className="flex flex-col gap-2 sm:max-w-xl">
      <dl aria-label="Segment destination" className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">Segment destination</dt>
          <dd className="text-lg font-medium">{current || "—"}</dd>
        </div>
        <div className="rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">Status</dt>
          <dd className="text-lg font-medium">{destination.data.status || "—"}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <ConfirmButton
          trigger={<Button variant="outline" size="sm" disabled={update.isPending} />}
          title={`Send segments to ${next}?`}
          description={destinationChange(next)}
          confirmLabel="Change destination"
          agentConfirm={`Sends this instance's later X-Ray segments to ${next}`}
          done={`Segments now go to ${next}`}
          failed="Couldn't change the segment destination"
          onConfirm={() => update.mutateAsync(next)}
        >
          Change destination
        </ConfirmButton>
        {current === "CloudWatchLogs" && (
          <Button
            variant="link"
            size="sm"
            onClick={() =>
              navigate({ to: "/cloudwatchlogs/$group", params: { group: "aws/spans" } })
            }
          >
            Open the aws/spans log group
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        With CloudWatchLogs, segments also go to the aws/spans log group. Traces show here either
        way.
      </p>
    </div>
  )
}

function TraceTable({
  instance,
  search,
  paused,
  onSearch,
  onOpen,
}: {
  instance: string
  search: TracesSearch
  paused: boolean
  onSearch: (change: TracesSearch) => void
  onOpen: (trace: string) => void
}) {
  const [range, setRange] = useState<Range>("5m")
  // The field's text; the URL holds the filter expression last submitted.
  const [text, setText] = useState(search.filter ?? "")
  const groups = useXRayGroups(instance)
  const applied = search.filter ?? ""
  const rangeMs = ranges.find((r) => r.value === range)?.ms ?? 5 * minute

  // A filter set from elsewhere (a click, an annotation, a link) shows in the field.
  useEffect(() => {
    setText(applied)
  }, [applied])

  const group = search.group ? groups.data?.find((g) => g.name === search.group) : undefined
  const query: TraceQuery = {
    rangeMs,
    since: search.since,
    filter: bothMatch(group?.filterExpression ?? "", applied),
  }
  // Wait for the groups before listing, so a group's traces aren't shown unfiltered first.
  const groupPending = search.group !== undefined && groups.isPending
  const groupMissing = search.group !== undefined && groups.isSuccess && group === undefined

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const traceId = traceIdFrom(text)
    if (traceId) {
      onOpen(traceId)
      return
    }
    onSearch({ filter: text.trim() || undefined })
  }

  /** Adds a clause from a click to the filter, and applies it. */
  const addClause = (clause: string) => onSearch({ filter: withClause(applied, clause) })

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <GroupPicker
          groups={groups.data ?? []}
          value={search.group}
          onChange={(next) => onSearch({ group: next })}
        />
        <Input
          aria-label="Filter expression"
          placeholder='A filter expression, e.g. service("checkout") or fault, or a trace ID'
          autoComplete="off"
          spellCheck={false}
          className="min-w-64 flex-1 font-mono"
          value={text}
          onValueChange={(value) => setText(value)}
        />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" />}>
            Examples
            <ChevronDownIcon data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-72">
            <DropdownMenuLabel>Filter expressions</DropdownMenuLabel>
            {filterExamples.map((example) => (
              <DropdownMenuItem
                key={example.expression}
                onSelect={() => onSearch({ filter: example.expression })}
              >
                <span className="flex flex-col">
                  <span>{example.label}</span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {example.expression}
                  </span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Select value={range} onValueChange={(next) => setRange((next as Range | null) ?? "5m")}>
          <SelectTrigger aria-label="Time range" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ranges.map((r) => (
              <SelectItem key={r.value} value={r.value} label={r.label}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" variant="outline">
          <SearchIcon data-icon="inline-start" />
          Filter
        </Button>
      </form>
      {groupMissing && (
        <Alert>
          <AlertTitle>No group named {search.group}</AlertTitle>
          <AlertDescription>The list shows every trace instead.</AlertDescription>
        </Alert>
      )}
      {groupPending ? (
        <Skeleton className="h-16" />
      ) : (
        <TraceList
          instance={instance}
          query={query}
          group={group}
          filtered={applied !== "" || group !== undefined}
          paused={paused}
          onShowAll={() => onSearch({ since: undefined })}
          onAdd={addClause}
          onOpen={onOpen}
        />
      )}
    </div>
  )
}

/** Picks a group: the list then shows only traces its filter expression matches. */
function GroupPicker({
  groups,
  value,
  onChange,
}: {
  groups: XRayGroup[]
  value: string | undefined
  onChange: (group: string | undefined) => void
}) {
  // Groups with no filter expression (Default) match every trace; picking one changes nothing.
  const filtering = groups.filter((g) => g.filterExpression !== "")
  return (
    <Select
      value={value ?? allTraces}
      onValueChange={(next) => onChange(next && next !== allTraces ? next : undefined)}
    >
      <SelectTrigger aria-label="Group" className="w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={allTraces} label="All traces">
          All traces
        </SelectItem>
        {filtering.map((g) => (
          <SelectItem key={g.arn || g.name} value={g.name} label={g.name}>
            {g.name}
          </SelectItem>
        ))}
        {value && !filtering.some((g) => g.name === value) && (
          <SelectItem value={value} label={value}>
            {value}
          </SelectItem>
        )}
      </SelectContent>
    </Select>
  )
}

function TraceList({
  instance,
  query,
  group,
  filtered,
  paused,
  onShowAll,
  onAdd,
  onOpen,
}: {
  instance: string
  query: TraceQuery
  group: XRayGroup | undefined
  filtered: boolean
  paused: boolean
  onShowAll: () => void
  onAdd: (clause: string) => void
  onOpen: (trace: string) => void
}) {
  const traces = useTraceSummaries(instance, query, paused)
  // The last list X-Ray returned, kept on screen when a filter expression it can't read fails.
  const lastList = useRef<TraceSummary[] | undefined>(undefined)
  if (traces.isSuccess && !traces.isPlaceholderData) {
    lastList.current = traces.data
  }
  const list = traces.data ?? (traces.isError ? lastList.current : undefined)

  let body: React.ReactNode
  if (list === undefined && traces.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (list === undefined) {
    body = null // the error under the field says why
  } else if (list.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <RouteIcon />
          </EmptyMedia>
          <EmptyTitle>{filtered ? "No traces match" : "No traces in this time range"}</EmptyTitle>
          <EmptyDescription>
            Send a test trace here, or run code instrumented with an X-Ray or OpenTelemetry SDK
            against this instance.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = <TraceRows traces={list} onAdd={onAdd} onOpen={onOpen} />
  }

  const noun = list?.length === 1 ? "trace" : "traces"
  const count = list === undefined ? "" : `${list.length} ${noun}`
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {traces.isError && (
        <FieldError>Couldn't list traces: {errorMessage(traces.error)}</FieldError>
      )}
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>
          {count}
          {count && ", "}newest first; {paused ? "paused." : "refreshed every 5 seconds."}
        </span>
        {query.since !== undefined && (
          <>
            <span>Traces before {clock.format(query.since)} are hidden.</span>
            <Button variant="link" size="xs" className="h-auto px-0" onClick={onShowAll}>
              Show them
            </Button>
          </>
        )}
      </p>
      {body}
      <ServicesInRange
        instance={instance}
        query={query}
        group={group}
        paused={paused}
        onAdd={onAdd}
      />
    </div>
  )
}

function TraceRows({
  traces,
  onAdd,
  onOpen,
}: {
  traces: TraceSummary[]
  onAdd: (clause: string) => void
  onOpen: (trace: string) => void
}) {
  return (
    <Table aria-label="Traces">
      <TableHeader>
        <TableRow>
          <TableHead>Trace ID</TableHead>
          <TableHead>Started</TableHead>
          <TableHead className="text-right">Duration</TableHead>
          <TableHead className="text-right">Response time</TableHead>
          <TableHead>Request</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Services</TableHead>
          <TableHead>User</TableHead>
          <TableHead>Outcome</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {traces.map((t) => (
          <TableRow key={t.id}>
            <TableCell>
              <Button
                variant="link"
                className="h-auto px-0 font-mono text-xs"
                onClick={() => onOpen(t.id)}
              >
                {t.id}
              </Button>
            </TableCell>
            <TableCell className="text-muted-foreground">{formatStart(t.start)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatSeconds(t.duration)}</TableCell>
            <TableCell className="text-right tabular-nums">
              {formatSeconds(t.responseTime)}
            </TableCell>
            <TableCell className="max-w-72">
              <Request trace={t} onAdd={onAdd} />
            </TableCell>
            <TableCell>
              {t.status === undefined ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                <FilterChip
                  label={String(t.status)}
                  what={`status ${t.status}`}
                  onClick={() => onAdd(statusClause(t.status ?? 0))}
                />
              )}
            </TableCell>
            <TableCell>
              <span className="flex flex-wrap gap-1">
                {t.services.length === 0 && <span className="text-muted-foreground">—</span>}
                {t.services.map((name) => (
                  <FilterChip
                    key={name}
                    label={name}
                    what={`service ${name}`}
                    onClick={() => onAdd(serviceClause(name))}
                  />
                ))}
              </span>
            </TableCell>
            <TableCell>
              <span className="flex flex-wrap gap-1">
                {t.users.length === 0 && <span className="text-muted-foreground">—</span>}
                {t.users.map((user) => (
                  <FilterChip
                    key={user}
                    label={user}
                    what={`user ${user}`}
                    onClick={() => onAdd(userClause(user))}
                  />
                ))}
              </span>
            </TableCell>
            <TableCell>
              <Outcome trace={t} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** A value in a row that adds a clause matching it to the filter. */
function FilterChip({
  label,
  what,
  onClick,
}: {
  label: string
  /** What it filters by, for its accessible name: "service checkout". */
  what: string
  onClick: () => void
}) {
  return (
    <Button
      variant="outline"
      size="xs"
      className="max-w-48 font-mono"
      aria-label={`Filter by ${what}`}
      title={`Add ${what} to the filter`}
      onClick={onClick}
    >
      <span className="truncate">{label}</span>
    </Button>
  )
}

/** The trace's HTTP request, when its entry segment recorded one; its URL filters. */
function Request({ trace, onAdd }: { trace: TraceSummary; onAdd: (clause: string) => void }) {
  if (!trace.method && !trace.url) {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <span className="flex min-w-0 items-center gap-1 font-mono text-xs">
      {trace.method && <span>{trace.method}</span>}
      {trace.url && (
        <FilterChip
          label={trace.url}
          what={`URL ${trace.url}`}
          onClick={() => onAdd(urlClause(trace.url ?? ""))}
        />
      )}
    </span>
  )
}

/** Badges for a fault (5xx), an error (4xx), a throttle (429), and a partial trace. */
function Outcome({ trace }: { trace: TraceSummary }) {
  const marked = trace.hasFault || trace.hasError || trace.hasThrottle
  return (
    <span className="flex gap-1">
      {!marked && <Badge variant="secondary">OK</Badge>}
      {trace.hasFault && <Badge variant="destructive">Fault</Badge>}
      {trace.hasError && <Badge variant="outline">Error</Badge>}
      {trace.hasThrottle && <Badge variant="outline">Throttle</Badge>}
      {trace.partial && (
        <Badge variant="outline" title="Some segments are in progress or haven't arrived">
          Partial
        </Badge>
      )}
    </span>
  )
}

/**
 * Every service across the time range's traces (GetServiceGraph), read only
 * once opened. The filter expression doesn't apply: X-Ray's service graph
 * takes a group, not an expression.
 */
function ServicesInRange({
  instance,
  query,
  group,
  paused,
  onAdd,
}: {
  instance: string
  query: TraceQuery
  group: XRayGroup | undefined
  paused: boolean
  onAdd: (clause: string) => void
}) {
  const [open, setOpen] = useState(false)
  const graph = useServiceGraph(
    instance,
    { rangeMs: query.rangeMs, since: query.since },
    group?.name,
    { enabled: open, paused },
  )

  let body: React.ReactNode
  if (!open) {
    body = null
  } else if (graph.isPending) {
    body = <Skeleton className="h-16" />
  } else if (graph.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the service graph</AlertTitle>
        <AlertDescription>{errorMessage(graph.error)}</AlertDescription>
      </Alert>
    )
  } else if (graph.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No services in this time range.</p>
  } else {
    body = <ServiceRows services={graph.data} onAdd={onAdd} />
  }

  return (
    <details
      className="flex flex-col gap-2 rounded-lg border p-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">
        Services in this range{graph.data ? ` (${graph.data.length})` : ""}
        {group && <span className="font-normal text-muted-foreground"> · group {group.name}</span>}
      </summary>
      <div className="pt-3">{body}</div>
    </details>
  )
}

function ServiceRows({
  services,
  onAdd,
}: {
  services: TraceService[]
  onAdd: (clause: string) => void
}) {
  return (
    <Table aria-label="Services in this range">
      <TableHeader>
        <TableRow>
          <TableHead>Service</TableHead>
          <TableHead>Type</TableHead>
          <TableHead className="text-right">Requests</TableHead>
          <TableHead className="text-right">Errors</TableHead>
          <TableHead className="text-right">Faults</TableHead>
          <TableHead>Calls</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {services.map((service) => (
          <TableRow key={service.referenceId}>
            <TableCell>
              <FilterChip
                label={service.name}
                what={`service ${service.name}`}
                onClick={() => onAdd(serviceClause(service.name))}
              />
            </TableCell>
            <TableCell className="text-muted-foreground">{service.type ?? "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{service.requests}</TableCell>
            <TableCell className="text-right tabular-nums">{service.errors}</TableCell>
            <TableCell className="text-right tabular-nums">{service.faults}</TableCell>
            <TableCell>
              {service.edges.length === 0 && <span className="text-muted-foreground">—</span>}
              <span className="flex flex-col gap-0.5">
                {service.edges.map((edge) => {
                  const called = services.find((s) => s.referenceId === edge.to)
                  if (!called) return null
                  const plural = edge.calls === 1 ? "call" : "calls"
                  const seconds = edge.averageSeconds
                  const average = seconds === undefined ? "" : `, ${formatSeconds(seconds)}`
                  return (
                    <Button
                      key={edge.to}
                      variant="link"
                      size="xs"
                      className="h-auto justify-start px-0 text-xs"
                      aria-label={`Filter by calls from ${service.name} to ${called.name}`}
                      onClick={() => onAdd(edgeClause(service.name, called.name))}
                    >
                      → {called.name}: {edge.calls} {plural}
                      {average}
                    </Button>
                  )
                })}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

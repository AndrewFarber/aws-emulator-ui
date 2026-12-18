import { useNavigate } from "@tanstack/react-router"
import { RouteIcon, SearchIcon } from "lucide-react"
import { useState } from "react"

import type { TraceSummary } from "@/api/xray/client"
import { useTraceDestination, useTraceSummaries } from "@/api/xray/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { formatSeconds, formatStart } from "./format"
import { SendTraceDialog } from "./send-trace-dialog"

const minute = 60_000

/** How far back the list looks. X-Ray searches at most 24 hours at a time. */
const ranges = [
  { value: "5m", label: "Last 5 minutes", ms: 5 * minute },
  { value: "1h", label: "Last hour", ms: 60 * minute },
  { value: "6h", label: "Last 6 hours", ms: 6 * 60 * minute },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * minute },
] as const

type Range = (typeof ranges)[number]["value"]

/** X-Ray: where segments go, and the recent traces, filtered. */
export function TracesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openTrace = (trace: string) => navigate({ to: "/xray/$trace", params: { trace } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="traces-title">
      <PageBreadcrumb crumbs={[{ label: "X-Ray" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="traces-title" className="font-heading text-lg font-medium">
          Traces
        </h1>
        {instance && <SendTraceDialog instance={instance} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <DestinationCard instance={instance} />}
      {instance && <TraceTable instance={instance} onOpen={openTrace} />}
    </section>
  )
}

/** Where X-Ray sends the segments it receives: X-Ray itself, or CloudWatch Logs. */
function DestinationCard({ instance }: { instance: string }) {
  const destination = useTraceDestination(instance)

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
  return (
    <dl aria-label="Segment destination" className="grid grid-cols-2 gap-3 sm:max-w-md">
      <div className="rounded-lg border p-3">
        <dt className="text-xs text-muted-foreground">Segment destination</dt>
        <dd className="text-lg font-medium">{destination.data.destination || "—"}</dd>
      </div>
      <div className="rounded-lg border p-3">
        <dt className="text-xs text-muted-foreground">Status</dt>
        <dd className="text-lg font-medium">{destination.data.status || "—"}</dd>
      </div>
      <p className="col-span-2 text-xs text-muted-foreground">
        With CloudWatchLogs, segments also go to the aws/spans log group. Traces show here either
        way.
      </p>
    </dl>
  )
}

function TraceTable({ instance, onOpen }: { instance: string; onOpen: (trace: string) => void }) {
  const [range, setRange] = useState<Range>("5m")
  const [filter, setFilter] = useState("")
  // The filter expression last submitted; typing doesn't search until then.
  const [applied, setApplied] = useState("")
  const rangeMs = ranges.find((r) => r.value === range)?.ms ?? 5 * minute
  const traces = useTraceSummaries(instance, rangeMs, applied)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setApplied(filter.trim())
  }

  let body: React.ReactNode
  if (traces.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (traces.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list traces</AlertTitle>
        <AlertDescription>{errorMessage(traces.error)}</AlertDescription>
      </Alert>
    )
  } else if (traces.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <RouteIcon />
          </EmptyMedia>
          <EmptyTitle>{applied ? "No traces match" : "No traces in this time range"}</EmptyTitle>
          <EmptyDescription>
            Send a test trace here, or run code instrumented with an X-Ray or OpenTelemetry SDK
            against this instance.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Trace ID</TableHead>
            <TableHead>Started</TableHead>
            <TableHead className="text-right">Duration</TableHead>
            <TableHead className="text-right">Response time</TableHead>
            <TableHead>Request</TableHead>
            <TableHead>Outcome</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {traces.data.map((t) => (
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
                <Request trace={t} />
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

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Filter expression"
          placeholder='Filter expression, e.g. service("checkout") or responsetime > 1; empty for all'
          autoComplete="off"
          spellCheck={false}
          className="min-w-64 flex-1 font-mono"
          value={filter}
          onValueChange={(value) => setFilter(value)}
        />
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
      <p className="text-xs text-muted-foreground">Newest first; refreshed every 5 seconds.</p>
      {body}
    </div>
  )
}

/** The trace's HTTP request, when its entry segment recorded one. */
function Request({ trace }: { trace: TraceSummary }) {
  if (!trace.method && !trace.url && trace.status === undefined) {
    return <span className="text-muted-foreground">—</span>
  }
  return (
    <span className="block truncate font-mono text-xs">
      {[trace.method, trace.url, trace.status].filter((part) => part !== undefined).join(" ")}
    </span>
  )
}

/** Badges for a fault (5xx), an error (4xx) and a throttle (429); "OK" with none. */
function Outcome({ trace }: { trace: TraceSummary }) {
  if (!trace.hasFault && !trace.hasError && !trace.hasThrottle) {
    return <Badge variant="secondary">OK</Badge>
  }
  return (
    <span className="flex gap-1">
      {trace.hasFault && <Badge variant="destructive">Fault</Badge>}
      {trace.hasError && <Badge variant="outline">Error</Badge>}
      {trace.hasThrottle && <Badge variant="outline">Throttle</Badge>}
    </span>
  )
}

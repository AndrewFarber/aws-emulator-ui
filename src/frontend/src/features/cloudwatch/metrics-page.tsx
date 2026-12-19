import { useNavigate } from "@tanstack/react-router"
import { ChartLineIcon } from "lucide-react"
import { useState } from "react"

import { type Metric, metricKey } from "@/api/cloudwatch/client"
import { useAlarms, useMetricData, useMetrics } from "@/api/cloudwatch/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { AlarmStateBadge } from "./alarm-state-badge"
import { alarmsOnMetric, metricMatches } from "./cloudwatch-data"
import { dimensionsText, metricText, periods, statistics } from "./format"
import { MetricChart } from "./metric-chart"
import { PutMetricDataDialog } from "./put-metric-data-dialog"

const hour = 60 * 60 * 1000

/** How far back the chart looks, and the period it starts with. */
const ranges = [
  { value: "1h", label: "Last hour", ms: hour, period: 60 },
  { value: "6h", label: "Last 6 hours", ms: 6 * hour, period: 300 },
  { value: "24h", label: "Last 24 hours", ms: 24 * hour, period: 900 },
] as const

type Range = (typeof ranges)[number]["value"]

/** The namespace select's value for "every namespace". */
const allNamespaces = "all"

/** Every metric of the instance, filtered by namespace and name; pick one to chart it. */
export function MetricsPage() {
  const instance = useHealthyInstance()
  const [selected, setSelected] = useState<Metric | undefined>(undefined)

  return (
    <section className="flex flex-col gap-4" aria-labelledby="metrics-title">
      <PageBreadcrumb crumbs={[{ label: "CloudWatch" }, { label: "Metrics" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="metrics-title" className="font-heading text-lg font-medium">
          CloudWatch metrics
        </h1>
        {instance && (
          <PutMetricDataDialog instance={instance} selected={selected} onPut={setSelected} />
        )}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && selected && (
        <MetricPanel
          key={metricKey(selected)}
          instance={instance}
          metric={selected}
          onClose={() => setSelected(undefined)}
        />
      )}
      {instance && <MetricList instance={instance} selected={selected} onSelect={setSelected} />}
    </section>
  )
}

/** The selected metric's chart, with its range, statistic and period. */
function MetricPanel({
  instance,
  metric,
  onClose,
}: {
  instance: string
  metric: Metric
  onClose: () => void
}) {
  const [range, setRange] = useState<Range>("1h")
  const [statistic, setStatistic] = useState<string>("Average")
  const [period, setPeriod] = useState(60)
  const rangeMs = ranges.find((r) => r.value === range)?.ms ?? hour
  const data = useMetricData(instance, { metric, statistic, period }, rangeMs)

  function changeRange(next: Range) {
    setRange(next)
    // Each range starts with a period that gives a readable number of datapoints.
    setPeriod(ranges.find((r) => r.value === next)?.period ?? 60)
  }

  const dimensions = dimensionsText(metric.dimensions)
  return (
    <section className="flex flex-col gap-3 rounded-lg border p-4" aria-labelledby="metric-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="metric-title" className="font-heading text-base font-medium">
            {metricText(metric)}
          </h2>
          <p className="font-mono text-xs text-muted-foreground">{dimensions || "No dimensions"}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close chart
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={range} onValueChange={(next) => changeRange((next as Range | null) ?? "1h")}>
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
        <Select value={statistic} onValueChange={(next) => setStatistic(next ?? "Average")}>
          <SelectTrigger aria-label="Statistic" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statistics.map((s) => (
              <SelectItem key={s} value={s} label={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(period)} onValueChange={(next) => setPeriod(Number(next ?? "60"))}>
          <SelectTrigger aria-label="Period" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {periods.map((p) => (
              <SelectItem key={p.seconds} value={String(p.seconds)} label={p.label}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {data.isPending && <Skeleton className="h-52" />}
      {data.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read the metric</AlertTitle>
          <AlertDescription>{errorMessage(data.error)}</AlertDescription>
        </Alert>
      )}
      {data.data && (
        <MetricChart
          label={`${statistic} per ${period} s`}
          points={data.data.points}
          start={data.data.start}
          end={data.data.end}
        />
      )}
      <AlarmsOnMetric instance={instance} metric={metric} />
    </section>
  )
}

/** The alarms that watch the charted metric, each opening its page. */
function AlarmsOnMetric({ instance, metric }: { instance: string; metric: Metric }) {
  const alarms = useAlarms(instance)
  const navigate = useNavigate()
  const watching = alarmsOnMetric(alarms.data ?? [], metric)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">
        {watching.length === 0 ? "No alarm watches this metric." : "Alarms on this metric:"}
      </span>
      {watching.map((a) => (
        <Button
          key={a.arn}
          variant="outline"
          size="sm"
          onClick={() => navigate({ to: "/cloudwatch/alarms/$alarm", params: { alarm: a.name } })}
        >
          <AlarmStateBadge state={a.state} />
          {a.name}
        </Button>
      ))}
    </div>
  )
}

/** The metrics, filtered by namespace (through ListMetrics), and by name or dimension (here). */
function MetricList({
  instance,
  selected,
  onSelect,
}: {
  instance: string
  selected?: Metric
  onSelect: (metric: Metric) => void
}) {
  const [namespace, setNamespace] = useState(allNamespaces)
  const [nameFilter, setNameFilter] = useState("")
  // Every metric, for the namespace select; and the metrics of the chosen namespace.
  const everything = useMetrics(instance, "")
  const metrics = useMetrics(instance, namespace === allNamespaces ? "" : namespace)

  const namespaces = [...new Set((everything.data ?? []).map((m) => m.namespace))].sort()
  const filter = nameFilter.trim()
  const shown = (metrics.data ?? []).filter((m) => metricMatches(m, filter))
  const selectedKey = selected ? metricKey(selected) : undefined

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={namespace} onValueChange={(next) => setNamespace(next ?? allNamespaces)}>
          <SelectTrigger aria-label="Namespace" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allNamespaces} label="All namespaces">
              All namespaces
            </SelectItem>
            {namespaces.map((n) => (
              <SelectItem key={n} value={n} label={n}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          aria-label="Metric name filter"
          placeholder="Metric name or dimension value"
          autoComplete="off"
          spellCheck={false}
          className="max-w-64"
          value={nameFilter}
          onValueChange={(value) => setNameFilter(value)}
        />
      </div>
      {metrics.isPending && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      )}
      {metrics.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list metrics</AlertTitle>
          <AlertDescription>{errorMessage(metrics.error)}</AlertDescription>
        </Alert>
      )}
      {metrics.isSuccess && shown.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ChartLineIcon />
            </EmptyMedia>
            <EmptyTitle>
              No metrics{filter || namespace !== allNamespaces ? " match" : " yet"}
            </EmptyTitle>
            <EmptyDescription>
              Put a datapoint to create one; services such as SQS and SNS add their own as they are
              used.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {shown.length > 0 && (
        <Table aria-label="Metrics">
          <TableHeader>
            <TableRow>
              <TableHead>Namespace</TableHead>
              <TableHead>Metric</TableHead>
              <TableHead>Dimensions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((m) => {
              const key = metricKey(m)
              return (
                <TableRow key={key} data-state={key === selectedKey ? "selected" : undefined}>
                  <TableCell className="text-xs text-muted-foreground">{m.namespace}</TableCell>
                  <TableCell>
                    <Button
                      variant="link"
                      className="h-auto px-0"
                      aria-pressed={key === selectedKey}
                      onClick={() => onSelect(m)}
                    >
                      {m.name}
                    </Button>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {dimensionsText(m.dimensions) || "—"}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

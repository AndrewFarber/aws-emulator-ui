import { useNavigate, useParams } from "@tanstack/react-router"
import { HistoryIcon } from "lucide-react"

import type { Alarm } from "@/api/cloudwatch/client"
import {
  useAlarm,
  useAlarmHistory,
  useMetricData,
  useSetAlarmActionsEnabled,
} from "@/api/cloudwatch/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { AlarmStateBadge } from "./alarm-state-badge"
import { actionLabel, alarmMetricText, conditionText, dimensionsText, formatTime } from "./format"
import { MetricChart } from "./metric-chart"
import { SetStateDialog } from "./set-state-dialog"

const hour = 60 * 60 * 1000

/** One alarm: its state and why, what it watches, its actions, history and metric. */
export function AlarmPage() {
  const instance = useHealthyInstance()
  const { alarm } = useParams({ from: "/cloudwatch/alarms/$alarm" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="alarm-title">
      <PageBreadcrumb
        crumbs={[
          { label: "CloudWatch" },
          { label: "Alarms", onOpen: () => navigate({ to: "/cloudwatch/alarms" }) },
          { label: alarm },
        ]}
      />
      {instance ? (
        <AlarmView instance={instance} name={alarm} />
      ) : (
        <h1 id="alarm-title" className="font-heading text-lg font-medium">
          {alarm}
        </h1>
      )}
    </section>
  )
}

function AlarmView({ instance, name }: { instance: string; name: string }) {
  const alarm = useAlarm(instance, name)

  if (alarm.isPending) {
    return <Skeleton className="h-32" />
  }
  if (alarm.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open alarm {name}</AlertTitle>
        <AlertDescription>{errorMessage(alarm.error)}</AlertDescription>
      </Alert>
    )
  }
  const a = alarm.data
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 id="alarm-title" className="font-heading text-lg font-medium">
              {name}
            </h1>
            <AlarmStateBadge state={a.state} />
          </div>
          <p className="truncate font-mono text-xs text-muted-foreground">{a.arn}</p>
        </div>
        <SetStateDialog instance={instance} alarm={name} />
      </div>
      <StateSummary alarm={a} />
      <Details alarm={a} />
      <Actions instance={instance} alarm={a} />
      {a.metric && a.statistic && a.period && <AlarmChart instance={instance} alarm={a} />}
      <History instance={instance} name={name} />
    </div>
  )
}

function StateSummary({ alarm }: { alarm: Alarm }) {
  return (
    <div className="rounded-lg border p-3 text-sm">
      <p>{alarm.reason || "No reason given."}</p>
      <p className="mt-1 text-xs text-muted-foreground">Since {formatTime(alarm.stateUpdated)}</p>
    </div>
  )
}

function Details({ alarm }: { alarm: Alarm }) {
  const rows = [
    { label: "Metric", value: alarmMetricText(alarm) },
    {
      label: "Dimensions",
      value: alarm.metric ? dimensionsText(alarm.metric.dimensions) || "None" : "—",
    },
    { label: alarm.type === "composite" ? "Rule" : "Condition", value: conditionText(alarm) },
    { label: "Missing data", value: alarm.treatMissingData ?? "—" },
    { label: "Description", value: alarm.description || "None" },
  ]
  return (
    <dl aria-label="Alarm" className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="break-all">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Actions({ instance, alarm }: { instance: string; alarm: Alarm }) {
  const setEnabled = useSetAlarmActionsEnabled(instance, alarm.name)
  const groups = [
    { label: "On ALARM", arns: alarm.alarmActions },
    { label: "On OK", arns: alarm.okActions },
    { label: "On insufficient data", arns: alarm.insufficientDataActions },
  ]

  async function toggle(enabled: boolean) {
    try {
      await setEnabled.mutateAsync(enabled)
    } catch (err) {
      toast.error("Couldn't change the alarm's actions", { description: errorMessage(err) })
      return
    }
    toast.success(enabled ? "Actions enabled" : "Actions disabled")
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-heading text-base font-medium">Actions</h2>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Actions enabled"
          checked={alarm.actionsEnabled}
          disabled={setEnabled.isPending}
          onCheckedChange={(enabled) => void toggle(enabled)}
        />
        <span>Actions enabled: while off, the alarm still changes state but notifies no one.</span>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        {groups.map((group) => (
          <div key={group.label} className="contents">
            <dt className="text-muted-foreground">{group.label}</dt>
            <dd className="break-all">
              {group.arns.length === 0 ? "None" : group.arns.map(actionLabel).join(", ")}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** The alarm's metric over the last hour, with its threshold. */
function AlarmChart({ instance, alarm }: { instance: string; alarm: Alarm }) {
  const metric = alarm.metric
  const statistic = alarm.statistic
  const period = alarm.period
  const query = metric && statistic && period ? { metric, statistic, period } : undefined
  const data = useMetricData(instance, query, hour)

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-heading text-base font-medium">Metric, last hour</h2>
      {data.isPending && <Skeleton className="h-52" />}
      {data.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read the metric</AlertTitle>
          <AlertDescription>{errorMessage(data.error)}</AlertDescription>
        </Alert>
      )}
      {data.data && (
        <MetricChart
          label={`${alarmMetricText(alarm)}, per ${period} s`}
          points={data.data.points}
          start={data.data.start}
          end={data.data.end}
          threshold={alarm.threshold}
        />
      )}
    </div>
  )
}

function History({ instance, name }: { instance: string; name: string }) {
  const history = useAlarmHistory(instance, name)

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-heading text-base font-medium">History</h2>
      {history.isPending && <Skeleton className="h-16" />}
      {history.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read the history</AlertTitle>
          <AlertDescription>{errorMessage(history.error)}</AlertDescription>
        </Alert>
      )}
      {history.data?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HistoryIcon />
            </EmptyMedia>
            <EmptyTitle>No history yet</EmptyTitle>
            <EmptyDescription>Changes of state and actions taken show up here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {history.data && history.data.length > 0 && (
        <Table aria-label="History">
          <TableHeader>
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Summary</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.data.map((item, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: entries can share a time and type; the list is replaced whole
              <TableRow key={i}>
                <TableCell className="text-xs whitespace-nowrap">
                  {formatTime(item.timestamp)}
                </TableCell>
                <TableCell className="text-xs">{item.type}</TableCell>
                <TableCell className="text-xs whitespace-normal">{item.summary}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

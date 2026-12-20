import { useNavigate, useParams } from "@tanstack/react-router"
import { PlayIcon, Trash2Icon } from "lucide-react"

import { describe, parseExpression } from "@/api/scheduler/expressions"
import { type Schedule, wallLabel } from "@/api/scheduler/map"
import { useDeleteSchedule, useRunNow, useSchedule, useSetState } from "@/api/scheduler/queries"
import { runnable, targetKind, targetLabel } from "@/api/scheduler/targets"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { scheduleRuns } from "./next-run"
import { ScheduleFormDialog } from "./schedule-form-dialog"

const route = "/scheduler/schedules/$group/$schedule"

/** One schedule: when it runs (in its zone and here), what it calls with what, Run now. */
export function SchedulePage() {
  const instance = useHealthyInstance()
  const { group, schedule } = useParams({ from: route })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/scheduler/schedules" })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="schedule-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Scheduler" },
          { label: "Schedules", onOpen: openList },
          { label: `${group} / ${schedule}` },
        ]}
      />
      {instance ? (
        <ScheduleView instance={instance} group={group} name={schedule} onDeleted={openList} />
      ) : (
        <h1 id="schedule-title" className="font-heading text-lg font-medium">
          {schedule}
        </h1>
      )}
    </section>
  )
}

function ScheduleView({
  instance,
  group,
  name,
  onDeleted,
}: {
  instance: string
  group: string
  name: string
  onDeleted: () => void
}) {
  const read = useSchedule(instance, group, name)
  const setState = useSetState(instance)
  const remove = useDeleteSchedule(instance)
  if (read.isPending) return <Skeleton className="h-32" />
  if (read.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open schedule {name}</AlertTitle>
        <AlertDescription>
          {errorMessage(read.error)} A one-time schedule set to delete itself is gone once it has
          run.
        </AlertDescription>
      </Alert>
    )
  }
  const s = read.data
  const expression = parseExpression(s.expression)
  const enabled = s.state === "ENABLED"
  const runs = enabled ? scheduleRuns(s, Date.now(), 10) : []
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 id="schedule-title" className="font-heading text-lg font-medium">
              {s.name}
            </h1>
            <Badge variant={enabled ? "secondary" : "outline"}>{s.state}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono text-xs">{s.expression}</span>
            {typeof expression !== "string" && ` · ${describe(expression)}`} · {s.timeZone}
            {s.windowMinutes !== undefined && ` · up to ${s.windowMinutes} min late`}
            {s.afterCompletion === "DELETE" && " · deletes itself after its last run"}
          </p>
          {s.description && <p className="text-sm">{s.description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-2 text-sm">
            <Switch
              aria-label="Enabled"
              checked={enabled}
              disabled={setState.isPending}
              onCheckedChange={(on) =>
                setState.mutate({ group: s.group, name: s.name, enabled: on })
              }
            />
            Enabled
          </span>
          <RunNowButton instance={instance} schedule={s} />
          <ScheduleFormDialog instance={instance} editing={s} />
          <ConfirmButton
            trigger={<Button variant="destructive" />}
            title={`Delete schedule ${s.name}?`}
            description="It stops firing; its target stays."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes schedule ${s.name}`}
            done={`Deleted ${s.name}`}
            failed={`Couldn't delete ${s.name}`}
            onConfirm={async () => {
              await remove.mutateAsync({ group: s.group, name: s.name })
              onDeleted()
            }}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete
          </ConfirmButton>
        </div>
      </div>
      {setState.isError && (
        <p className="text-sm text-destructive">{errorMessage(setState.error)}</p>
      )}
      <section aria-labelledby="runs-title" className="flex flex-col gap-2">
        <h2 id="runs-title" className="font-medium">
          Next runs
        </h2>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {enabled ? "None ahead." : "None: it's disabled."}
          </p>
        ) : (
          <ol aria-label="Next runs" className="flex flex-col gap-0.5 font-mono text-xs">
            {runs.map((t) => (
              <li key={t}>
                {wallLabel(t, s.timeZone)} {s.timeZone}
                {here !== s.timeZone && (
                  <span className="text-muted-foreground"> · {wallLabel(t, here)} here</span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
      <Target schedule={s} />
    </div>
  )
}

/** Calls the target now with the schedule's input: not a Scheduler invocation, the API has none. */
function RunNowButton({ instance, schedule }: { instance: string; schedule: Schedule }) {
  const run = useRunNow(instance)
  const target = targetKind(schedule.target.arn)
  if (!runnable(target)) return null
  return (
    <Button
      variant="outline"
      disabled={run.isPending}
      title="Calls the target itself with this schedule's input; Scheduler has no call to fire a schedule"
      onClick={async () => {
        try {
          toast.success(await run.mutateAsync({ schedule, target }))
        } catch (err) {
          toast.error(`Couldn't run it: ${errorMessage(err)}`)
        }
      }}
    >
      <PlayIcon data-icon="inline-start" />
      Run now
    </Button>
  )
}

function Target({ schedule }: { schedule: Schedule }) {
  const navigate = useNavigate()
  const target = targetKind(schedule.target.arn)
  const open = (() => {
    switch (target.kind) {
      case "sqs":
        return () => navigate({ to: "/sqs/$queue", params: { queue: target.name } })
      case "lambda":
        return () => navigate({ to: "/lambda/$fn", params: { fn: target.name } })
      case "sns":
        return () => navigate({ to: "/sns/topics/$topic", params: { topic: target.name } })
      case "stepfunctions":
        return () =>
          navigate({
            to: "/stepfunctions/state-machines/$machine",
            params: { machine: target.name },
          })
      case "eventbridge":
        return () => navigate({ to: "/eventbridge/$bus", params: { bus: target.name } })
      default:
        return undefined
    }
  })()
  const t = schedule.target
  return (
    <section aria-labelledby="target-title" className="flex flex-col gap-2">
      <h2 id="target-title" className="font-medium">
        Target
      </h2>
      <p className="text-sm">
        {open ? (
          <Button variant="link" className="h-auto px-0" onClick={open}>
            {targetLabel(target)}
          </Button>
        ) : (
          targetLabel(target)
        )}
      </p>
      <p className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
        {t.arn}
        <CopyButton text={t.arn} what="target ARN" />
      </p>
      <p className="text-sm text-muted-foreground">
        As role <span className="font-mono text-xs">{t.roleArn.split("/").at(-1)}</span>
        {t.retries !== undefined && ` · ${t.retries} retries`}
        {t.maxAgeSeconds !== undefined && ` within ${Math.round(t.maxAgeSeconds / 60)} min`}
        {t.deadLetterArn && ` · dead-letter queue ${t.deadLetterArn.split(":").at(-1)}`}
      </p>
      <div className="flex items-center gap-1">
        <h3 className="text-sm text-muted-foreground">Input</h3>
        {t.input !== undefined && <CopyButton text={t.input} what="the input" />}
      </div>
      <pre className="max-h-60 overflow-auto rounded-lg border bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
        {t.input ?? "(none)"}
      </pre>
    </section>
  )
}

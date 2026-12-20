import { useNavigate } from "@tanstack/react-router"
import { AlarmClockIcon } from "lucide-react"
import { useState } from "react"

import { type Schedule, untilLabel } from "@/api/scheduler/map"
import { useSchedules, useSetState } from "@/api/scheduler/queries"
import { targetKind, targetLabel } from "@/api/scheduler/targets"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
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
import { errorMessage } from "@/lib/format"
import { scheduleRuns } from "./next-run"
import { ScheduleFormDialog } from "./schedule-form-dialog"

export function SchedulesPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="schedules-title">
      <PageBreadcrumb crumbs={[{ label: "Scheduler" }, { label: "Schedules" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="schedules-title" className="font-heading text-lg font-medium">
          Schedules
        </h1>
        {instance && <ScheduleFormDialog instance={instance} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ScheduleList instance={instance} />}
    </section>
  )
}

function ScheduleList({ instance }: { instance: string }) {
  const schedules = useSchedules(instance)
  const setState = useSetState(instance)
  const navigate = useNavigate()
  const [filter, setFilter] = useState("")
  if (schedules.isPending) return <Skeleton className="h-16" />
  if (schedules.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list schedules</AlertTitle>
        <AlertDescription>{errorMessage(schedules.error)}</AlertDescription>
      </Alert>
    )
  }
  if (schedules.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <AlarmClockIcon />
          </EmptyMedia>
          <EmptyTitle>No schedules yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const needle = filter.trim().toLowerCase()
  const shown = schedules.data.filter(
    (s) => s.name.toLowerCase().includes(needle) || s.group.toLowerCase().includes(needle),
  )
  const now = Date.now()
  const next = (s: Schedule) => (s.state === "ENABLED" ? scheduleRuns(s, now, 1)[0] : undefined)
  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Filter schedules"
        placeholder="Filter by name or group"
        className="sm:max-w-xs"
        value={filter}
        onValueChange={(v) => setFilter(v)}
      />
      <Table aria-label="Schedules">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Group</TableHead>
            <TableHead>Expression</TableHead>
            <TableHead>Next run</TableHead>
            <TableHead>Target</TableHead>
            <TableHead>Enabled</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((s) => {
            const at = next(s)
            return (
              <TableRow key={s.arn}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() =>
                      navigate({
                        to: "/scheduler/schedules/$group/$schedule",
                        params: { group: s.group, schedule: s.name },
                      })
                    }
                  >
                    {s.name}
                  </Button>
                </TableCell>
                <TableCell className="text-sm">{s.group}</TableCell>
                <TableCell className="font-mono text-xs">{s.expression}</TableCell>
                <TableCell className="text-sm" title={at ? new Date(at).toString() : undefined}>
                  {s.state !== "ENABLED" ? "paused" : at ? untilLabel(at, now) : "none ahead"}
                </TableCell>
                <TableCell className="text-sm">{targetLabel(targetKind(s.target.arn))}</TableCell>
                <TableCell>
                  <Switch
                    aria-label={`${s.name} enabled`}
                    checked={s.state === "ENABLED"}
                    disabled={setState.isPending}
                    onCheckedChange={(enabled) =>
                      setState.mutate({ group: s.group, name: s.name, enabled })
                    }
                  />
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {setState.isError && (
        <p className="text-sm text-destructive">{errorMessage(setState.error)}</p>
      )}
    </div>
  )
}

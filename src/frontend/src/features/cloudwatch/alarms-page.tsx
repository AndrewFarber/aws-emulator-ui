import { useNavigate } from "@tanstack/react-router"
import { BellIcon } from "lucide-react"

import { useAlarms, useDeleteAlarm } from "@/api/cloudwatch/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { CreateAlarmDialog } from "./create-alarm-dialog"
import { alarmMetricText, conditionText } from "./format"

/** Every alarm of the instance, with its state: open one, create one, delete one. */
export function AlarmsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openAlarm = (alarm: string) =>
    navigate({ to: "/cloudwatch/alarms/$alarm", params: { alarm } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="alarms-title">
      <PageBreadcrumb crumbs={[{ label: "CloudWatch" }, { label: "Alarms" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="alarms-title" className="font-heading text-lg font-medium">
          CloudWatch alarms
        </h1>
        {instance && <CreateAlarmDialog instance={instance} onCreated={openAlarm} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <AlarmTable instance={instance} onOpen={openAlarm} />}
    </section>
  )
}

function AlarmTable({ instance, onOpen }: { instance: string; onOpen: (alarm: string) => void }) {
  const alarms = useAlarms(instance)
  const deleteAlarm = useDeleteAlarm(instance)

  if (alarms.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (alarms.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list alarms</AlertTitle>
        <AlertDescription>{errorMessage(alarms.error)}</AlertDescription>
      </Alert>
    )
  }
  if (alarms.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BellIcon />
          </EmptyMedia>
          <EmptyTitle>No alarms yet</EmptyTitle>
          <EmptyDescription>
            Create one here, or deploy a stack that has one. Give it an SNS topic as its action to
            see notifications arrive.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Alarms">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>State</TableHead>
          <TableHead>Metric</TableHead>
          <TableHead>Condition</TableHead>
          <TableHead>Actions</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Delete</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {alarms.data.map((a) => (
          <TableRow key={a.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(a.name)}>
                {a.name}
              </Button>
            </TableCell>
            <TableCell>
              <AlarmStateBadge state={a.state} />
            </TableCell>
            <TableCell className="text-xs">{alarmMetricText(a)}</TableCell>
            <TableCell className="font-mono text-xs">{conditionText(a)}</TableCell>
            <TableCell className="text-xs text-muted-foreground">
              {a.actionsEnabled ? "Enabled" : "Disabled"}
            </TableCell>
            <TableCell>
              <ConfirmDelete
                what={`alarm "${a.name}"`}
                description="Its history is deleted with it; the metric it watches stays."
                onConfirm={() => deleteAlarm.mutateAsync(a.name)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

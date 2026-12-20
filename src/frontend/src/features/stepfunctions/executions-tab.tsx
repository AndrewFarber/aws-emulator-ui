import { useState } from "react"

import { durationLabel, millisBetween } from "@/api/stepfunctions/history"
import { type StateMachine, statusCounts } from "@/api/stepfunctions/map"
import { useExecutions } from "@/api/stepfunctions/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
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
import { errorMessage, formatDate } from "@/lib/format"
import { ExecutionStatusBadge } from "./status"

/** The Select's value for every status. */
const anyStatus = "ANY"

const statuses = ["RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED", "PENDING_REDRIVE"]

/** A Standard state machine's executions, newest first, with counts by status and a filter. */
export function ExecutionsTab({
  instance,
  machine,
  onOpen,
}: {
  instance: string
  machine: StateMachine
  onOpen: (name: string) => void
}) {
  const express = machine.type === "EXPRESS"
  const executions = useExecutions(instance, machine.arn, express)
  const [status, setStatus] = useState(anyStatus)

  if (express) {
    return (
      <p className="text-sm text-muted-foreground">
        An Express state machine&apos;s executions aren&apos;t kept: AWS writes them to CloudWatch
        Logs, when its logging is on. Run one with Start execution to see its result.
      </p>
    )
  }
  if (executions.isPending) return <Skeleton className="h-32" />
  if (executions.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list executions</AlertTitle>
        <AlertDescription>{errorMessage(executions.error)}</AlertDescription>
      </Alert>
    )
  }
  if (executions.data.length === 0) {
    return <p className="text-sm text-muted-foreground">No executions yet.</p>
  }
  const counts = statusCounts(executions.data)
  const shown =
    status === anyStatus ? executions.data : executions.data.filter((e) => e.status === status)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={status} onValueChange={(next) => setStatus((next as string) ?? anyStatus)}>
          <SelectTrigger aria-label="Status" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={anyStatus} label={`Any status (${executions.data.length})`}>
              Any status ({executions.data.length})
            </SelectItem>
            {statuses.map((s) => (
              <SelectItem key={s} value={s} label={`${s} (${counts[s] ?? 0})`}>
                {s} ({counts[s] ?? 0})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Table aria-label="Executions">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Started</TableHead>
            <TableHead className="text-right">Duration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((e) => {
            const ms = millisBetween(e.started, e.stopped)
            return (
              <TableRow key={e.arn}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0 font-mono text-xs"
                    onClick={() => onOpen(e.name)}
                  >
                    {e.name}
                  </Button>
                </TableCell>
                <TableCell>
                  <ExecutionStatusBadge status={e.status} />
                  {e.redriveCount > 0 && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      redriven {e.redriveCount}×
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-sm">{e.started ? formatDate(e.started) : "—"}</TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {ms === undefined ? "—" : durationLabel(ms)}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

import { useState } from "react"

import { useStackEvents } from "@/api/cloudformation/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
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
import { StackStatusBadge } from "./labels"
import { firstFailure, isFailure } from "./stack-data"

const eventTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "short",
  timeStyle: "medium",
})

/** An event's time, to the second: a stack on an instance settles within seconds. */
function formatEventTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "—" : eventTime.format(d)
}

/** A stack's events, newest first; polled while the stack is changing. */
export function StackEvents({
  instance,
  stack,
  status,
}: {
  instance: string
  stack: string
  status: string
}) {
  const events = useStackEvents(instance, stack, status)
  const [failuresOnly, setFailuresOnly] = useState(false)

  if (events.isPending) {
    return <Skeleton className="h-24" />
  }
  if (events.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list events</AlertTitle>
        <AlertDescription>{errorMessage(events.error)}</AlertDescription>
      </Alert>
    )
  }
  const cause = firstFailure(events.data)
  const shown = failuresOnly ? events.data.filter((e) => isFailure(e.status)) : events.data
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Label>
          <Switch
            aria-label="Failures only"
            checked={failuresOnly}
            onCheckedChange={setFailuresOnly}
          />
          Failures only
        </Label>
        {cause && (
          <span className="text-muted-foreground">
            The latest operation first failed at{" "}
            <span className="font-medium">{cause.logicalId}</span>: that&apos;s the likely cause.
          </span>
        )}
      </div>
      <Table aria-label="Stack events">
        <TableHeader>
          <TableRow>
            <TableHead>Time</TableHead>
            <TableHead>Logical ID</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Reason</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((e) => (
            <TableRow key={e.id} className={e.id === cause?.id ? "bg-destructive/10" : undefined}>
              <TableCell className="text-muted-foreground">{formatEventTime(e.time)}</TableCell>
              <TableCell>
                {e.logicalId}
                {e.id === cause?.id && (
                  <Badge variant="destructive" className="ml-2">
                    Likely cause
                  </Badge>
                )}
              </TableCell>
              <TableCell className="font-mono text-xs">{e.type}</TableCell>
              <TableCell>
                <StackStatusBadge status={e.status} />
              </TableCell>
              <TableCell className="max-w-md text-xs whitespace-normal break-words text-muted-foreground">
                {e.reason ?? "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

import { useStackEvents } from "@/api/cloudformation/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { StackStatusBadge } from "./labels"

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
  return (
    <Table>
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
        {events.data.map((e) => (
          <TableRow key={e.id}>
            <TableCell className="text-muted-foreground">{formatEventTime(e.time)}</TableCell>
            <TableCell>{e.logicalId}</TableCell>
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
  )
}

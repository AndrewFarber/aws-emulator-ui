import { useDbEvents } from "@/api/rds/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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

/** What RDS recorded for a DB instance over the last day, newest first. */
export function Events({ instance, identifier }: { instance: string; identifier: string }) {
  const events = useDbEvents(instance, identifier)

  let body: React.ReactNode
  if (events.isPending) {
    body = <Skeleton className="h-16" />
  } else if (events.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list events</AlertTitle>
        <AlertDescription>{errorMessage(events.error)}</AlertDescription>
      </Alert>
    )
  } else if (events.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No events in the last day.</p>
  } else {
    body = (
      <Table aria-label="Events">
        <TableHeader>
          <TableRow>
            <TableHead>Time</TableHead>
            <TableHead>Message</TableHead>
            <TableHead>Categories</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.data.map((event) => (
            <TableRow key={`${event.date} ${event.message}`}>
              <TableCell className="text-muted-foreground tabular-nums">
                {formatDate(event.date)}
              </TableCell>
              <TableCell className="whitespace-normal">{event.message}</TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-1">
                  {event.categories.map((category) => (
                    <Badge key={category} variant="secondary">
                      {category}
                    </Badge>
                  ))}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="events-title" className="flex flex-col gap-3">
      <h2 id="events-title" className="font-heading font-medium">
        Events
      </h2>
      <p className="text-xs text-muted-foreground">
        From DescribeEvents, over the last 24 hours; refreshed every few seconds.
      </p>
      {body}
    </section>
  )
}

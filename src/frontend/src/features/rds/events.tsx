import { useDbEvents } from "@/api/rds/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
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
import { formatDate } from "@/lib/format"

/** What RDS recorded for a DB instance over the last day, newest first. */
export function Events({ where, identifier }: { where: RegionParams; identifier: string }) {
  const events = useDbEvents(where, identifier)

  let body: React.ReactNode
  if (events.isPending) {
    body = <Skeleton className="h-16" />
  } else if (events.isError) {
    body = <CallFailed error={events.error}>Couldn't list events</CallFailed>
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

import type { HistoryEvent } from "@/api/stepfunctions/history"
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

/** An execution's history events as they came, each with its details. */
export function EventsTab({ events }: { events: HistoryEvent[] | undefined }) {
  if (!events) return <Skeleton className="h-32" />
  return (
    <Table aria-label="Events">
      <TableHeader>
        <TableRow>
          <TableHead className="w-12 text-right">ID</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Time</TableHead>
          <TableHead>Details</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((event) => {
          const { id, type, timestamp, previousEventId: _p, ...details } = event
          const text = JSON.stringify(Object.values(details)[0] ?? {})
          return (
            <TableRow key={id}>
              <TableCell className="text-right tabular-nums">{id}</TableCell>
              <TableCell
                className={`text-sm ${/Failed|TimedOut|Aborted/.test(type ?? "") ? "text-destructive" : ""}`}
              >
                {type}
              </TableCell>
              <TableCell className="text-sm whitespace-nowrap">
                {timestamp ? formatDate(timestamp) : ""}
              </TableCell>
              <TableCell className="max-w-xl">
                {text !== "{}" && (
                  <details>
                    <summary className="cursor-pointer truncate font-mono text-xs">{text}</summary>
                    <pre className="mt-1 max-h-72 overflow-auto font-mono text-xs whitespace-pre-wrap break-all">
                      {JSON.stringify(Object.values(details)[0], null, 2)}
                    </pre>
                  </details>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

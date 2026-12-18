import { ScrollTextIcon } from "lucide-react"

import { useDeleteLogStream, useLogStreams } from "@/api/cloudwatchlogs/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { formatMillis } from "./format"
import { StreamEvents } from "./stream-events"

/** A group's streams, newest event first, and the chosen stream's events beside them. */
export function LogStreams({
  instance,
  group,
  selected,
  onSelect,
}: {
  instance: string
  group: string
  selected: string | undefined
  onSelect: (stream: string | undefined) => void
}) {
  const streams = useLogStreams(instance, group)
  const deleteStream = useDeleteLogStream(instance, group)

  if (streams.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (streams.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list log streams</AlertTitle>
        <AlertDescription>{errorMessage(streams.error)}</AlertDescription>
      </Alert>
    )
  }
  if (streams.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ScrollTextIcon />
          </EmptyMedia>
          <EmptyTitle>No log streams yet</EmptyTitle>
          <EmptyDescription>Write a log event to start one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Stream</TableHead>
            <TableHead>Last event</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {streams.data.map((s) => (
            <TableRow key={s.name} data-state={s.name === selected ? "selected" : undefined}>
              <TableCell className="max-w-48">
                <Button
                  variant="link"
                  className="h-auto max-w-full px-0"
                  title={s.name}
                  aria-current={s.name === selected || undefined}
                  onClick={() => onSelect(s.name)}
                >
                  <span className="truncate">{s.name}</span>
                </Button>
              </TableCell>
              <TableCell className="text-muted-foreground">{formatMillis(s.lastEvent)}</TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`log stream "${s.name}"`}
                  description="Its events are deleted with it."
                  onConfirm={async () => {
                    await deleteStream.mutateAsync(s.name)
                    if (s.name === selected) onSelect(undefined)
                  }}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {selected ? (
        // A new key per stream, so one stream's events never carry over to the next.
        <StreamEvents key={selected} instance={instance} group={group} stream={selected} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Pick a stream</EmptyTitle>
            <EmptyDescription>Its events show here, newest at the bottom.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  )
}

import { ChevronUpIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { LogEventLines } from "./log-event-lines"
import { tailPollMs, useLogTail } from "./use-log-tail"

/** One stream's events, newest at the bottom, read again every few seconds. */
export function StreamEvents({
  instance,
  group,
  stream,
}: {
  instance: string
  group: string
  stream: string
}) {
  const tail = useLogTail(instance, group, stream)
  const lines = tail.events.map((e) => ({
    key: String(e.seq),
    timestamp: e.timestamp,
    message: e.message,
  }))

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-sm font-medium break-all">{stream}</h2>
        <span className="text-xs text-muted-foreground">
          {tail.events.length} events · read every {tailPollMs / 1000} s
        </span>
      </div>
      {tail.hasOlder && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={tail.loadingOlder}
          onClick={() => void tail.loadOlder()}
        >
          <ChevronUpIcon data-icon="inline-start" />
          {tail.loadingOlder ? "Loading…" : "Load older"}
        </Button>
      )}
      {tail.error !== undefined && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read events</AlertTitle>
          <AlertDescription>{errorMessage(tail.error)}</AlertDescription>
        </Alert>
      )}
      {tail.loading ? (
        <Skeleton className="h-96" />
      ) : (
        <LogEventLines label={`Events of ${stream}`} lines={lines} follow empty="No events yet." />
      )}
    </div>
  )
}

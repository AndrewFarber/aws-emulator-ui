import { useEffect, useId, useState } from "react"

import { type FoundLogEvent, logs } from "@/api/cloudwatchlogs/client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { errorMessage } from "@/lib/format"
import { isPlatformLine, mergeEvents, streamLabel } from "./group-events"
import { LogEventLines } from "./log-event-lines"

/** How often a followed group is read for new events. */
const livePollMs = 3_000

/** How far back following starts: the last five minutes. */
const liveStartMs = 5 * 60 * 1000

/** The most events kept on screen; older ones drop off the top. */
const liveLimit = 500

/**
 * A whole group's events, every stream merged in time order, followed: from
 * five minutes back, then every few seconds the events after the newest one
 * (FilterLogEvents with a start time), while the window is visible. A pattern
 * filters them; a new pattern starts over.
 */
function useGroupTail(instance: string, group: string, pattern: string) {
  const [events, setEvents] = useState<FoundLogEvent[]>([])
  const [error, setError] = useState<unknown>()

  useEffect(() => {
    let active = true
    let since = Date.now() - liveStartMs
    let reading = false
    setEvents([])

    const read = async () => {
      if (reading || document.hidden) return
      reading = true
      try {
        let token: string | undefined
        let found: FoundLogEvent[] = []
        do {
          const page = await logs.filterLogEvents(
            instance,
            group,
            { pattern, startTime: since },
            token,
          )
          found = [...found, ...page.events]
          token = page.nextToken
        } while (token && active)
        if (!active) return
        if (found.length > 0) {
          // The next read starts at the newest event; its ID keeps it from showing twice.
          since = Math.max(...found.map((e) => e.timestamp))
          setEvents((shown) => mergeEvents(shown, found, liveLimit))
        }
        setError(undefined)
      } catch (err) {
        if (active) setError(err)
      } finally {
        reading = false
      }
    }

    void read()
    const timer = setInterval(() => void read(), livePollMs)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [instance, group, pattern])

  return { events, error }
}

/** Follows every stream of a group at once, like a terminal, with an optional filter pattern. */
export function LiveTail({ instance, group }: { instance: string; group: string }) {
  const [typed, setTyped] = useState("")
  const [pattern, setPattern] = useState("")
  const patternId = useId()
  const { events, error } = useGroupTail(instance, group, pattern)

  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setPattern(typed.trim())
        }}
      >
        <Field className="max-w-md">
          <FieldLabel htmlFor={patternId}>Filter pattern</FieldLabel>
          <Input
            id={patternId}
            spellCheck={false}
            placeholder='ERROR, "not found", { $.level = "ERROR" }'
            value={typed}
            onValueChange={(next) => setTyped(next)}
          />
          <FieldDescription>
            Press Enter to apply; empty follows every event. Scroll up to pause.
          </FieldDescription>
        </Field>
      </form>
      {error !== undefined && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t read the group</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      )}
      <LogEventLines
        label={`Following ${group}`}
        follow
        empty={
          pattern
            ? `No events matching ${pattern} in the last five minutes yet.`
            : "No events in the last five minutes yet; new ones show up here."
        }
        lines={events.map((e) => ({
          key: e.id,
          timestamp: e.timestamp,
          stream: streamLabel(e.stream),
          message: e.message,
          dim: isPlatformLine(e.message),
        }))}
      />
    </div>
  )
}

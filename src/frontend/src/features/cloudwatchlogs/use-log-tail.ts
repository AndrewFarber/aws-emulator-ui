import { useEffect, useRef, useState } from "react"
import { type LogEvent, logs } from "@/api/cloudwatchlogs/client"
import type { RegionParams } from "@/api/types"

/** How often a shown stream is read for new events. */
export const tailPollMs = 3_000

/** An event with a number that keeps its place, for React's keys, as pages are added. */
export type TailEvent = LogEvent & { seq: number }

export type LogTail = {
  /** Oldest first, so the newest is at the bottom, as in a terminal. */
  events: TailEvent[]
  loading: boolean
  /** The last read's error; cleared by the next read that works. */
  error: unknown
  /** Whether older events may come before the first one shown. */
  hasOlder: boolean
  loadingOlder: boolean
  loadOlder: () => Promise<void>
}

/**
 * A log stream's events, followed like `tail -f`: the newest page first, then
 * every few seconds the events after it (while the window is visible), and
 * older pages on request. It isn't a TanStack query because a tail grows as
 * it goes, and a query's refetch would read every page again. Key the
 * component that uses it by stream, so a new stream starts afresh.
 */
export function useLogTail(where: RegionParams, group: string, stream: string): LogTail {
  const [events, setEvents] = useState<TailEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(undefined)
  const [olderToken, setOlderToken] = useState<string | undefined>(undefined)
  const [loadingOlder, setLoadingOlder] = useState(false)
  // Newer events count up from 0, older ones down from -1.
  const nextSeq = useRef(0)
  const previousSeq = useRef(-1)

  useEffect(() => {
    let active = true
    // The token for the events after the newest one read; undefined before the first read.
    let forwardToken: string | undefined
    let reading = false

    const readNewer = async () => {
      const first = forwardToken === undefined
      if (reading || (!first && document.hidden)) return
      reading = true
      try {
        const page = await logs.getLogEvents(where, group, stream, forwardToken)
        if (!active) return
        if (first) {
          // An empty stream has nothing older either.
          setOlderToken(page.events.length > 0 ? page.backwardToken : undefined)
        }
        forwardToken = page.forwardToken
        const numbered = page.events.map((e) => ({ ...e, seq: nextSeq.current++ }))
        if (numbered.length > 0) {
          setEvents((shown) => [...shown, ...numbered])
        }
        setError(undefined)
      } catch (err) {
        if (active) setError(err)
      } finally {
        reading = false
        if (active) setLoading(false)
      }
    }

    void readNewer()
    const timer = setInterval(() => void readNewer(), tailPollMs)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [where, group, stream])

  const loadOlder = async () => {
    if (!olderToken || loadingOlder) return
    setLoadingOlder(true)
    try {
      const page = await logs.getLogEvents(where, group, stream, olderToken)
      // At the start of the stream, CloudWatch Logs returns no events and the same token.
      const more = page.events.length > 0 && page.backwardToken !== olderToken
      // Number the page so its last event sits just before the first one shown.
      const start = previousSeq.current - page.events.length + 1
      const numbered = page.events.map((e, i) => ({ ...e, seq: start + i }))
      previousSeq.current = start - 1
      setEvents((shown) => [...numbered, ...shown])
      setOlderToken(more ? page.backwardToken : undefined)
    } catch (err) {
      setError(err)
    } finally {
      setLoadingOlder(false)
    }
  }

  return { events, loading, error, hasOlder: olderToken !== undefined, loadingOlder, loadOlder }
}

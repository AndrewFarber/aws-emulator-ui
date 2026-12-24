// Reading a whole stream: every shard from one starting position, merged in
// arrival order, then followed while asked. A shard closed by a reshard is
// read to its end, then its children from their start, as the KCL does.

import { useCallback, useEffect, useRef, useState } from "react"
import type { RegionParams } from "@/api/types"

import { kinesis } from "./client"
import { mergeRecords, type StartingPosition, type StreamRecord } from "./records"

/** The most records the viewer keeps; past it, the oldest go. */
export const viewerLimit = 500

/** How often a followed stream is read again. */
const followMs = 2_000

/** Where a read starts, and whether it keeps reading. */
export type ReadRequest = {
  position: StartingPosition
  /** For AT_TIMESTAMP, as ISO 8601. */
  timestamp?: string
  follow: boolean
  /** Bumped to read again from the start. */
  run: number
}

export type StreamReading = {
  records: StreamRecord[]
  /** Set once the first read of every shard is back. */
  ready: boolean
  error?: unknown
  /** How many shards are being read now. */
  shards: number
}

/** Reads a stream as asked, again every 2 s while following; stops when unmounted. */
export function useStreamReader(where: RegionParams, stream: string, request: ReadRequest) {
  const [reading, setReading] = useState<StreamReading>({ records: [], ready: false, shards: 0 })
  // Each shard's next iterator; a closed shard read to its end leaves.
  const cursors = useRef(new Map<string, string>())
  const busy = useRef(false)

  const readOnce = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const incoming: StreamRecord[] = []
      for (const [shardId, iterator] of [...cursors.current]) {
        const read = await kinesis.getRecords(where, shardId, iterator)
        incoming.push(...read.records)
        if (read.next) {
          cursors.current.set(shardId, read.next)
          continue
        }
        cursors.current.delete(shardId)
        for (const child of read.children) {
          if (cursors.current.has(child)) continue
          const start = await kinesis.shardIterator(where, stream, child, "TRIM_HORIZON")
          cursors.current.set(child, start)
        }
      }
      setReading((r) => ({
        records: mergeRecords(r.records, incoming, viewerLimit),
        ready: true,
        shards: cursors.current.size,
      }))
    } catch (error) {
      setReading((r) => ({ ...r, ready: true, error }))
    } finally {
      busy.current = false
    }
  }, [where, stream])

  // A new request starts over: fresh iterators for every shard that can still hold records.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run is a request to read again
  useEffect(() => {
    let cancelled = false
    cursors.current = new Map()
    setReading({ records: [], ready: false, shards: 0 })
    ;(async () => {
      try {
        const shards = await kinesis.listShards(where, stream)
        for (const shard of shards) {
          const iterator = await kinesis.shardIterator(
            where,
            stream,
            shard.id,
            request.position,
            request.timestamp,
          )
          if (cancelled) return
          cursors.current.set(shard.id, iterator)
        }
        if (!cancelled) await readOnce()
      } catch (error) {
        if (!cancelled) setReading({ records: [], ready: true, error, shards: 0 })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [where, stream, request.position, request.timestamp, request.run, readOnce])

  useEffect(() => {
    if (!request.follow) return
    const timer = setInterval(readOnce, followMs)
    return () => clearInterval(timer)
  }, [request.follow, readOnce])

  return reading
}

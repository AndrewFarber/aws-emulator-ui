import { useEffect, useRef, useState } from "react"

import { engine } from "@/api/client"
import type { LogLine } from "@/api/types"

const maxLines = 2000

type Entry = { seq: number; time?: string; level?: string; text: string }

/**
 * The emulator logs JSON lines like
 * {"timestamp":"…","level":"INFO","fields":{"message":"…",…},"target":"…"};
 * show those as "time LEVEL message key=value". Anything else passes through.
 */
function parse(line: LogLine): Entry {
  try {
    const j = JSON.parse(line.text) as {
      timestamp?: string
      level?: string
      fields?: Record<string, unknown>
    }
    if (j && typeof j === "object" && j.fields) {
      const { message, ...rest } = j.fields
      const extra = Object.entries(rest)
        .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
        .join(" ")
      return {
        seq: line.seq,
        time: j.timestamp ? new Date(j.timestamp).toLocaleTimeString() : undefined,
        level: j.level,
        text: [String(message ?? ""), extra].filter(Boolean).join("  "),
      }
    }
  } catch {
    // not JSON
  }
  return { seq: line.seq, text: line.text }
}

const levelColor: Record<string, string> = {
  ERROR: "text-destructive",
  WARN: "text-amber-600 dark:text-amber-400",
  DEBUG: "text-muted-foreground",
  TRACE: "text-muted-foreground",
}

/** Live output of a managed instance: its kept lines, then new ones as they arrive. */
export function LogView({ instance }: { instance: string }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [connected, setConnected] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true) // follow new lines unless the reader scrolled up

  useEffect(() => {
    // The log buffer's epoch, and the last line shown. A notification from
    // another epoch means the instance restarted: show its lines afresh.
    let epoch = ""
    let lastSeq = -1
    let active = true

    const show = (lines: LogLine[], replace: boolean) => {
      const fresh = lines.filter((l) => replace || l.seq > lastSeq)
      if (fresh.length > 0) {
        lastSeq = fresh[fresh.length - 1].seq
      }
      setEntries((prev) => {
        const next = [...(replace ? [] : prev), ...fresh.map(parse)]
        return next.length > maxLines ? next.slice(next.length - maxLines) : next
      })
    }

    // Subscribe first, then read the kept lines, so no line falls between.
    const load = async () => {
      setConnected(false)
      try {
        await engine.subscribeToLogs(instance)
        const kept = await engine.logs(instance, -1)
        if (!active) return
        epoch = kept.epoch
        show(kept.lines ?? [], true)
        setConnected(true)
      } catch {
        if (active) setConnected(false)
      }
    }

    const stopNotifications = window.slipwork.onNotification((notification) => {
      if (notification.method !== "instance.log" || notification.params.instance !== instance) {
        return
      }
      const lines = notification.params.lines ?? []
      if (notification.params.epoch !== epoch) {
        epoch = notification.params.epoch
        show(lines, true)
        return
      }
      show(lines, false)
    })
    // A restarted engine has lost the subscription; make it again.
    const stopEngineEvents = window.slipwork.onEngineEvent((event) => {
      if (event === "restarted") void load()
    })

    void load()
    return () => {
      active = false
      stopNotifications()
      stopEngineEvents()
      void engine.unsubscribeFromLogs(instance).catch(() => {})
    }
  }, [instance])

  useEffect(() => {
    const el = box.current
    if (el && stick.current && entries.length > 0) {
      el.scrollTop = el.scrollHeight
    }
  }, [entries])

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-muted-foreground text-xs">
        <span>{entries.length} lines</span>
        <span>{connected ? "live" : "connecting…"}</span>
      </div>
      <div
        ref={box}
        role="log"
        aria-label={`Output of ${instance}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need focus to scroll the log
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="h-96 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed"
      >
        {entries.length === 0 ? (
          <p className="text-muted-foreground">No output yet.</p>
        ) : (
          entries.map((e) => (
            <div key={e.seq} className="whitespace-pre-wrap break-all">
              {e.time && <span className="text-muted-foreground">{e.time} </span>}
              {e.level && (
                <span className={levelColor[e.level] ?? "text-sky-600 dark:text-sky-400"}>
                  {e.level.padEnd(5)}{" "}
                </span>
              )}
              {e.text}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

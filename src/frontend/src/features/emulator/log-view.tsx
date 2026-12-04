import { useEffect, useRef, useState } from "react"

import { api, type LogLine } from "@/api/client"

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

/** Live emulator output, streamed from /api/emulator/logs. */
export function LogView() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [connected, setConnected] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true) // follow new lines unless the reader scrolled up

  useEffect(() => {
    // EventSource reconnects by itself and resumes after Last-Event-ID. When
    // the server can't resume (slipwork ui restarted), it sends "reset" and then
    // every line it keeps, so drop what is shown.
    const es = new EventSource(api.emulator.logsUrl)
    es.onopen = () => setConnected(true)
    es.onerror = () => setConnected(false)
    es.addEventListener("reset", () => setEntries([]))
    es.onmessage = (e: MessageEvent<string>) => {
      const entry = parse(JSON.parse(e.data) as LogLine)
      setEntries((prev) => {
        const next = prev.length >= maxLines ? prev.slice(prev.length - maxLines + 1) : prev.slice()
        next.push(entry)
        return next
      })
    }
    return () => es.close()
  }, [])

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
        <span>{connected ? "live" : "reconnecting…"}</span>
      </div>
      <div
        ref={box}
        role="log"
        aria-label="Emulator output"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need focus to scroll the log
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="h-96 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed"
      >
        {entries.length === 0 ? (
          <p className="text-muted-foreground">No output yet. Start the emulator to see its log.</p>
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

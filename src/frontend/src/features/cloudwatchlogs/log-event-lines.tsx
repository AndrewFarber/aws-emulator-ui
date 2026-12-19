import { useLayoutEffect, useRef } from "react"

import { formatEventTime } from "./format"

/** One line to show: an event's time, its stream when it matters, and its message. */
export type EventLine = {
  key: string
  timestamp: number
  stream?: string
  message: string
  /** Shown faintly: a line from the platform (Lambda's START, END, REPORT), not the code. */
  dim?: boolean
}

/**
 * Log events in the look of an instance's own log: oldest at the top, newest
 * at the bottom. With follow, it stays at the bottom as lines arrive, unless
 * the reader scrolled up; lines added above keep the reader's place.
 */
export function LogEventLines({
  label,
  lines,
  follow,
  empty,
}: {
  label: string
  lines: EventLine[]
  follow: boolean
  /** What to say when there are no lines. */
  empty: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(follow)
  const firstKey = useRef<string | undefined>(undefined)
  const height = useRef(0)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const prepended = firstKey.current !== undefined && lines[0]?.key !== firstKey.current
    if (stick.current) {
      el.scrollTop = el.scrollHeight
    } else if (prepended) {
      // Older lines went in above; keep the lines the reader was looking at in view.
      el.scrollTop += el.scrollHeight - height.current
    }
    firstKey.current = lines[0]?.key
    height.current = el.scrollHeight
  }, [lines])

  return (
    <div
      ref={box}
      role="log"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need focus to scroll the log
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget
        stick.current = follow && el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}
      className="h-96 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed"
    >
      {lines.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        lines.map((line) => (
          <div
            key={line.key}
            className={
              line.dim
                ? "whitespace-pre-wrap break-all opacity-50"
                : "whitespace-pre-wrap break-all"
            }
          >
            <span className="text-muted-foreground">{formatEventTime(line.timestamp)} </span>
            {line.stream && <span className="text-sky-600 dark:text-sky-400">{line.stream} </span>}
            {/* Lambda ends each message with a newline; the line break is enough. */}
            {line.message.trimEnd()}
          </div>
        ))
      )}
    </div>
  )
}

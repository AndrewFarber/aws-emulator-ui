import { Button } from "@/components/ui/button"
import { formatSeconds } from "./format"
import type { Span } from "./segments"

/** The bar's color: red for a fault, amber for an error, violet for a throttle. */
function barColor(span: Span): string {
  if (span.fault) return "bg-destructive"
  if (span.error) return "bg-amber-500"
  if (span.throttle) return "bg-violet-500"
  return "bg-primary"
}

/** What a span's outcome is, in words, for people who can't see the bar's color. */
function outcome(span: Span): string {
  if (span.fault) return "fault"
  if (span.error) return "error"
  if (span.throttle) return "throttled"
  return "ok"
}

/**
 * A waterfall: one row per segment and subsegment, indented by depth, with a
 * bar placed and sized by its start and end within the whole trace. Clicking a
 * row selects it.
 */
export function Timeline({
  spans,
  selected,
  onSelect,
}: {
  spans: Span[]
  selected?: string
  onSelect: (key: string) => void
}) {
  const starts = spans.map((s) => s.start).filter((t) => t !== undefined)
  const ends = spans.map((s) => s.end ?? s.start).filter((t) => t !== undefined)
  // With no times at all (unreadable documents), every bar starts at 0.
  const traceStart = starts.length > 0 ? Math.min(...starts) : 0
  const traceEnd = ends.length > 0 ? Math.max(...ends) : 0
  // A trace of one instant still gets bars, a sliver wide.
  const length = traceEnd - traceStart || 1

  return (
    <ul aria-label="Timeline" className="flex flex-col rounded-lg border p-1">
      {spans.map((span) => {
        const start = span.start ?? traceStart
        const end = span.end ?? traceEnd
        const left = ((start - traceStart) / length) * 100
        const width = Math.max(((end - start) / length) * 100, 0.5)
        const duration = span.end === undefined ? "in progress" : formatSeconds(end - start)
        return (
          <li key={span.key}>
            <Button
              variant="ghost"
              aria-pressed={span.key === selected}
              aria-label={`${span.name}, ${duration}, ${outcome(span)}`}
              className="grid h-auto w-full grid-cols-[minmax(8rem,16rem)_1fr_5rem] items-center gap-3 px-2 py-1 text-left font-normal aria-pressed:bg-muted"
              onClick={() => onSelect(span.key)}
            >
              <span className="truncate text-xs" style={{ paddingLeft: `${span.depth}rem` }}>
                {span.name}
                {span.inferred && <span className="text-muted-foreground"> (inferred)</span>}
              </span>
              <span className="relative h-3 overflow-hidden rounded-sm bg-muted/60">
                <span
                  className={`absolute inset-y-0 rounded-sm ${barColor(span)} ${span.subsegment ? "opacity-70" : ""}`}
                  style={{ left: `${left}%`, width: `${width}%` }}
                />
              </span>
              <span className="text-right text-xs tabular-nums text-muted-foreground">
                {duration}
              </span>
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

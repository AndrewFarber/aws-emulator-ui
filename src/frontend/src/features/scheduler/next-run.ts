// A schedule's next runs, from its expression and timeframe. Plain functions,
// no React, so `just test-frontend` tests them under plain Node.

import { nextRuns, parseExpression } from "../../api/scheduler/expressions.ts"
import { epoch, type Schedule } from "../../api/scheduler/map.ts"

/** A schedule's next runs after now (epoch milliseconds); none when disabled or done. */
export function scheduleRuns(s: Schedule, now: number, count: number): number[] {
  const e = parseExpression(s.expression)
  if (typeof e === "string") return []
  return nextRuns(
    e,
    now,
    { timeZone: s.timeZone, start: epoch(s.start), end: epoch(s.end), created: epoch(s.created) },
    count,
  )
}

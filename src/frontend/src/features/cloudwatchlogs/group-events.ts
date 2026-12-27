// A log group's events as the console follows and queries them: events from
// every stream merged in time order, stream names cut short, Lambda's own
// lines told apart, and Logs Insights results as a table. Plain functions, no
// React, so `just test-frontend` tests them under plain Node.

import type { FoundLogEvent } from "../../api/cloudwatchlogs/client.ts"

/**
 * Events added to those already shown, each once (by its ID), oldest first,
 * keeping at most limit (the newest).
 */
export function mergeEvents(
  shown: FoundLogEvent[],
  incoming: FoundLogEvent[],
  limit: number,
): FoundLogEvent[] {
  const seen = new Set(shown.map((e) => e.id))
  const fresh = incoming.filter((e) => !seen.has(e.id))
  if (fresh.length === 0) return shown
  const merged = [...shown, ...fresh].sort((a, b) => a.timestamp - b.timestamp)
  return merged.slice(Math.max(0, merged.length - limit))
}

/** A stream's name cut short for a line's label: Lambda's [$LATEST] and the hash's start. */
export function streamLabel(stream: string): string {
  const lambda = /\[(.+?)\]([0-9a-f]+)$/.exec(stream)
  if (lambda) return `[${lambda[1]}]${lambda[2].slice(0, 6)}`
  return stream.length > 24 ? `…${stream.slice(-23)}` : stream
}

/** Whether a line is Lambda's own (START, END, REPORT, INIT_START), not the function's. */
export function isPlatformLine(message: string): boolean {
  return /^(START|END|REPORT|INIT_START|INIT_REPORT) /.test(message)
}

/** A query that shows the 20 newest events, as AWS's console starts. */
export const defaultQuery =
  "fields @timestamp, @message, @logStream\n| sort @timestamp desc\n| limit 20"

/** Logs Insights results: the columns (in first-seen order, @ptr left out) and each row's values. */
export type QueryTable = { columns: string[]; rows: Record<string, string>[]; pointers: string[] }

/** GetQueryResults' rows, each a list of {field, value}, as a table. */
export function queryTable(results: { field?: string; value?: string }[][]): QueryTable {
  const columns: string[] = []
  const rows: Record<string, string>[] = []
  const pointers: string[] = []
  for (const result of results) {
    const row: Record<string, string> = {}
    // One pointer per row, "" for a row without @ptr (a stats query's), so they stay aligned.
    let pointer = ""
    for (const cell of result) {
      if (!cell.field) continue
      if (cell.field === "@ptr") {
        pointer = cell.value ?? ""
        continue
      }
      if (!columns.includes(cell.field)) columns.push(cell.field)
      row[cell.field] = cell.value ?? ""
    }
    rows.push(row)
    pointers.push(pointer)
  }
  return { columns, rows, pointers }
}

/** The ranges a query can cover, back from now. */
export const queryRanges = [
  { label: "Last 15 minutes", ms: 15 * 60 * 1000 },
  { label: "Last hour", ms: 60 * 60 * 1000 },
  { label: "Last day", ms: 24 * 60 * 60 * 1000 },
  { label: "Last week", ms: 7 * 24 * 60 * 60 * 1000 },
] as const

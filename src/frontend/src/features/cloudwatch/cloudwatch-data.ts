// Alarms and metrics as the CloudWatch console filters and joins them: counts
// per state, a state and name filter, a metric search that reaches dimension
// values, and the alarms watching one metric. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import type { Alarm, Metric } from "../../api/cloudwatch/client.ts"

/** The alarm list's state filter: one state, or every alarm. */
export type StateFilter = "all" | "ALARM" | "OK" | "INSUFFICIENT_DATA"

/** How many alarms are in each state, and in all. */
export function alarmCounts(alarms: Alarm[]): Record<StateFilter, number> {
  const counts: Record<StateFilter, number> = {
    all: alarms.length,
    ALARM: 0,
    OK: 0,
    INSUFFICIENT_DATA: 0,
  }
  for (const alarm of alarms) {
    if (alarm.state === "ALARM" || alarm.state === "OK" || alarm.state === "INSUFFICIENT_DATA") {
      counts[alarm.state] += 1
    }
  }
  return counts
}

/** The alarms in a state (or all) whose name contains the text, ignoring case; ALARM first. */
export function alarmsShown(alarms: Alarm[], state: StateFilter, text: string): Alarm[] {
  const filter = text.trim().toLowerCase()
  const order: Record<string, number> = { ALARM: 0, INSUFFICIENT_DATA: 1, OK: 2 }
  return alarms
    .filter((a) => state === "all" || a.state === state)
    .filter((a) => a.name.toLowerCase().includes(filter))
    .sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3) || a.name.localeCompare(b.name))
}

/** Whether a metric's name, or one of its dimensions' names or values, contains the text. */
export function metricMatches(metric: Metric, text: string): boolean {
  const filter = text.trim().toLowerCase()
  if (filter === "") return true
  const fields = [metric.name, ...metric.dimensions.flatMap((d) => [d.name, d.value])]
  return fields.some((field) => field.toLowerCase().includes(filter))
}

/** A metric's identity, its dimensions in name order, so two orders of the same ones agree. */
function identity(metric: Metric): string {
  const dimensions = [...metric.dimensions]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => `${d.name}=${d.value}`)
  return [metric.namespace, metric.name, ...dimensions].join("|")
}

/** The metric alarms that watch this metric, with exactly its dimensions. */
export function alarmsOnMetric(alarms: Alarm[], metric: Metric): Alarm[] {
  const wanted = identity(metric)
  return alarms.filter((a) => a.metric !== undefined && identity(a.metric) === wanted)
}

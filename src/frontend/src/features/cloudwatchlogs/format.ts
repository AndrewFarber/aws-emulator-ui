import { formatDate } from "@/lib/format"

const eventTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })

/** A retention period as people read it: "7 days", or "Never expire" for none. */
export function retentionLabel(days: number | undefined): string {
  if (!days) return "Never expire"
  if (days === 1) return "1 day"
  return `${days} days`
}

/** A date from milliseconds since the epoch, as CloudWatch Logs gives them. */
export function formatMillis(ms: number | undefined): string {
  if (!ms) return "—"
  return formatDate(new Date(ms).toISOString())
}

/** An event's time, in local time to the second. */
export function formatEventTime(ms: number): string {
  return eventTime.format(new Date(ms))
}

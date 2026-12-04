const startTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })

/** A duration in seconds, as X-Ray gives them: "250 ms" under a second, else "1.25 s". */
export function formatSeconds(seconds: number | undefined): string {
  if (seconds === undefined) return "—"
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`
  return `${Number(seconds.toFixed(2))} s`
}

/** A trace's start time, in local time to the second. */
export function formatStart(iso: string | undefined): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return startTime.format(date)
}

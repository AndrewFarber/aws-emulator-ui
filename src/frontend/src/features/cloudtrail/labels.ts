// How the CloudTrail console words times and settings.

const eventTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })

/** An event's time, in local time to the second. */
export function formatEventTime(iso: string): string {
  const time = new Date(iso)
  return Number.isNaN(time.getTime()) ? "—" : eventTime.format(time)
}

export function yesNo(value: boolean | undefined): string {
  if (value === undefined) {
    return "—"
  }
  return value ? "Yes" : "No"
}

/** The Insights types, as AWS's console names them. */
export function insightLabel(type: string): string {
  if (type === "ApiCallRateInsight") {
    return "API call rate"
  }
  if (type === "ApiErrorRateInsight") {
    return "API error rate"
  }
  return type
}

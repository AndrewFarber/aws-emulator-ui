import type { Alarm, Dimension, Metric } from "@/api/cloudwatch/client"
import { arnName } from "../../lib/arn.ts"

/** The statistics a metric alarm or a chart can aggregate datapoints by. */
export const statistics = ["Average", "Sum", "Minimum", "Maximum", "SampleCount"] as const

/** The comparisons a metric alarm can make against its threshold, with their symbols and words. */
export const comparisons = [
  { value: "GreaterThanThreshold", symbol: ">", label: "Greater than (>)" },
  { value: "GreaterThanOrEqualToThreshold", symbol: "≥", label: "Greater than or equal to (≥)" },
  { value: "LessThanThreshold", symbol: "<", label: "Less than (<)" },
  { value: "LessThanOrEqualToThreshold", symbol: "≤", label: "Less than or equal to (≤)" },
] as const

/** How an alarm treats a period with no datapoints. */
export const missingDataTreatments = [
  { value: "missing", label: "Missing: keep the current state" },
  { value: "notBreaching", label: "Not breaching: count it as OK" },
  { value: "breaching", label: "Breaching: count it as over the threshold" },
  { value: "ignore", label: "Ignore: skip the period" },
] as const

/** Seconds per datapoint, as people pick them. */
export const periods = [
  { seconds: 10, label: "10 seconds" },
  { seconds: 60, label: "1 minute" },
  { seconds: 300, label: "5 minutes" },
  { seconds: 900, label: "15 minutes" },
  { seconds: 3600, label: "1 hour" },
] as const

/** The units CloudWatch accepts for a datapoint. */
export const units = [
  "None",
  "Count",
  "Percent",
  "Seconds",
  "Milliseconds",
  "Microseconds",
  "Bytes",
  "Kilobytes",
  "Megabytes",
  "Gigabytes",
  "Terabytes",
  "Bits",
  "Kilobits",
  "Megabits",
  "Gigabits",
  "Terabits",
  "Count/Second",
  "Bytes/Second",
  "Kilobytes/Second",
  "Megabytes/Second",
  "Gigabytes/Second",
  "Terabytes/Second",
  "Bits/Second",
  "Kilobits/Second",
  "Megabits/Second",
  "Gigabits/Second",
  "Terabits/Second",
] as const

/** A comparison as a symbol, such as ">", or as AWS names it when the UI doesn't know it. */
export function comparisonSymbol(comparison: string): string {
  const known = comparisons.find((c) => c.value === comparison)
  return known ? known.symbol : comparison
}

/** Dimensions as "Host=web-1, Zone=a", or "" when there are none. */
export function dimensionsText(dimensions: Dimension[]): string {
  return dimensions.map((d) => `${d.name}=${d.value}`).join(", ")
}

/** A metric as "Namespace / Name". */
export function metricText(metric: Metric): string {
  return `${metric.namespace} / ${metric.name}`
}

/** What an alarm watches, in one line. */
export function alarmMetricText(alarm: Alarm): string {
  if (alarm.type === "composite") return "Composite alarm"
  if (alarm.metricMath) return "Metric math"
  if (!alarm.metric) return "—"
  return `${metricText(alarm.metric)} (${alarm.statistic ?? "?"})`
}

/** When an alarm fires, e.g. "> 10 for 1 × 60 s"; a composite alarm's rule. */
export function conditionText(alarm: Alarm): string {
  if (alarm.type === "composite") return alarm.rule ?? "—"
  if (alarm.comparison === undefined || alarm.threshold === undefined) return "—"
  const symbol = comparisonSymbol(alarm.comparison)
  const periods = alarm.evaluationPeriods ?? 1
  const outOf =
    alarm.datapointsToAlarm && alarm.datapointsToAlarm !== periods
      ? `${alarm.datapointsToAlarm} of `
      : ""
  return `${symbol} ${alarm.threshold} for ${outOf}${periods} × ${alarm.period ?? "?"} s`
}

/** An action's ARN, shortened to its resource's name for an SNS topic. */
export function actionLabel(arn: string): string {
  if (arn.startsWith("arn:aws:sns:")) {
    return `SNS topic ${arnName(arn)}`
  }
  return arn
}

const secondTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" })

/** An ISO date in local time to the second, or "—" when there's none. */
export function formatTime(iso: string): string {
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? "—" : secondTime.format(ms)
}

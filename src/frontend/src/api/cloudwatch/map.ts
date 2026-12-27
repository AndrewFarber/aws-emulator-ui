// CloudWatch: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { CloudWatch, Jsonified } from "../sdk"
import type { Alarm, AlarmHistoryItem, Datapoint, Dimension, Metric } from "./client"

export function toDimensions(
  dimensions: Jsonified<CloudWatch.Dimension>[] | undefined,
): Dimension[] {
  return (dimensions ?? []).map((d) => ({ name: d.Name ?? "", value: d.Value ?? "" }))
}

/** A metric alarm; one on a metric math expression has no single metric. */
export function toMetricAlarm(a: Jsonified<CloudWatch.MetricAlarm>): Alarm {
  const metric =
    a.Namespace && a.MetricName
      ? { namespace: a.Namespace, name: a.MetricName, dimensions: toDimensions(a.Dimensions) }
      : undefined
  return {
    name: a.AlarmName ?? "",
    arn: a.AlarmArn ?? "",
    type: "metric",
    description: a.AlarmDescription ?? "",
    state: a.StateValue ?? "",
    reason: a.StateReason ?? "",
    stateUpdated: a.StateUpdatedTimestamp ?? "",
    actionsEnabled: a.ActionsEnabled ?? false,
    alarmActions: a.AlarmActions ?? [],
    okActions: a.OKActions ?? [],
    insufficientDataActions: a.InsufficientDataActions ?? [],
    metric,
    statistic: a.Statistic ?? a.ExtendedStatistic ?? undefined,
    period: a.Period ?? undefined,
    comparison: a.ComparisonOperator ?? undefined,
    threshold: a.Threshold ?? undefined,
    evaluationPeriods: a.EvaluationPeriods ?? undefined,
    datapointsToAlarm: a.DatapointsToAlarm ?? undefined,
    treatMissingData: a.TreatMissingData ?? undefined,
    metricMath: (a.Metrics ?? []).length > 0,
  }
}

/** A composite alarm: a rule over other alarms. */
export function toCompositeAlarm(a: Jsonified<CloudWatch.CompositeAlarm>): Alarm {
  return {
    name: a.AlarmName ?? "",
    arn: a.AlarmArn ?? "",
    type: "composite",
    description: a.AlarmDescription ?? "",
    state: a.StateValue ?? "",
    reason: a.StateReason ?? "",
    stateUpdated: a.StateUpdatedTimestamp ?? "",
    actionsEnabled: a.ActionsEnabled ?? false,
    alarmActions: a.AlarmActions ?? [],
    okActions: a.OKActions ?? [],
    insufficientDataActions: a.InsufficientDataActions ?? [],
    metricMath: false,
    rule: a.AlarmRule ?? undefined,
  }
}

/** One entry of an alarm's history. */
export function toAlarmHistoryItem(item: Jsonified<CloudWatch.AlarmHistoryItem>): AlarmHistoryItem {
  return {
    timestamp: item.Timestamp ?? "",
    type: item.HistoryItemType ?? "",
    summary: item.HistorySummary ?? "",
  }
}

/** A metric, as ListMetrics lists it. */
export function toMetric(m: Jsonified<CloudWatch.Metric>): Metric {
  return {
    namespace: m.Namespace ?? "",
    name: m.MetricName ?? "",
    dimensions: toDimensions(m.Dimensions),
  }
}

/** A metric data result's datapoints: its timestamps paired with its values. */
export function toDatapoints(result: Jsonified<CloudWatch.MetricDataResult>): Datapoint[] {
  const timestamps = result.Timestamps ?? []
  const values = result.Values ?? []
  return timestamps.map((t, i) => ({ timestamp: Date.parse(t), value: values[i] }))
}

/** A metric's identity as one string, for keys and comparisons. */
export function metricKey(metric: Metric): string {
  const dimensions = metric.dimensions.map((d) => `${d.name}=${d.value}`).join(",")
  return `${metric.namespace}/${metric.name}/${dimensions}`
}

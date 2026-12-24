// CloudWatch: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import type { CloudWatch, Jsonified } from "../sdk"
import {
  metricKey,
  toAlarmHistoryItem,
  toCompositeAlarm,
  toDatapoints,
  toMetric,
  toMetricAlarm,
} from "./map"

export { metricKey } from "./map"

/** The states an alarm can be in. */
export const alarmStates = ["OK", "ALARM", "INSUFFICIENT_DATA"] as const

export type AlarmState = (typeof alarmStates)[number]

/** One dimension of a metric: a name and a value, such as Host = web-1. */
export type Dimension = { name: string; value: string }

/** A metric: its namespace, its name and its dimensions together identify it. */
export type Metric = { namespace: string; name: string; dimensions: Dimension[] }

/** An alarm. Times are ISO dates. A metric alarm watches one metric; a composite alarm a rule. */
export type Alarm = {
  name: string
  arn: string
  type: "metric" | "composite"
  description: string
  state: string
  reason: string
  /** When its state last changed. */
  stateUpdated: string
  actionsEnabled: boolean
  alarmActions: string[]
  okActions: string[]
  insufficientDataActions: string[]
  /** The metric a metric alarm watches; undefined for metric math and composite alarms. */
  metric?: Metric
  statistic?: string
  period?: number
  comparison?: string
  threshold?: number
  evaluationPeriods?: number
  datapointsToAlarm?: number
  treatMissingData?: string
  /** Whether a metric alarm watches a metric math expression instead of one metric. */
  metricMath: boolean
  /** A composite alarm's rule, such as ALARM("a") OR ALARM("b"). */
  rule?: string
}

/** What a new metric alarm watches, and when it fires. */
export type NewAlarm = {
  name: string
  metric: Metric
  statistic: string
  period: number
  comparison: string
  threshold: number
  evaluationPeriods: number
  treatMissingData: string
  /** Where its notifications go when it enters ALARM, e.g. an SNS topic's ARN. */
  alarmActions: string[]
}

/** One entry of an alarm's history. */
export type AlarmHistoryItem = {
  timestamp: string
  type: string
  summary: string
}

/** One datapoint of a metric, its time in milliseconds since the epoch. */
export type Datapoint = { timestamp: number; value: number }

/** Which datapoints of a metric to read, and how to aggregate them. */
export type MetricDataQuery = {
  metric: Metric
  statistic: string
  /** Seconds per datapoint. */
  period: number
  /** Milliseconds since the epoch. */
  start: number
  end: number
}

/** A datapoint to add to a metric. */
export type NewDatapoint = { metric: Metric; value: number; unit: string }

// A dimension, as it crosses in a call.
type DimensionOutput = Jsonified<CloudWatch.Dimension>

function fromDimensions(dimensions: Dimension[]): DimensionOutput[] {
  return dimensions.map((d) => ({ Name: d.name, Value: d.value }))
}

/** A metric as CloudWatch's inputs take it. */
function fromMetric(metric: Metric) {
  return {
    Namespace: metric.namespace,
    MetricName: metric.name,
    Dimensions: fromDimensions(metric.dimensions),
  }
}

/** Every alarm named in names (all alarms when undefined), metric and composite, sorted by name. */
async function describeAlarms(where: RegionParams, names?: string[]): Promise<Alarm[]> {
  const alarms: Alarm[] = []
  let token: string | undefined
  do {
    const output = await sdkCall<CloudWatch.DescribeAlarmsInput, CloudWatch.DescribeAlarmsOutput>(
      where,
      "cloudwatch",
      "DescribeAlarms",
      {
        AlarmTypes: ["MetricAlarm", "CompositeAlarm"],
        ...(names ? { AlarmNames: names } : {}),
        ...(token ? { NextToken: token } : {}),
      },
    )
    for (const a of output.MetricAlarms ?? []) alarms.push(toMetricAlarm(a))
    for (const a of output.CompositeAlarms ?? []) alarms.push(toCompositeAlarm(a))
    token = output.NextToken ?? undefined
  } while (token)
  return alarms.sort((a, b) => a.name.localeCompare(b.name))
}

export const cloudWatch = {
  /** Every alarm, metric and composite, sorted by name. */
  listAlarms: (where: RegionParams): Promise<Alarm[]> => describeAlarms(where),

  /** One alarm, by name. */
  getAlarm: async (where: RegionParams, name: string): Promise<Alarm> => {
    const alarms = await describeAlarms(where, [name])
    const alarm = alarms.find((a) => a.name === name)
    if (!alarm) {
      throw new Error(`Alarm ${name} doesn't exist`)
    }
    return alarm
  },

  /** Creates (or replaces) a metric alarm on one metric. */
  putMetricAlarm: (where: RegionParams, alarm: NewAlarm) =>
    sdkCall<CloudWatch.PutMetricAlarmInput, object>(where, "cloudwatch", "PutMetricAlarm", {
      AlarmName: alarm.name,
      ...fromMetric(alarm.metric),
      Statistic: alarm.statistic as CloudWatch.Statistic,
      Period: alarm.period,
      ComparisonOperator: alarm.comparison as CloudWatch.ComparisonOperator,
      Threshold: alarm.threshold,
      EvaluationPeriods: alarm.evaluationPeriods,
      TreatMissingData: alarm.treatMissingData,
      AlarmActions: alarm.alarmActions,
    }),

  deleteAlarm: (where: RegionParams, name: string) =>
    sdkCall<CloudWatch.DeleteAlarmsInput, object>(where, "cloudwatch", "DeleteAlarms", {
      AlarmNames: [name],
    }),

  /** Sets an alarm's state until its next evaluation; its actions run as for a real change. */
  setAlarmState: (where: RegionParams, name: string, state: AlarmState, reason: string) =>
    sdkCall<CloudWatch.SetAlarmStateInput, object>(where, "cloudwatch", "SetAlarmState", {
      AlarmName: name,
      StateValue: state,
      StateReason: reason,
    }),

  /** Turns an alarm's actions on or off; it keeps changing state either way. */
  setActionsEnabled: (where: RegionParams, name: string, enabled: boolean) =>
    sdkCall<CloudWatch.EnableAlarmActionsInput | CloudWatch.DisableAlarmActionsInput, object>(
      where,
      "cloudwatch",
      enabled ? "EnableAlarmActions" : "DisableAlarmActions",
      { AlarmNames: [name] },
    ),

  /** An alarm's history, newest first. */
  alarmHistory: async (where: RegionParams, name: string): Promise<AlarmHistoryItem[]> => {
    const items: AlarmHistoryItem[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudWatch.DescribeAlarmHistoryInput,
        CloudWatch.DescribeAlarmHistoryOutput
      >(where, "cloudwatch", "DescribeAlarmHistory", {
        AlarmName: name,
        ScanBy: "TimestampDescending",
        ...(token ? { NextToken: token } : {}),
      })
      for (const item of output.AlarmHistoryItems ?? []) {
        items.push(toAlarmHistoryItem(item))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  },

  /** Every metric in a namespace ("" for all), sorted by namespace, name and dimensions. */
  listMetrics: async (where: RegionParams, namespace: string): Promise<Metric[]> => {
    const metrics: Metric[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<CloudWatch.ListMetricsInput, CloudWatch.ListMetricsOutput>(
        where,
        "cloudwatch",
        "ListMetrics",
        {
          ...(namespace ? { Namespace: namespace } : {}),
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const m of output.Metrics ?? []) {
        metrics.push(toMetric(m))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return metrics.sort((a, b) => metricKey(a).localeCompare(metricKey(b)))
  },

  /** A metric's datapoints over a time range, oldest first. */
  getMetricData: async (where: RegionParams, query: MetricDataQuery): Promise<Datapoint[]> => {
    const points: Datapoint[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<CloudWatch.GetMetricDataInput, CloudWatch.GetMetricDataOutput>(
        where,
        "cloudwatch",
        "GetMetricData",
        {
          StartTime: new Date(query.start).toISOString(),
          EndTime: new Date(query.end).toISOString(),
          ScanBy: "TimestampAscending",
          MetricDataQueries: [
            {
              Id: "m0",
              MetricStat: {
                Metric: fromMetric(query.metric),
                Period: query.period,
                Stat: query.statistic,
              },
            },
          ],
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const result of output.MetricDataResults ?? []) {
        points.push(...toDatapoints(result))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return points.sort((a, b) => a.timestamp - b.timestamp)
  },

  /** Adds one datapoint to a metric, timestamped now; a new metric is created by it. */
  putMetricData: (where: RegionParams, datapoint: NewDatapoint) =>
    sdkCall<CloudWatch.PutMetricDataInput, object>(where, "cloudwatch", "PutMetricData", {
      Namespace: datapoint.metric.namespace,
      MetricData: [
        {
          MetricName: datapoint.metric.name,
          Dimensions: fromDimensions(datapoint.metric.dimensions),
          Value: datapoint.value,
          Unit: datapoint.unit as CloudWatch.StandardUnit,
          Timestamp: new Date().toISOString(),
        },
      ],
    }),
}

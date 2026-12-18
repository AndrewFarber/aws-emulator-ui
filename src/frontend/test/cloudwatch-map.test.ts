// CloudWatch's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  metricKey,
  toAlarmHistoryItem,
  toCompositeAlarm,
  toDatapoints,
  toDimensions,
  toMetric,
  toMetricAlarm,
} from "../src/api/cloudwatch/map.ts"
import type { CloudWatch, Jsonified } from "../src/api/sdk.ts"

test("dimensions become name and value pairs; none is an empty list", () => {
  assert.deepEqual(toDimensions([{ Name: "Host", Value: "web-1" }]), [
    { name: "Host", value: "web-1" },
  ])
  assert.deepEqual(toDimensions(undefined), [])
})

test("a metric alarm on one metric keeps its metric and its settings", () => {
  const alarm: Jsonified<CloudWatch.MetricAlarm> = {
    AlarmName: "high-cpu",
    AlarmArn: "arn:aws:cloudwatch:us-east-1:000000000000:alarm:high-cpu",
    AlarmDescription: "CPU above 80%",
    ActionsEnabled: true,
    OKActions: [],
    AlarmActions: ["arn:aws:sns:us-east-1:000000000000:alerts"],
    StateValue: "ALARM",
    StateReason: "Threshold Crossed",
    StateUpdatedTimestamp: "2026-12-17T10:15:00.000Z",
    MetricName: "CPUUtilization",
    Namespace: "AWS/EC2",
    Statistic: "Average",
    Dimensions: [{ Name: "InstanceId", Value: "i-0123456789abcdef0" }],
    Period: 300,
    EvaluationPeriods: 2,
    DatapointsToAlarm: 2,
    Threshold: 80,
    ComparisonOperator: "GreaterThanThreshold",
    TreatMissingData: "missing",
  }
  assert.deepEqual(toMetricAlarm(alarm), {
    name: "high-cpu",
    arn: "arn:aws:cloudwatch:us-east-1:000000000000:alarm:high-cpu",
    type: "metric",
    description: "CPU above 80%",
    state: "ALARM",
    reason: "Threshold Crossed",
    stateUpdated: "2026-12-17T10:15:00.000Z",
    actionsEnabled: true,
    alarmActions: ["arn:aws:sns:us-east-1:000000000000:alerts"],
    okActions: [],
    insufficientDataActions: [],
    metric: {
      namespace: "AWS/EC2",
      name: "CPUUtilization",
      dimensions: [{ name: "InstanceId", value: "i-0123456789abcdef0" }],
    },
    statistic: "Average",
    period: 300,
    comparison: "GreaterThanThreshold",
    threshold: 80,
    evaluationPeriods: 2,
    datapointsToAlarm: 2,
    treatMissingData: "missing",
    metricMath: false,
  })
})

test("a metric math alarm has no single metric; an extended statistic stands in", () => {
  const alarm = toMetricAlarm({
    AlarmName: "p99-latency",
    ExtendedStatistic: "p99",
    Metrics: [{ Id: "e1", Expression: "m1 + m2" }],
  })
  assert.equal(alarm.metric, undefined)
  assert.equal(alarm.statistic, "p99")
  assert.equal(alarm.metricMath, true)
  assert.equal(alarm.period, undefined)
  assert.equal(alarm.stateUpdated, "")
  assert.deepEqual(alarm.alarmActions, [])
})

test("a composite alarm keeps its rule", () => {
  const alarm: Jsonified<CloudWatch.CompositeAlarm> = {
    AlarmName: "service-down",
    AlarmArn: "arn:aws:cloudwatch:us-east-1:000000000000:alarm:service-down",
    AlarmRule: 'ALARM("high-cpu") OR ALARM("p99-latency")',
    StateValue: "OK",
    ActionsEnabled: false,
  }
  assert.deepEqual(toCompositeAlarm(alarm), {
    name: "service-down",
    arn: "arn:aws:cloudwatch:us-east-1:000000000000:alarm:service-down",
    type: "composite",
    description: "",
    state: "OK",
    reason: "",
    stateUpdated: "",
    actionsEnabled: false,
    alarmActions: [],
    okActions: [],
    insufficientDataActions: [],
    metricMath: false,
    rule: 'ALARM("high-cpu") OR ALARM("p99-latency")',
  })
})

test("a history item keeps its time, type and summary", () => {
  const item: Jsonified<CloudWatch.AlarmHistoryItem> = {
    AlarmName: "high-cpu",
    Timestamp: "2026-12-17T10:15:00.000Z",
    HistoryItemType: "StateUpdate",
    HistorySummary: "Alarm updated from OK to ALARM",
  }
  assert.deepEqual(toAlarmHistoryItem(item), {
    timestamp: "2026-12-17T10:15:00.000Z",
    type: "StateUpdate",
    summary: "Alarm updated from OK to ALARM",
  })
  assert.deepEqual(toAlarmHistoryItem({}), { timestamp: "", type: "", summary: "" })
})

test("a listed metric keeps its namespace, name and dimensions", () => {
  const metric: Jsonified<CloudWatch.Metric> = {
    Namespace: "App",
    MetricName: "Orders",
    Dimensions: [{ Name: "Region", Value: "eu" }],
  }
  assert.deepEqual(toMetric(metric), {
    namespace: "App",
    name: "Orders",
    dimensions: [{ name: "Region", value: "eu" }],
  })
  assert.deepEqual(toMetric({}), { namespace: "", name: "", dimensions: [] })
})

test("a data result's timestamps pair with its values, in milliseconds", () => {
  const result: Jsonified<CloudWatch.MetricDataResult> = {
    Id: "m0",
    Timestamps: ["2026-12-17T10:00:00.000Z", "2026-12-17T10:05:00.000Z"],
    Values: [1.5, 3],
    StatusCode: "Complete",
  }
  assert.deepEqual(toDatapoints(result), [
    { timestamp: Date.parse("2026-12-17T10:00:00.000Z"), value: 1.5 },
    { timestamp: Date.parse("2026-12-17T10:05:00.000Z"), value: 3 },
  ])
  assert.deepEqual(toDatapoints({ Id: "m0" }), [])
})

test("a metric's key joins its namespace, name and dimensions", () => {
  const key = metricKey({
    namespace: "App",
    name: "Orders",
    dimensions: [
      { name: "Region", value: "eu" },
      { name: "Tier", value: "gold" },
    ],
  })
  assert.equal(key, "App/Orders/Region=eu,Tier=gold")
})

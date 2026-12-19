// Alarms and metrics as the CloudWatch console filters and joins them (features/cloudwatch/cloudwatch-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Alarm, Metric } from "../src/api/cloudwatch/client.ts"
import {
  alarmCounts,
  alarmsOnMetric,
  alarmsShown,
  metricMatches,
} from "../src/features/cloudwatch/cloudwatch-data.ts"

const queueDepth: Metric = {
  namespace: "AWS/SQS",
  name: "ApproximateNumberOfMessagesVisible",
  dimensions: [{ name: "QueueName", value: "orders" }],
}

function alarm(name: string, state: string, metric?: Metric): Alarm {
  return {
    name,
    arn: `arn:aws:cloudwatch:us-east-1:000000000000:alarm:${name}`,
    type: "metric",
    description: "",
    state,
    reason: "",
    stateUpdated: "2026-12-19T10:00:00Z",
    actionsEnabled: true,
    alarmActions: [],
    okActions: [],
    insufficientDataActions: [],
    metricMath: false,
    ...(metric ? { metric } : {}),
  }
}

const alarms = [
  alarm("orders-backlog", "OK", queueDepth),
  alarm("api-errors", "ALARM"),
  alarm("new-one", "INSUFFICIENT_DATA"),
  alarm("orders-age", "ALARM"),
]

test("counts per state and in all", () => {
  assert.deepEqual(alarmCounts(alarms), { all: 4, ALARM: 2, OK: 1, INSUFFICIENT_DATA: 1 })
})

test("a state and a name filter; alarms in ALARM first", () => {
  assert.deepEqual(
    alarmsShown(alarms, "all", "").map((a) => a.name),
    ["api-errors", "orders-age", "new-one", "orders-backlog"],
  )
  assert.deepEqual(
    alarmsShown(alarms, "ALARM", " ORDERS ").map((a) => a.name),
    ["orders-age"],
  )
})

test("a metric search reaches dimension names and values", () => {
  assert.equal(metricMatches(queueDepth, "orders"), true)
  assert.equal(metricMatches(queueDepth, "queuename"), true)
  assert.equal(metricMatches(queueDepth, "visible"), true)
  assert.equal(metricMatches(queueDepth, "lambda"), false)
})

test("the alarms on one metric, whatever the order of its dimensions", () => {
  const twoDimensions: Metric = {
    namespace: "App",
    name: "Latency",
    dimensions: [
      { name: "Service", value: "shop" },
      { name: "Host", value: "web-1" },
    ],
  }
  const reordered: Metric = {
    ...twoDimensions,
    dimensions: [...twoDimensions.dimensions].reverse(),
  }
  const onLatency = alarm("latency", "OK", reordered)
  assert.deepEqual(
    alarmsOnMetric([...alarms, onLatency], twoDimensions).map((a) => a.name),
    ["latency"],
  )
  assert.deepEqual(
    alarmsOnMetric(alarms, { ...queueDepth, dimensions: [] }).map((a) => a.name),
    [],
  )
})

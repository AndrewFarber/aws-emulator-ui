// CloudWatch Logs' outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  toFoundLogEventPage,
  toLogEvent,
  toLogEventPage,
  toLogGroup,
  toLogStream,
} from "../src/api/cloudwatchlogs/map.ts"
import type { CloudWatchLogs, Jsonified } from "../src/api/sdk.ts"

test("a log group's ARN is its own, not the one ending in :*", () => {
  const group: Jsonified<CloudWatchLogs.LogGroup> = {
    logGroupName: "/aws/lambda/orders",
    creationTime: 1765965600000,
    retentionInDays: 14,
    storedBytes: 2048,
    arn: "arn:aws:logs:us-east-1:000000000000:log-group:/aws/lambda/orders:*",
    logGroupArn: "arn:aws:logs:us-east-1:000000000000:log-group:/aws/lambda/orders",
    deletionProtectionEnabled: true,
  }
  assert.deepEqual(toLogGroup(group), {
    name: "/aws/lambda/orders",
    arn: "arn:aws:logs:us-east-1:000000000000:log-group:/aws/lambda/orders",
    retentionDays: 14,
    storedBytes: 2048,
    created: 1765965600000,
    deletionProtection: true,
  })
})

test("a log group without logGroupArn or retention", () => {
  const group = toLogGroup({ logGroupName: "app", arn: "arn:aws:logs:x:log-group:app:*" })
  assert.deepEqual(group, {
    name: "app",
    arn: "arn:aws:logs:x:log-group:app:*",
    retentionDays: undefined,
    storedBytes: 0,
    created: 0,
    deletionProtection: false,
  })
})

test("a stream with no events has no last event", () => {
  const stream: Jsonified<CloudWatchLogs.LogStream> = {
    logStreamName: "2026/12/17/[$LATEST]abc",
    creationTime: 1765965600000,
    lastEventTimestamp: 1765965660000,
  }
  assert.deepEqual(toLogStream(stream), {
    name: "2026/12/17/[$LATEST]abc",
    created: 1765965600000,
    lastEvent: 1765965660000,
  })
  assert.deepEqual(toLogStream({}), { name: "", created: 0, lastEvent: undefined })
})

test("an event keeps its times and message", () => {
  const event: Jsonified<CloudWatchLogs.OutputLogEvent> = {
    timestamp: 1765965600000,
    message: "START RequestId: 1",
    ingestionTime: 1765965600123,
  }
  assert.deepEqual(toLogEvent(event), {
    timestamp: 1765965600000,
    ingested: 1765965600123,
    message: "START RequestId: 1",
  })
})

test("a page of events carries its tokens either side", () => {
  const output: Jsonified<CloudWatchLogs.GetLogEventsResponse> = {
    events: [{ timestamp: 1, ingestionTime: 2, message: "hello" }],
    nextForwardToken: "f/0001",
    nextBackwardToken: "b/0001",
  }
  assert.deepEqual(toLogEventPage(output), {
    events: [{ timestamp: 1, ingested: 2, message: "hello" }],
    backwardToken: "b/0001",
    forwardToken: "f/0001",
  })
  assert.deepEqual(toLogEventPage({}), { events: [], backwardToken: "", forwardToken: "" })
})

test("a search's events name their stream and ID", () => {
  const output: Jsonified<CloudWatchLogs.FilterLogEventsResponse> = {
    events: [
      {
        logStreamName: "web-1",
        timestamp: 1765965600000,
        message: "ERROR boom",
        ingestionTime: 1765965600050,
        eventId: "37291234567890",
      },
    ],
    nextToken: "page-2",
  }
  assert.deepEqual(toFoundLogEventPage(output), {
    events: [
      {
        timestamp: 1765965600000,
        ingested: 1765965600050,
        message: "ERROR boom",
        id: "37291234567890",
        stream: "web-1",
      },
    ],
    nextToken: "page-2",
  })
  assert.deepEqual(toFoundLogEventPage({}), { events: [], nextToken: undefined })
})

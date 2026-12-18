// EventBridge's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  targetId,
  toEventBus,
  toPutEventsResult,
  toRule,
  toRuleTarget,
} from "../src/api/eventbridge/map.ts"
import type { EventBridge, Jsonified } from "../src/api/sdk.ts"

test("a target ID is the resource's name, made safe and short enough", () => {
  assert.equal(targetId("arn:aws:sqs:us-east-1:000000000000:orders"), "orders")
  assert.equal(targetId("arn:aws:lambda:us-east-1:000000000000:function:handle"), "handle")
  assert.equal(targetId("arn:aws:logs:us-east-1:000000000000:log-group:/aws/x"), "x")
  assert.equal(targetId("arn:aws:sns:us-east-1:000000000000:a b+c"), "a-b-c")
  assert.equal(targetId(`arn:aws:sqs:us-east-1:000000000000:${"q".repeat(80)}`).length, 64)
  assert.equal(targetId("arn:aws:sqs:us-east-1:000000000000:"), "target")
})

test("a bus keeps its name, ARN and description", () => {
  const bus: Jsonified<EventBridge.EventBus> = {
    Name: "orders",
    Arn: "arn:aws:events:us-east-1:000000000000:event-bus/orders",
    Description: "Order events",
    CreationTime: "2026-12-17T10:00:00.000Z",
  }
  assert.deepEqual(toEventBus(bus), {
    name: "orders",
    arn: "arn:aws:events:us-east-1:000000000000:event-bus/orders",
    description: "Order events",
  })
  assert.deepEqual(toEventBus({}), { name: "", arn: "", description: "" })
})

test("a rule is enabled only in state ENABLED, with its pattern", () => {
  const rule: Jsonified<EventBridge.Rule> = {
    Name: "new-orders",
    Arn: "arn:aws:events:us-east-1:000000000000:rule/orders/new-orders",
    EventPattern: '{"source":["shop"]}',
    State: "ENABLED",
    Description: "New orders",
    EventBusName: "orders",
  }
  assert.deepEqual(toRule(rule), {
    name: "new-orders",
    arn: "arn:aws:events:us-east-1:000000000000:rule/orders/new-orders",
    description: "New orders",
    enabled: true,
    eventPattern: '{"source":["shop"]}',
    scheduleExpression: undefined,
  })
})

test("a scheduled, disabled rule missing its description", () => {
  const rule = toRule({ Name: "nightly", State: "DISABLED", ScheduleExpression: "rate(1 day)" })
  assert.deepEqual(rule, {
    name: "nightly",
    arn: "",
    description: "",
    enabled: false,
    eventPattern: undefined,
    scheduleExpression: "rate(1 day)",
  })
})

test("a target keeps its ID and ARN", () => {
  const target: Jsonified<EventBridge.Target> = {
    Id: "orders",
    Arn: "arn:aws:sqs:us-east-1:000000000000:orders",
  }
  assert.deepEqual(toRuleTarget(target), {
    id: "orders",
    arn: "arn:aws:sqs:us-east-1:000000000000:orders",
  })
})

test("PutEvents' outcome lists each event's ID or error", () => {
  const output: Jsonified<EventBridge.PutEventsResponse> = {
    FailedEntryCount: 1,
    Entries: [
      { EventId: "11710aed-b79e-4468-a20b-bb3c0c3b4860" },
      { ErrorCode: "InternalFailure", ErrorMessage: "Try again" },
    ],
  }
  assert.deepEqual(toPutEventsResult(output), {
    failedCount: 1,
    entries: [
      {
        eventId: "11710aed-b79e-4468-a20b-bb3c0c3b4860",
        errorCode: undefined,
        errorMessage: undefined,
      },
      { eventId: undefined, errorCode: "InternalFailure", errorMessage: "Try again" },
    ],
  })
  assert.deepEqual(toPutEventsResult({}), { failedCount: 0, entries: [] })
})

// Events as the EventBridge console builds, tests and describes them.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  archiveArn,
  deliveryOf,
  envelope,
  eventTemplates,
  inputOf,
} from "../src/features/eventbridge/events.ts"

test("the envelope a rule's pattern sees, with every field TestEventPattern needs", () => {
  const event = envelope(
    { source: "my.app", detailType: "Order placed", detail: '{"total": 42}' },
    { account: "000000000000", region: "us-east-1" },
    "abc",
    new Date("2026-12-19T20:06:13.512Z"),
  )
  assert.deepEqual(event, {
    version: "0",
    id: "abc",
    "detail-type": "Order placed",
    source: "my.app",
    account: "000000000000",
    time: "2026-12-19T20:06:13Z",
    region: "us-east-1",
    resources: [],
    detail: { total: 42 },
  })
})

test("every template's detail is a JSON object", () => {
  for (const template of eventTemplates) {
    const detail: unknown = JSON.parse(template.event.detail)
    assert.equal(typeof detail, "object", template.name)
  }
})

test("a target's input and delivery, in words", () => {
  assert.equal(inputOf({}), "the whole event")
  assert.equal(inputOf({ inputPath: "$.detail" }), "part: $.detail")
  assert.equal(inputOf({ input: '{"a":1}' }), 'constant: {"a":1}')
  assert.equal(
    inputOf({ inputTransformer: { paths: { o: "$.detail.order" }, template: '{"order": <o>}' } }),
    'transformed: {"order": <o>}',
  )
  assert.equal(deliveryOf({}), undefined)
  assert.equal(
    deliveryOf({
      maxAttempts: 2,
      deadLetterArn: "arn:aws:sqs:us-east-1:000000000000:orders-dlq",
    }),
    "2 retries, then to orders-dlq",
  )
})

test("an archive's ARN comes from its bus's", () => {
  assert.equal(
    archiveArn("arn:aws:events:us-east-1:000000000000:event-bus/default", "orders"),
    "arn:aws:events:us-east-1:000000000000:archive/orders",
  )
})

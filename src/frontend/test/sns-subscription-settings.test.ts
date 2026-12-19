// A subscription's settings as the SNS console edits them.

import assert from "node:assert/strict"
import { test } from "node:test"

import { subscriptionSettings } from "../src/api/sns/map.ts"
import {
  filterPolicyProblem,
  formattedPolicy,
  redrivePolicy,
} from "../src/features/sns/subscription-settings.ts"

test("a filter policy is an object of lists, as SNS refuses otherwise", () => {
  assert.equal(filterPolicyProblem(""), undefined)
  assert.equal(filterPolicyProblem('{"kind": ["paid"], "order": {"status": ["new"]}}'), undefined)
  assert.equal(
    filterPolicyProblem('{"kind": "paid"}'),
    '"kind" needs a list of values, as ["paid"].',
  )
  assert.equal(filterPolicyProblem("[1]"), "A filter policy is a JSON object.")
  assert.equal(filterPolicyProblem("{"), "Not valid JSON.")
})

test("policies are formatted for reading", () => {
  assert.equal(formattedPolicy('{"a":["b"]}'), '{\n  "a": [\n    "b"\n  ]\n}')
  assert.equal(formattedPolicy("not json"), "not json")
})

test("a dead-letter queue is a RedrivePolicy, and none removes it", () => {
  assert.equal(
    redrivePolicy("arn:aws:sqs:us-east-1:000000000000:dlq"),
    '{"deadLetterTargetArn":"arn:aws:sqs:us-east-1:000000000000:dlq"}',
  )
  assert.equal(redrivePolicy(undefined), "")
})

test("a subscription's attributes become its settings", () => {
  assert.deepEqual(
    subscriptionSettings({
      FilterPolicy: '{"kind":["paid"]}',
      FilterPolicyScope: "MessageBody",
      RawMessageDelivery: "true",
      RedrivePolicy: '{"deadLetterTargetArn":"arn:aws:sqs:us-east-1:000000000000:dlq"}',
    }),
    {
      filterPolicy: '{"kind":["paid"]}',
      filterPolicyScope: "MessageBody",
      rawMessageDelivery: true,
      deadLetterArn: "arn:aws:sqs:us-east-1:000000000000:dlq",
    },
  )
  assert.deepEqual(subscriptionSettings({ RedrivePolicy: "{bad" }), {
    filterPolicy: undefined,
    filterPolicyScope: "MessageAttributes",
    rawMessageDelivery: false,
    deadLetterArn: undefined,
  })
})

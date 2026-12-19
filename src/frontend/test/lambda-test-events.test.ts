// Test events and the REPORT line (features/lambda/test-events.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { eventTemplates, readReport } from "../src/features/lambda/test-events.ts"

test("every template is JSON, and the SQS one points at the place given", () => {
  const place = { region: "eu-west-1", account: "123456789012" }
  for (const template of eventTemplates) JSON.parse(template.event(place))
  const sqs = JSON.parse(eventTemplates.find((t) => t.id === "sqs")?.event(place) ?? "{}")
  assert.equal(sqs.Records[0].eventSourceARN, "arn:aws:sqs:eu-west-1:123456789012:my-queue")
})

test("the REPORT line, with and without a cold start (as the release writes it)", () => {
  const warm =
    "START RequestId: ec07 Version: $LATEST\nEND RequestId: ec07\n" +
    "REPORT RequestId: ec07\tDuration: 13.11 ms\tBilled Duration: 14 ms\tMemory Size: 256 MB\tMax Memory Used: 1 MB\t\n"
  assert.deepEqual(readReport(warm), {
    durationMs: 13.11,
    billedMs: 14,
    memoryMb: 256,
    maxMemoryMb: 1,
  })
  const cold =
    "REPORT RequestId: 509c\tDuration: 25.21 ms\tBilled Duration: 26 ms\tMemory Size: 128 MB\tMax Memory Used: 1 MB\tInit Duration: 20.61 ms\t"
  assert.equal(readReport(cold)?.initMs, 20.61)
  assert.equal(readReport("no report here"), undefined)
})

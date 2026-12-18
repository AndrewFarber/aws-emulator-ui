// SQS's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, SQS } from "../src/api/sdk.ts"
import { message, queueDetails, queueName } from "../src/api/sqs/map.ts"

test("a queue's name is the last part of its URL", () => {
  assert.equal(queueName("http://127.0.0.1:4566/000000000000/orders.fifo"), "orders.fifo")
})

test("a queue's details come from its attributes, numbers as numbers", () => {
  const details = queueDetails({
    QueueArn: "arn:aws:sqs:us-east-1:000000000000:orders.fifo",
    FifoQueue: "true",
    ApproximateNumberOfMessages: "3",
    ApproximateNumberOfMessagesNotVisible: "1",
    ApproximateNumberOfMessagesDelayed: "2",
    VisibilityTimeout: "30",
    MessageRetentionPeriod: "345600",
  })
  assert.deepEqual(details, {
    arn: "arn:aws:sqs:us-east-1:000000000000:orders.fifo",
    fifo: true,
    available: 3,
    inFlight: 1,
    delayed: 2,
    visibilityTimeout: 30,
    retentionSeconds: 345600,
  })
})

test("a standard queue missing attributes counts zero", () => {
  const details = queueDetails({})
  assert.deepEqual(details, {
    arn: "",
    fifo: false,
    available: 0,
    inFlight: 0,
    delayed: 0,
    visibilityTimeout: 0,
    retentionSeconds: 0,
  })
})

test("a message keeps its attributes; one without a string value shows its data type", () => {
  const received: Jsonified<SQS.Message> = {
    MessageId: "5fea7756-0ea4-451a-a703-a558b933e274",
    ReceiptHandle: "MbZj6wDWli+JvwwJaBV+3dcjk2YW2vA3+STFFljTM8tJJg6HRG6PYSasuWXPJB+Cw",
    Body: "hello",
    Attributes: { SentTimestamp: "1765990000000" },
    MessageAttributes: {
      color: { DataType: "String", StringValue: "blue" },
      photo: { DataType: "Binary", BinaryValue: "aGVsbG8=" },
    },
  }
  assert.deepEqual(message(received), {
    id: "5fea7756-0ea4-451a-a703-a558b933e274",
    body: "hello",
    receiptHandle: "MbZj6wDWli+JvwwJaBV+3dcjk2YW2vA3+STFFljTM8tJJg6HRG6PYSasuWXPJB+Cw",
    attributes: { SentTimestamp: "1765990000000" },
    messageAttributes: { color: "blue", photo: "(Binary)" },
  })
})

test("a message missing every optional member maps to empty values", () => {
  assert.deepEqual(message({}), {
    id: "",
    body: "",
    receiptHandle: "",
    attributes: {},
    messageAttributes: {},
  })
})

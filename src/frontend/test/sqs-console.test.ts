// The SQS console's plain logic: queue settings and messages read from
// SQS's outputs, what the forms send, the queue list and the queue's tabs.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, SQS } from "../src/api/sdk.ts"
import type { Subscription } from "../src/api/sns/client.ts"
import {
  deadLetter,
  indentedJson,
  jsonBody,
  moveTask,
  moveTaskIsActive,
  queueSettings,
  queueSubscriptions,
  queueTrigger,
  receivedMessage,
} from "../src/api/sqs/map.ts"
import {
  type AttributeRow,
  attributeRowsProblem,
  batchFailures,
  copiesProblem,
  copyEntries,
  messageAttributes,
  needsDeduplicationId,
  sendInput,
} from "../src/api/sqs/send.ts"
import {
  changedAttributes,
  createAttributes,
  newQueueSettings,
  redrivePolicy,
  type SettingsForm,
  settingsForm,
  settingsProblems,
  tagChanges,
  tagPairs,
} from "../src/api/sqs/settings.ts"
import { durationLabel } from "../src/features/sqs/labels.ts"
import {
  countsPollLimit,
  deadLetterSources,
  filterQueues,
  pollsCounts,
} from "../src/features/sqs/queue-list.ts"
import { queueSearch } from "../src/features/sqs/queue-tabs.ts"
import { arnName } from "../src/lib/arn.ts"
import { sizeLabel } from "../src/lib/format.ts"

const queueArn = "arn:aws:sqs:us-east-1:000000000000:orders"
const dlqArn = "arn:aws:sqs:us-east-1:000000000000:orders-dlq"
const url = "http://127.0.0.1:4566/000000000000/orders"

test("a queue's name comes from its ARN too", () => {
  assert.equal(arnName(dlqArn), "orders-dlq")
})

test("a redrive policy names the dead-letter queue; maxReceiveCount may be text", () => {
  assert.deepEqual(deadLetter(`{"deadLetterTargetArn":"${dlqArn}","maxReceiveCount":"3"}`), {
    arn: dlqArn,
    name: "orders-dlq",
    maxReceiveCount: 3,
  })
  const numeric = JSON.stringify({ deadLetterTargetArn: dlqArn, maxReceiveCount: 5 })
  assert.deepEqual(deadLetter(numeric), { arn: dlqArn, name: "orders-dlq", maxReceiveCount: 5 })
})

test("no redrive policy, or one that doesn't parse, is no dead-letter queue", () => {
  assert.equal(deadLetter(undefined), undefined)
  assert.equal(deadLetter(""), undefined)
  assert.equal(deadLetter("{not json"), undefined)
  assert.equal(deadLetter('{"maxReceiveCount":3}'), undefined)
})

test("a queue's settings come from its attributes: numbers, switches, JSON indented, times", () => {
  const settings = queueSettings({
    QueueArn: queueArn,
    FifoQueue: "true",
    ContentBasedDeduplication: "true",
    VisibilityTimeout: "45",
    MessageRetentionPeriod: "86400",
    DelaySeconds: "5",
    MaximumMessageSize: "1048576",
    ReceiveMessageWaitTimeSeconds: "20",
    RedrivePolicy: `{"deadLetterTargetArn":"${dlqArn}","maxReceiveCount":3}`,
    Policy: '{"Version":"2012-10-17"}',
    SqsManagedSseEnabled: "true",
    DeduplicationScope: "queue",
    FifoThroughputLimit: "perQueue",
    CreatedTimestamp: "1765990000",
    LastModifiedTimestamp: "1765990060",
  })
  assert.deepEqual(settings, {
    arn: queueArn,
    fifo: true,
    contentBasedDeduplication: true,
    visibilityTimeout: 45,
    retentionSeconds: 86_400,
    delaySeconds: 5,
    maximumMessageSize: 1_048_576,
    receiveWaitSeconds: 20,
    deadLetter: { arn: dlqArn, name: "orders-dlq", maxReceiveCount: 3 },
    redriveAllowPolicy: undefined,
    policy: '{\n  "Version": "2012-10-17"\n}',
    sqsManagedSse: true,
    kmsKeyId: undefined,
    kmsDataKeyReuseSeconds: undefined,
    deduplicationScope: "queue",
    fifoThroughputLimit: "perQueue",
    created: "2025-12-17T16:46:40.000Z",
    modified: "2025-12-17T16:47:40.000Z",
  })
})

test("a body that is a JSON object or array is indented; any other body isn't", () => {
  assert.equal(jsonBody('{"order":1}'), '{\n  "order": 1\n}')
  assert.equal(jsonBody(" [1]"), "[\n  1\n]")
  assert.equal(jsonBody("42"), undefined)
  assert.equal(jsonBody("hello"), undefined)
  assert.equal(jsonBody("{broken"), undefined)
  assert.equal(indentedJson("not json"), "not json")
})

test("a received message reads its system attributes and types its message attributes", () => {
  const received: Jsonified<SQS.Message> = {
    MessageId: "m-1",
    ReceiptHandle: "handle-1",
    Body: "héllo",
    Attributes: {
      SentTimestamp: "1765990000000",
      ApproximateFirstReceiveTimestamp: "1765990001000",
      ApproximateReceiveCount: "2",
      MessageGroupId: "g",
      MessageDeduplicationId: "d",
      SequenceNumber: "18849",
      DeadLetterQueueSourceArn: queueArn,
    },
    MessageAttributes: {
      source: { DataType: "String", StringValue: "checkout" },
      count: { DataType: "Number", StringValue: "7" },
      photo: { DataType: "Binary", BinaryValue: "aGVsbG8=" },
    },
  }
  const m = receivedMessage(received)
  assert.equal(m.id, "m-1")
  assert.equal(m.size, 6, "the body's size is in UTF-8 bytes")
  assert.equal(m.sentAt, "2025-12-17T16:46:40.000Z")
  assert.equal(m.firstReceivedAt, "2025-12-17T16:46:41.000Z")
  assert.equal(m.receiveCount, 2)
  assert.equal(m.groupId, "g")
  assert.equal(m.deduplicationId, "d")
  assert.equal(m.sequenceNumber, "18849")
  assert.equal(m.deadLetterSourceArn, queueArn)
  assert.deepEqual(m.typedAttributes, [
    { name: "count", dataType: "Number", value: "7" },
    { name: "photo", dataType: "Binary", value: "aGVsbG8=" },
    { name: "source", dataType: "String", value: "checkout" },
  ])
  assert.deepEqual(m.sendableAttributes, received.MessageAttributes)
})

test("a received message missing every optional member has no times and no receives", () => {
  const m = receivedMessage({})
  assert.equal(m.size, 0)
  assert.equal(m.sentAt, undefined)
  assert.equal(m.receiveCount, 0)
  assert.deepEqual(m.typedAttributes, [])
})

test("a message move task reads its counts and start; RUNNING and CANCELLING are active", () => {
  const task = moveTask({
    TaskHandle: "h",
    Status: "RUNNING",
    SourceArn: dlqArn,
    ApproximateNumberOfMessagesMoved: 3,
    ApproximateNumberOfMessagesToMove: 7,
    StartedTimestamp: 1765990000000,
  })
  assert.deepEqual(task, {
    handle: "h",
    status: "RUNNING",
    sourceArn: dlqArn,
    destinationArn: undefined,
    maxPerSecond: undefined,
    moved: 3,
    toMove: 7,
    failureReason: undefined,
    startedAt: "2025-12-17T16:46:40.000Z",
  })
  assert.equal(moveTaskIsActive(task), true)
  assert.equal(moveTaskIsActive({ ...task, status: "CANCELLING" }), true)
  assert.equal(moveTaskIsActive({ ...task, status: "COMPLETED" }), false)
  assert.equal(moveTaskIsActive(undefined), false)
})

test("a trigger names its function; subscriptions are the sqs ones ending at the queue", () => {
  assert.deepEqual(
    queueTrigger({
      UUID: "u",
      FunctionArn: "arn:aws:lambda:us-east-1:000000000000:function:worker",
      State: "Enabled",
      BatchSize: 10,
    }),
    { uuid: "u", functionName: "worker", state: "Enabled", batchSize: 10 },
  )
  // A mapping on an alias names the function, not the alias.
  assert.equal(
    queueTrigger({ FunctionArn: "arn:aws:lambda:us-east-1:000000000000:function:worker:live" })
      .functionName,
    "worker",
  )
  const subscriptions: Subscription[] = [
    {
      arn: "s1",
      protocol: "sqs",
      endpoint: queueArn,
      topicArn: "arn:aws:sns:us-east-1:000000000000:orders-topic",
    },
    { arn: "s2", protocol: "sqs", endpoint: dlqArn, topicArn: "t" },
    { arn: "s3", protocol: "email", endpoint: queueArn, topicArn: "t" },
  ]
  assert.deepEqual(queueSubscriptions(subscriptions, queueArn), [
    { arn: "s1", topicName: "orders-topic" },
  ])
})

const row = (name: string, dataType: AttributeRow["dataType"], value: string) => ({
  name,
  dataType,
  value,
})

test("message attributes need distinct, valid names and values of their type", () => {
  assert.equal(attributeRowsProblem([]), undefined)
  assert.equal(
    attributeRowsProblem([row("source", "String", "a"), row("n", "Number", "-1.5e3")]),
    undefined,
  )
  assert.match(attributeRowsProblem([row(" ", "String", "a")]) ?? "", /needs a name/)
  assert.match(
    attributeRowsProblem([row("a", "String", "x"), row("a", "String", "y")]) ?? "",
    /must differ/,
  )
  assert.match(attributeRowsProblem([row("a b", "String", "x")]) ?? "", /isn't a valid name/)
  assert.match(attributeRowsProblem([row("a..b", "String", "x")]) ?? "", /two periods/)
  assert.match(attributeRowsProblem([row("AWS.trace", "String", "x")]) ?? "", /keeps for itself/)
  assert.match(attributeRowsProblem([row("a", "String", "")]) ?? "", /needs a value/)
  assert.match(attributeRowsProblem([row("n", "Number", "seven")]) ?? "", /must be a number/)
  assert.match(attributeRowsProblem([row("b", "Binary", "not base64!")]) ?? "", /base64/)
  const eleven = Array.from({ length: 11 }, (_, i) => row(`a${i}`, "String", "x"))
  assert.match(attributeRowsProblem(eleven) ?? "", /at most 10/)
})

test("message attributes go as SendMessage takes them: Binary as BinaryValue", () => {
  assert.deepEqual(
    messageAttributes([row(" source ", "String", "checkout"), row("photo", "Binary", "aGk=")]),
    {
      source: { DataType: "String", StringValue: "checkout" },
      photo: { DataType: "Binary", BinaryValue: "aGk=" },
    },
  )
})

test("only a FIFO queue without content-based deduplication needs a deduplication ID", () => {
  assert.equal(needsDeduplicationId(true, false), true)
  assert.equal(needsDeduplicationId(true, true), false)
  assert.equal(needsDeduplicationId(false, false), false)
})

test("a send leaves out what's empty", () => {
  assert.deepEqual(sendInput(url, { body: "hi", attributes: {} }), {
    QueueUrl: url,
    MessageBody: "hi",
  })
  assert.deepEqual(
    sendInput(url, { body: "hi", groupId: "g", deduplicationId: "d", delaySeconds: 0 }),
    { QueueUrl: url, MessageBody: "hi", MessageGroupId: "g", MessageDeduplicationId: "d" },
  )
})

test("copies go 10 to a batch, each FIFO copy with a deduplication ID of its own", () => {
  let next = 0
  const newId = () => `id-${++next}`
  const standard = copyEntries({ body: "hi" }, 12, newId)
  assert.deepEqual(
    standard.map((batch) => batch.length),
    [10, 2],
  )
  assert.deepEqual(standard[1], [
    { Id: "0", MessageBody: "hi" },
    { Id: "1", MessageBody: "hi" },
  ])
  assert.equal(next, 0, "a standard queue's copies need no IDs")
  const typed = copyEntries({ body: "hi", groupId: "g", deduplicationId: "order" }, 2, newId)
  assert.deepEqual(
    typed[0]?.map((entry) => entry.MessageDeduplicationId),
    ["order-1", "order-2"],
  )
  const generated = copyEntries({ body: "hi", groupId: "g" }, 2, newId)
  assert.deepEqual(
    generated[0]?.map((entry) => entry.MessageDeduplicationId),
    ["id-1", "id-2"],
  )
})

test("copies are 1 to 100", () => {
  assert.equal(copiesProblem("1"), undefined)
  assert.equal(copiesProblem("100"), undefined)
  assert.match(copiesProblem("0") ?? "", /1 to 100/)
  assert.match(copiesProblem("101") ?? "", /1 to 100/)
  assert.match(copiesProblem("2.5") ?? "", /1 to 100/)
})

test("a batch's failures read as their code and message", () => {
  assert.deepEqual(
    batchFailures([
      { Failed: [{ Id: "0", SenderFault: true, Code: "InvalidParameterValue", Message: "bad" }] },
      { Failed: [{ Id: "1", SenderFault: false, Code: "InternalError" }] },
      {},
    ]),
    ["InvalidParameterValue: bad", "InternalError"],
  )
})

const saved: SettingsForm = {
  visibilityTimeout: "30",
  retentionSeconds: "345600",
  delaySeconds: "0",
  maximumMessageSize: "1048576",
  receiveWaitSeconds: "0",
  contentBasedDeduplication: false,
  deadLetterQueue: "",
  maxReceiveCount: "10",
  policy: "",
  redriveAllowPolicy: "",
}

test("Edit settings starts from the queue's settings", () => {
  const form = settingsForm(
    queueSettings({
      VisibilityTimeout: "30",
      MessageRetentionPeriod: "345600",
      DelaySeconds: "0",
      MaximumMessageSize: "1048576",
      ReceiveMessageWaitTimeSeconds: "0",
      RedrivePolicy: `{"deadLetterTargetArn":"${dlqArn}","maxReceiveCount":3}`,
    }),
  )
  assert.deepEqual(form, { ...saved, deadLetterQueue: "orders-dlq", maxReceiveCount: "3" })
})

test("settings must be whole numbers in range, and JSON must parse", () => {
  assert.deepEqual(settingsProblems(newQueueSettings), {})
  const problems = settingsProblems({
    ...newQueueSettings,
    visibilityTimeout: "43201",
    retentionSeconds: "59",
    delaySeconds: "1.5",
    deadLetterQueue: "orders-dlq",
    maxReceiveCount: "0",
    policy: "{",
  })
  assert.deepEqual(Object.keys(problems).sort(), [
    "delaySeconds",
    "maxReceiveCount",
    "policy",
    "retentionSeconds",
    "visibilityTimeout",
  ])
  assert.match(problems.visibilityTimeout ?? "", /0 to 43,200 seconds/)
})

test("on Edit settings, a number left as the queue has it is never wrong", () => {
  const odd = { ...saved, maximumMessageSize: "0" }
  assert.deepEqual(settingsProblems(odd, odd), {})
  assert.deepEqual(Object.keys(settingsProblems(odd)), ["maximumMessageSize"])
})

test("a new queue sends only what was typed, FIFO and its dead-letter queue", () => {
  assert.deepEqual(createAttributes(newQueueSettings, false, undefined), {})
  const form = {
    ...newQueueSettings,
    visibilityTimeout: " 60 ",
    contentBasedDeduplication: true,
    deadLetterQueue: "orders-dlq",
    maxReceiveCount: "3",
  }
  assert.deepEqual(createAttributes(form, true, dlqArn), {
    FifoQueue: "true",
    ContentBasedDeduplication: "true",
    VisibilityTimeout: "60",
    RedrivePolicy: redrivePolicy(dlqArn, "3"),
  })
  assert.equal(
    redrivePolicy(dlqArn, "3"),
    `{"deadLetterTargetArn":"${dlqArn}","maxReceiveCount":3}`,
  )
  assert.equal(
    createAttributes(form, false, dlqArn).ContentBasedDeduplication,
    undefined,
    "content-based deduplication is FIFO only",
  )
})

test("Edit settings sends only what changed", () => {
  assert.deepEqual(changedAttributes(saved, saved, false, undefined), {})
  const sameNumber = { ...saved, visibilityTimeout: "030" }
  assert.deepEqual(changedAttributes(saved, sameNumber, false, undefined), {})
  const next = { ...saved, visibilityTimeout: "45", policy: '{"a": 1}' }
  assert.deepEqual(changedAttributes(saved, next, false, undefined), {
    VisibilityTimeout: "45",
    Policy: '{"a":1}',
  })
})

test("Edit settings sets, changes and removes the dead-letter queue", () => {
  const withDlq = { ...saved, deadLetterQueue: "orders-dlq", maxReceiveCount: "3" }
  assert.deepEqual(changedAttributes(saved, withDlq, false, dlqArn), {
    RedrivePolicy: redrivePolicy(dlqArn, "3"),
  })
  const moreReceives = { ...withDlq, maxReceiveCount: "5" }
  assert.deepEqual(changedAttributes(withDlq, moreReceives, false, dlqArn), {
    RedrivePolicy: redrivePolicy(dlqArn, "5"),
  })
  assert.deepEqual(changedAttributes(withDlq, saved, false, undefined), { RedrivePolicy: "" })
  assert.deepEqual(
    changedAttributes({ ...withDlq, policy: '{"a":1}' }, withDlq, false, undefined),
    { Policy: "" },
    "an emptied policy is removed",
  )
})

test("tags: new and changed ones are set, removed ones untagged", () => {
  const before = tagPairs({ team: "a", env: "dev" })
  assert.deepEqual(before, [
    { key: "env", value: "dev" },
    { key: "team", value: "a" },
  ])
  assert.deepEqual(
    tagChanges(before, [
      { key: "env", value: "prod" },
      { key: " owner ", value: "me" },
    ]),
    { set: { env: "prod", owner: "me" }, remove: ["team"] },
  )
  assert.deepEqual(tagChanges(before, before), { set: {}, remove: [] })
})

test("the list polls counts for up to 50 queues, and loads them on demand above that", () => {
  assert.equal(countsPollLimit, 50)
  assert.equal(pollsCounts(50), true)
  assert.equal(pollsCounts(51), false)
})

test("the filter keeps queues whose names contain it, in any case", () => {
  const queues = [{ name: "Orders" }, { name: "orders-dlq" }, { name: "emails" }]
  assert.deepEqual(filterQueues(queues, " ORD "), [{ name: "Orders" }, { name: "orders-dlq" }])
  assert.deepEqual(filterQueues(queues, ""), queues)
})

test("a dead-letter queue's sources come from the other queues' redrive policies", () => {
  const dlq = { arn: dlqArn, name: "orders-dlq", maxReceiveCount: 3 }
  const sources = deadLetterSources([
    { name: "orders", settings: { deadLetter: dlq } },
    { name: "payments", settings: { deadLetter: dlq } },
    { name: "orders-dlq", settings: {} },
    { name: "loading" },
  ])
  assert.deepEqual([...sources], [[dlqArn, ["orders", "payments"]]])
})

test("the tab is in the URL unless it's Messages; anything else means Messages", () => {
  assert.deepEqual(queueSearch({ tab: "settings" }), { tab: "settings" })
  assert.deepEqual(queueSearch({ tab: "dead-letter" }), { tab: "dead-letter" })
  assert.deepEqual(queueSearch({ tab: "messages" }), {})
  assert.deepEqual(queueSearch({ tab: "nope" }), {})
  assert.deepEqual(queueSearch({}), {})
})

test("durations in the largest whole unit, sizes in KiB when whole", () => {
  assert.equal(durationLabel(30), "30 s")
  assert.equal(durationLabel(300), "5 min")
  assert.equal(durationLabel(7_200), "2 h")
  assert.equal(durationLabel(86_400), "1 day")
  assert.equal(durationLabel(345_600), "4 days")
  assert.equal(durationLabel(90), "90 s")
  assert.equal(durationLabel(0), "0 s")
  assert.equal(sizeLabel(1_048_576), "1024 KiB")
  assert.equal(sizeLabel(262_144), "256 KiB")
  assert.equal(sizeLabel(1_000), "1000 bytes")
  assert.equal(sizeLabel(1), "1 byte")
})

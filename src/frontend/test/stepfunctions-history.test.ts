// An execution's history read as steps, from events as release 1.0.1296
// recorded them (trimmed): a Parallel whose two Tasks interleave, a retry
// then a Catch, and a callback waiting on its task token.

import assert from "node:assert/strict"
import { test } from "node:test"

import { outline, taskResources } from "../src/api/stepfunctions/definition.ts"
import {
  durationLabel,
  executionSteps,
  type HistoryEvent,
  tokenIn,
} from "../src/api/stepfunctions/history.ts"

const queue = "https://127.0.0.1:4566/000000000000/rec-q"
const definition = JSON.stringify({
  StartAt: "Prepare",
  States: {
    Prepare: { Type: "Pass", Next: "Both" },
    Both: {
      Type: "Parallel",
      Branches: [
        {
          StartAt: "Lookup",
          States: {
            Lookup: {
              Type: "Task",
              Resource: "arn:aws:states:::dynamodb:getItem",
              Catch: [{ ErrorEquals: ["States.ALL"], Next: "Fallback" }],
              End: true,
            },
            Fallback: { Type: "Pass", End: true },
          },
        },
        {
          StartAt: "Notify",
          States: {
            Notify: { Type: "Task", Resource: "arn:aws:states:::sqs:sendMessage", End: true },
          },
        },
      ],
      Next: "Approve",
    },
    Approve: {
      Type: "Task",
      Resource: "arn:aws:states:::sqs:sendMessage.waitForTaskToken",
      Parameters: { QueueUrl: queue, MessageBody: { "TaskToken.$": "$$.Task.Token" } },
      Next: "Done",
    },
    Done: { Type: "Succeed" },
  },
})

const token = "7b2a1c9e4f6d8a0b3c5e7f9a1b2c4d6e"
/** An event at a time derived from its ID, as the release numbers them. */
const event = (e: Omit<HistoryEvent, "timestamp"> & { id: number }): HistoryEvent => ({
  timestamp: `2026-12-19T15:45:49.${String(e.id).padStart(3, "0")}Z`,
  ...e,
})
const entered = (id: number, type: string, name: string) =>
  event({
    id,
    type: `${type}StateEntered` as HistoryEvent["type"],
    stateEnteredEventDetails: { name, input: '{"order":"o1"}' },
  })
const exited = (id: number, type: string, name: string, output = "{}") =>
  event({
    id,
    type: `${type}StateExited` as HistoryEvent["type"],
    stateExitedEventDetails: { name, output },
  })
const task = (id: number, type: string, resourceType: string, resource: string, extra = {}) =>
  event({
    id,
    type: type as HistoryEvent["type"],
    [`${type[0].toLowerCase()}${type.slice(1)}EventDetails`]: { resourceType, resource, ...extra },
  })

const waiting: HistoryEvent[] = [
  event({ id: 1, type: "ExecutionStarted" }),
  entered(2, "Pass", "Prepare"),
  exited(3, "Pass", "Prepare"),
  entered(4, "Parallel", "Both"),
  event({ id: 5, type: "ParallelStateStarted" }),
  entered(6, "Task", "Lookup"),
  entered(7, "Task", "Notify"),
  task(8, "TaskScheduled", "dynamodb", "getItem"),
  task(9, "TaskScheduled", "sqs", "sendMessage"),
  task(10, "TaskStarted", "dynamodb", "getItem"),
  task(11, "TaskStarted", "sqs", "sendMessage"),
  task(12, "TaskFailed", "dynamodb", "getItem", {
    error: "DynamoDB.ResourceNotFoundException",
    cause: "Requested resource not found",
  }),
  task(13, "TaskSucceeded", "sqs", "sendMessage", { output: "{}" }),
  exited(14, "Task", "Notify"),
  task(15, "TaskScheduled", "dynamodb", "getItem"),
  task(16, "TaskStarted", "dynamodb", "getItem"),
  task(17, "TaskFailed", "dynamodb", "getItem", {
    error: "DynamoDB.ResourceNotFoundException",
    cause: "Requested resource not found",
  }),
  exited(18, "Task", "Lookup", '{"caught":true}'),
  entered(19, "Pass", "Fallback"),
  exited(20, "Pass", "Fallback"),
  event({ id: 21, type: "ParallelStateSucceeded" }),
  exited(22, "Parallel", "Both"),
  entered(23, "Task", "Approve"),
  task(24, "TaskScheduled", "sqs", "sendMessage.waitForTaskToken", {
    parameters: JSON.stringify({ QueueUrl: queue, MessageBody: { TaskToken: token } }),
  }),
  task(25, "TaskStarted", "sqs", "sendMessage.waitForTaskToken"),
  task(26, "TaskSubmitted", "sqs", "sendMessage.waitForTaskToken", { output: "{}" }),
]

test("interleaved branch tasks pair with their own states, through the definition's resources", () => {
  const steps = executionSteps(waiting, definition)
  assert.deepEqual(
    steps.map((s) => [s.name, s.type, s.status, s.attempts]),
    [
      ["Prepare", "Pass", "succeeded", 0],
      ["Both", "Parallel", "succeeded", 0],
      ["Lookup", "Task", "caught", 2],
      ["Notify", "Task", "succeeded", 1],
      ["Fallback", "Pass", "succeeded", 0],
      ["Approve", "Task", "running", 1],
    ],
  )
  const lookup = steps.find((s) => s.name === "Lookup")
  assert.equal(lookup?.errors.length, 2)
  assert.equal(lookup?.errors[0].error, "DynamoDB.ResourceNotFoundException")
  assert.equal(lookup?.output, '{"caught":true}')
})

test("a callback task waits with the token its parameters passed on", () => {
  const approve = executionSteps(waiting, definition).at(-1)
  assert.equal(approve?.waiting, true)
  assert.equal(approve?.waitingToken, token)
})

test("the callback answered, the task stops waiting; the execution's end settles the rest", () => {
  const done = [
    ...waiting,
    task(27, "TaskSucceeded", "sqs", "sendMessage.waitForTaskToken", { output: "{}" }),
    exited(28, "Task", "Approve"),
    entered(29, "Succeed", "Done"),
    exited(30, "Succeed", "Done"),
    event({ id: 31, type: "ExecutionSucceeded" }),
  ]
  const steps = executionSteps(done, definition)
  assert.ok(steps.every((s) => s.status === "succeeded" || s.status === "caught"))
  assert.ok(steps.every((s) => !s.waiting))

  const failed = executionSteps(
    [
      event({ id: 1, type: "ExecutionStarted" }),
      entered(2, "Choice", "Check"),
      exited(3, "Choice", "Check"),
      entered(4, "Fail", "Boom"),
      event({ id: 5, type: "ExecutionFailed" }),
    ],
    "{}",
  )
  assert.deepEqual(
    failed.map((s) => s.status),
    ["succeeded", "failed"],
  )
  const stopped = executionSteps(
    [...waiting, event({ id: 27, type: "ExecutionAborted" })],
    definition,
  )
  assert.equal(stopped.at(-1)?.status, "aborted")
  assert.equal(stopped.at(-1)?.waiting, false)
})

test("a token is the first long string under a key named like a token", () => {
  assert.equal(tokenIn(JSON.stringify({ a: [{ taskToken: token }] })), token)
  assert.equal(tokenIn(JSON.stringify({ TokenCount: "3" })), undefined)
  assert.equal(tokenIn("not json"), undefined)
})

test("the outline lists every state, branches under theirs, with where each goes", () => {
  const states = outline(definition) ?? []
  assert.deepEqual(
    states.map((s) => [s.name, s.type, s.depth, s.start, s.next, s.end]),
    [
      ["Prepare", "Pass", 0, true, ["Both"], false],
      ["Both", "Parallel", 0, false, ["Approve"], false],
      ["Lookup", "Task", 1, true, ["Fallback"], true],
      ["Fallback", "Pass", 1, false, [], true],
      ["Notify", "Task", 1, true, [], true],
      ["Approve", "Task", 0, false, ["Done"], false],
      ["Done", "Succeed", 0, false, [], true],
    ],
  )
  assert.equal(taskResources(definition).get("Notify"), "arn:aws:states:::sqs:sendMessage")
  assert.equal(outline("{"), undefined)
})

test("durations read as people say them", () => {
  assert.equal(durationLabel(850), "850 ms")
  assert.equal(durationLabel(3240), "3.2 s")
  assert.equal(durationLabel(245_000), "4 min 05 s")
})

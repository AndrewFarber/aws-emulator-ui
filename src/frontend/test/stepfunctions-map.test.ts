// Step Functions' outputs in the shapes its console works with, its execution
// roles, and its pages' tabs.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  execution,
  executionArn,
  executionEnded,
  inputProblem,
  redrivable,
  stateMachine,
  statusCounts,
  validation,
} from "../src/api/stepfunctions/map.ts"
import { starterDefinition, trustsStepFunctions } from "../src/features/stepfunctions/roles.ts"
import { executionSearch, machineSearch } from "../src/features/stepfunctions/tabs.ts"

const machineArn = "arn:aws:states:us-east-1:000000000000:stateMachine:orders"

test("an execution's ARN is its state machine's, as an execution, with its name", () => {
  assert.equal(
    executionArn(machineArn, "run-1"),
    "arn:aws:states:us-east-1:000000000000:execution:orders:run-1",
  )
})

test("a state machine's logging, tracing and log groups come out of their configurations", () => {
  const m = stateMachine({
    name: "orders",
    stateMachineArn: machineArn,
    type: "STANDARD",
    definition: "{}",
    roleArn: "arn:aws:iam::000000000000:role/r",
    loggingConfiguration: {
      level: "ALL",
      destinations: [{ cloudWatchLogsLogGroup: { logGroupArn: "arn:aws:logs:…:log-group:sfn:*" } }],
    },
    tracingConfiguration: { enabled: true },
    creationDate: "2026-12-19T15:41:26.880Z",
  })
  assert.equal(m.loggingLevel, "ALL")
  assert.deepEqual(m.logGroups, ["arn:aws:logs:…:log-group:sfn:*"])
  assert.equal(m.tracing, true)
  const bare = {
    stateMachineArn: machineArn,
    name: "orders",
    definition: "{}",
    roleArn: "",
    type: undefined,
    creationDate: undefined,
  }
  assert.equal(stateMachine(bare).loggingLevel, "OFF")
})

test("an execution redrives when it failed, timed out or was stopped, and AWS says it can", () => {
  const failed = execution({
    executionArn: executionArn(machineArn, "run-1"),
    stateMachineArn: machineArn,
    startDate: "2026-12-19T15:41:28.264Z",
    status: "FAILED",
    redriveStatus: "REDRIVABLE",
  })
  assert.equal(redrivable(failed), true)
  assert.equal(redrivable({ ...failed, redriveStatus: "NOT_REDRIVABLE" }), false)
  assert.equal(redrivable({ ...failed, status: "SUCCEEDED" }), false)
  assert.equal(executionEnded("RUNNING"), false)
  assert.equal(executionEnded("PENDING_REDRIVE"), false)
  assert.equal(executionEnded("ABORTED"), true)
})

test("executions are counted by status", () => {
  const e = (status: string) => ({ name: "", arn: "", status, redriveCount: 0 })
  assert.deepEqual(statusCounts([e("FAILED"), e("SUCCEEDED"), e("FAILED")]), {
    FAILED: 2,
    SUCCEEDED: 1,
  })
})

test("a validation passes on OK and lists what it found otherwise", () => {
  assert.deepEqual(validation({ result: "OK", diagnostics: [] }), { ok: true, diagnostics: [] })
  const found = validation({
    result: "FAIL",
    diagnostics: [
      {
        severity: "ERROR",
        code: "MISSING_TRANSITION_TARGET",
        message: "Missing 'Next' target: Nope",
        location: "/States/A/Next",
      },
    ],
  })
  assert.equal(found.ok, false)
  assert.equal(found.diagnostics[0].location, "/States/A/Next")
})

test("an input must be JSON", () => {
  assert.equal(inputProblem('{"a": 1}'), undefined)
  assert.match(inputProblem("{a: 1}") ?? "", /^Not JSON/)
})

test("a role trusts Step Functions when an Allow lets states.amazonaws.com assume it", () => {
  const trust = (statement: object) =>
    JSON.stringify({ Version: "2012-10-17", Statement: statement })
  const allow = {
    Effect: "Allow",
    Principal: { Service: ["lambda.amazonaws.com", "states.amazonaws.com"] },
    Action: "sts:AssumeRole",
  }
  assert.equal(trustsStepFunctions(trust([allow])), true)
  assert.equal(trustsStepFunctions(trust(allow)), true)
  assert.equal(trustsStepFunctions(trust([{ ...allow, Effect: "Deny" }])), false)
  assert.equal(
    trustsStepFunctions(trust([{ ...allow, Principal: { Service: "lambda.amazonaws.com" } }])),
    false,
  )
  assert.equal(trustsStepFunctions(trust([{ ...allow, Action: "s3:GetObject" }])), false)
  assert.equal(trustsStepFunctions("not json"), false)
})

test("the starter definition is JSON starting at a state it has", () => {
  const parsed = JSON.parse(starterDefinition)
  assert.ok(parsed.States[parsed.StartAt])
})

test("each page's tab is kept in its search, the first left out", () => {
  assert.deepEqual(machineSearch({ tab: "definition" }), { tab: "definition" })
  assert.deepEqual(machineSearch({ tab: "executions" }), {})
  assert.deepEqual(executionSearch({ tab: "events" }), { tab: "events" })
  assert.deepEqual(executionSearch({ tab: "definition" }), {})
})

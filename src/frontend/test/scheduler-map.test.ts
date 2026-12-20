// EventBridge Scheduler: targets read from their ARNs, a state change that
// keeps the rest, and a schedule's next runs.

import assert from "node:assert/strict"
import { test } from "node:test"

import { schedule, stateUpdate, untilLabel } from "../src/api/scheduler/map.ts"
import { runnable, targetKind, targetLabel } from "../src/api/scheduler/targets.ts"
import { scheduleRuns } from "../src/features/scheduler/next-run.ts"

test("a target's kind and name come from its ARN", () => {
  const cases: [string, string][] = [
    ["arn:aws:sqs:us-east-1:000000000000:jobs", "queue jobs"],
    ["arn:aws:lambda:us-east-1:000000000000:function:cleanup", "function cleanup"],
    ["arn:aws:lambda:us-east-1:000000000000:function:cleanup:live", "function cleanup"],
    ["arn:aws:sns:us-east-1:000000000000:alerts", "topic alerts"],
    ["arn:aws:states:us-east-1:000000000000:stateMachine:orders", "state machine orders"],
    ["arn:aws:events:us-east-1:000000000000:event-bus/default", "event bus default"],
    ["arn:aws:scheduler:::aws-sdk:sqs:sendMessage", "sqs:sendMessage"],
    ["arn:aws:ecs:us-east-1:000000000000:cluster/shop", "a ecs target"],
  ]
  for (const [arn, label] of cases) assert.equal(targetLabel(targetKind(arn)), label)
  assert.equal(runnable(targetKind("arn:aws:scheduler:::aws-sdk:sqs:sendMessage")), false)
  assert.equal(runnable(targetKind("arn:aws:sqs:us-east-1:000000000000:jobs")), true)
})

const got = {
  Name: "nightly",
  GroupName: "app",
  Arn: "arn:aws:scheduler:us-east-1:000000000000:schedule/app/nightly",
  ScheduleExpression: "cron(0 2 * * ? *)",
  ScheduleExpressionTimezone: "Europe/Berlin",
  FlexibleTimeWindow: { Mode: "FLEXIBLE" as const, MaximumWindowInMinutes: 15 },
  State: "ENABLED" as const,
  Description: "cleanup",
  CreationDate: "2026-12-01T00:00:00Z",
  Target: {
    Arn: "arn:aws:lambda:us-east-1:000000000000:function:cleanup",
    RoleArn: "arn:aws:iam::000000000000:role/scheduler",
    Input: '{"dry": false}',
    RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 3600 },
  },
}

test("disabling keeps everything else of the schedule, since UpdateSchedule replaces it", () => {
  const update = stateUpdate(got, "DISABLED")
  assert.equal(update.State, "DISABLED")
  assert.equal(update.ScheduleExpression, got.ScheduleExpression)
  assert.equal(update.ScheduleExpressionTimezone, "Europe/Berlin")
  assert.deepEqual(update.FlexibleTimeWindow, got.FlexibleTimeWindow)
  assert.deepEqual(update.Target, got.Target)
  assert.equal(update.Description, "cleanup")
})

test("a schedule reads its window, retries and target; its next runs come in its zone", () => {
  const s = schedule(got)
  assert.equal(s.windowMinutes, 15)
  assert.equal(s.target.retries, 2)
  assert.equal(s.group, "app")
  const runs = scheduleRuns(s, Date.parse("2026-12-20T12:00:00Z"), 2)
  assert.deepEqual(
    runs.map((t) => new Date(t).toISOString()),
    ["2026-12-21T01:00:00.000Z", "2026-12-22T01:00:00.000Z"],
  )
  assert.deepEqual(scheduleRuns({ ...s, expression: "nonsense" }, Date.now(), 2), [])
})

test("how long until a run reads in the largest unit that fits", () => {
  const now = 0
  assert.equal(untilLabel(42_000, now), "in 42 s")
  assert.equal(untilLabel(180_000, now), "in 3 min")
  assert.equal(untilLabel(5 * 3_600_000, now), "in 5 h")
  assert.equal(untilLabel(2 * 86_400_000, now), "in 2 days")
})

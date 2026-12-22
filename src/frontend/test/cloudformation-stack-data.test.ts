// A stack's events and resources as the stack page reads them (features/cloudformation/stack-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { StackEvent, StackResource } from "../src/api/cloudformation/client.ts"
import {
  constructPaths,
  firstFailure,
  isFailure,
  resourceMatches,
} from "../src/features/cloudformation/stack-data.ts"

test("construct paths from a CDK template's metadata; none from YAML", () => {
  const body = JSON.stringify({
    Resources: {
      Queue4A7E3555: {
        Type: "AWS::SQS::Queue",
        Metadata: { "aws:cdk:path": "AppStack/Queue/Resource" },
      },
      CDKMetadata: { Type: "AWS::CDK::Metadata", Metadata: {} },
    },
  })
  assert.deepEqual(constructPaths(body), { Queue4A7E3555: "AppStack/Queue/Resource" })
  assert.deepEqual(constructPaths("Resources:\n  Queue:\n    Type: AWS::SQS::Queue\n"), {})
})

test("a filter over logical ID, construct path, type and physical ID", () => {
  const queue: StackResource = {
    logicalId: "Queue4A7E3555",
    physicalId: "https://127.0.0.1:4566/000000000000/AppStack-Queue",
    type: "AWS::SQS::Queue",
    status: "CREATE_COMPLETE",
    updated: "2026-12-19T10:00:00Z",
  }
  assert.equal(resourceMatches(queue, "AppStack/Orders/Resource", "orders"), true)
  assert.equal(resourceMatches(queue, undefined, "sqs::"), true)
  assert.equal(resourceMatches(queue, undefined, "topic"), false)
  assert.equal(resourceMatches(queue, undefined, " "), true)
})

function event(id: string, status: string, operation: string): StackEvent {
  return {
    id,
    time: "2026-12-19T10:00:00Z",
    logicalId: id,
    physicalId: "",
    type: "AWS::SSM::Parameter",
    status,
    operation,
  }
}

test("the first failure of the latest operation, not an older one's", () => {
  // Newest first: the rollback's events, then the failures that caused it.
  const events = [
    event("stack-rolled-back", "ROLLBACK_COMPLETE", "op-2"),
    event("good-deleted", "DELETE_COMPLETE", "op-2"),
    event("stack-failed", "CREATE_FAILED", "op-2"),
    event("bad", "CREATE_FAILED", "op-2"),
    event("good", "CREATE_COMPLETE", "op-2"),
    event("older", "UPDATE_FAILED", "op-1"),
  ]
  assert.equal(firstFailure(events)?.id, "bad")
  assert.equal(firstFailure([event("ok", "CREATE_COMPLETE", "op-3"), ...events]), undefined)
  assert.equal(isFailure("DELETE_FAILED"), true)
  assert.equal(isFailure("ROLLBACK_COMPLETE"), false)
})

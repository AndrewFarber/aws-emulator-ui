// Policy documents: adding a statement once to a resource's policy (src/api/iam/policies.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  type PolicyStatement,
  parseStatements,
  stringList,
  withStatements,
} from "../src/api/iam/policies.ts"

const send: PolicyStatement = {
  Sid: "topic-subscription-orders",
  Effect: "Allow",
  Principal: { Service: "sns.amazonaws.com" },
  Action: "sqs:SendMessage",
  Resource: "arn:aws:sqs:us-east-1:000000000000:orders",
}

test("a resource without a policy gets one with the statement", () => {
  assert.deepEqual(JSON.parse(withStatements(undefined, [send]) ?? ""), {
    Version: "2012-10-17",
    Statement: [send],
  })
  assert.deepEqual(JSON.parse(withStatements("", [send]) ?? "").Statement, [send])
})

test("a policy keeps its other statements, even a single one not in a list", () => {
  const current = JSON.stringify({
    Version: "2012-10-17",
    Statement: { Sid: "own", Effect: "Allow", Action: "sqs:*" },
  })
  const policy = JSON.parse(withStatements(current, [send]) ?? "")
  assert.deepEqual(
    policy.Statement.map((s: PolicyStatement) => s.Sid),
    ["own", "topic-subscription-orders"],
  )
})

test("a statement already there, by its Sid or alike apart from it, isn't added again", () => {
  const once = withStatements(undefined, [send])
  assert.equal(withStatements(once, [send]), undefined)
  const { Sid: _, ...anonymous } = send
  const unnamed = JSON.stringify({ Version: "2012-10-17", Statement: [anonymous] })
  assert.equal(withStatements(unnamed, [send]), undefined)
})

test("only the statements missing are added", () => {
  const read: PolicyStatement = { Effect: "Allow", Action: "s3:GetBucketAcl", Resource: "b" }
  const write: PolicyStatement = { Effect: "Allow", Action: "s3:PutObject", Resource: "b/*" }
  const current = JSON.stringify({ Version: "2012-10-17", Statement: [read] })
  assert.deepEqual(JSON.parse(withStatements(current, [read, write]) ?? "").Statement, [
    read,
    write,
  ])
})

test("a document's statements, one or a list; none when it isn't a policy", () => {
  const one = { Effect: "Allow", Action: "s3:GetObject" }
  assert.deepEqual(parseStatements(JSON.stringify({ Statement: one })), [one])
  assert.deepEqual(parseStatements(JSON.stringify({ Statement: [one, "junk", null] })), [one])
  assert.deepEqual(parseStatements("not json"), [])
  assert.deepEqual(parseStatements(JSON.stringify({ Version: "2012-10-17" })), [])
  assert.deepEqual(parseStatements(undefined), [])
})

test("one string or a list of them, as a list; anything else none", () => {
  assert.deepEqual(stringList("s3:*"), ["s3:*"])
  assert.deepEqual(stringList(["a", 1, "b"]), ["a", "b"])
  assert.deepEqual(stringList(undefined), [])
  assert.deepEqual(stringList({ AWS: "x" }), [])
})

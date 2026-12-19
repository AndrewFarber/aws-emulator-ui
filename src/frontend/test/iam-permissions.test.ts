// A user's or role's effective permissions (features/iam/permissions.ts).

import assert from "node:assert/strict"
import { test } from "node:test"
import { nameMatches } from "../src/features/iam/arns.ts"
import { effectiveStatements, sourceLabel, statementsOf } from "../src/features/iam/permissions.ts"

const inline = { kind: "inline" as const, policy: "DefaultPolicy" }

test("a statement's actions, resources and condition, a single string or a list", () => {
  const document = JSON.stringify({
    Version: "2012-10-17",
    Statement: {
      Sid: "Read",
      Effect: "Allow",
      Action: "s3:GetObject",
      Resource: ["arn:aws:s3:::a/*", "arn:aws:s3:::b/*"],
      Condition: { Bool: { "aws:SecureTransport": "true" } },
    },
  })
  assert.deepEqual(statementsOf({ source: inline, document }), [
    {
      source: inline,
      sid: "Read",
      effect: "Allow",
      actions: ["s3:GetObject"],
      notActions: false,
      resources: ["arn:aws:s3:::a/*", "arn:aws:s3:::b/*"],
      notResources: false,
      condition: '{"Bool":{"aws:SecureTransport":"true"}}',
    },
  ])
})

test("NotAction and NotResource are kept as such; a broken document gives nothing", () => {
  const document = JSON.stringify({
    Statement: [{ Effect: "Deny", NotAction: ["iam:*"], NotResource: "*" }],
  })
  const [statement] = statementsOf({ source: inline, document })
  assert.equal(statement?.notActions, true)
  assert.deepEqual(statement?.actions, ["iam:*"])
  assert.equal(statement?.notResources, true)
  assert.deepEqual(statementsOf({ source: inline, document: "{" }), [])
})

test("denies come first, from every policy", () => {
  const managed = {
    kind: "managed" as const,
    policy: "ReadOnly",
    arn: "arn:aws:iam::aws:policy/ReadOnly",
  }
  const statements = effectiveStatements([
    {
      source: managed,
      document: JSON.stringify({ Statement: [{ Effect: "Allow", Action: "*", Resource: "*" }] }),
    },
    {
      source: inline,
      document: JSON.stringify({
        Statement: [{ Effect: "Deny", Action: "s3:DeleteBucket", Resource: "*" }],
      }),
    },
  ])
  assert.deepEqual(
    statements.map((s) => [s.effect, s.source.policy]),
    [
      ["Deny", "DefaultPolicy"],
      ["Allow", "ReadOnly"],
    ],
  )
})

test("a source in words", () => {
  assert.equal(sourceLabel(inline), "inline")
  assert.equal(
    sourceLabel({ kind: "managed", policy: "P", group: "developers" }),
    "group developers, managed",
  )
})

test("the lists' name filter ignores case and surrounding spaces", () => {
  assert.equal(nameMatches("MyStack-FnServiceRole1234", " servicerole "), true)
  assert.equal(nameMatches("AdministratorAccess", "lambda"), false)
  assert.equal(nameMatches("anything", ""), true)
})

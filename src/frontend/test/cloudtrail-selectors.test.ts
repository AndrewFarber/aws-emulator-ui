// What a CloudTrail trail records: its event selectors as the console's form and back.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  parseAdvancedSelectors,
  readWriteLabel,
  selectorFormOf,
  toEventSelectors,
  toRecordedEvents,
} from "../src/features/cloudtrail/selectors.ts"

test("basic selectors read as their calls, management events and data events", () => {
  const recorded = toRecordedEvents({
    EventSelectors: [
      {
        ReadWriteType: "WriteOnly",
        IncludeManagementEvents: false,
        DataResources: [
          {
            Type: "AWS::S3::Object",
            Values: ["arn:aws:s3:::logs/", "arn:aws:s3:::a/up/", "arn:aws:s3"],
          },
          { Type: "AWS::Lambda::Function", Values: ["arn:aws:lambda"] },
          { Type: "AWS::DynamoDB::Table", Values: ["arn:aws:dynamodb"] },
        ],
      },
      {},
    ],
  })
  assert.deepEqual(recorded, {
    kind: "basic",
    selectors: [
      {
        readWrite: "WriteOnly",
        management: false,
        s3: ["logs/", "a/up/", "*"],
        lambda: ["*"],
        other: [{ type: "AWS::DynamoDB::Table", values: ["arn:aws:dynamodb"] }],
      },
      // AWS's defaults: every call, management events included.
      { readWrite: "All", management: true, s3: [], lambda: [], other: [] },
    ],
  })
})

test("advanced selectors read as their JSON", () => {
  const advanced = [{ Name: "all", FieldSelectors: [{ Field: "eventCategory", Equals: ["Data"] }] }]
  const recorded = toRecordedEvents({ AdvancedEventSelectors: advanced, EventSelectors: [] })
  assert.equal(recorded.kind, "advanced")
  assert.deepEqual(recorded.kind === "advanced" && JSON.parse(recorded.json), advanced)
})

test("the form starts from the first basic selector, or AWS's default", () => {
  assert.deepEqual(
    selectorFormOf({
      kind: "basic",
      selectors: [
        { readWrite: "ReadOnly", management: true, s3: ["a/", "b/x"], lambda: [], other: [] },
      ],
    }),
    { readWrite: "ReadOnly", management: true, s3: "a/\nb/x", lambda: "" },
  )
  const fallback = { readWrite: "All", management: true, s3: "", lambda: "" }
  assert.deepEqual(selectorFormOf({ kind: "basic", selectors: [] }), fallback)
  assert.deepEqual(selectorFormOf({ kind: "advanced", json: "[]" }), fallback)
})

test("the form becomes one basic selector: a bucket alone means every object in it", () => {
  const result = toEventSelectors({
    readWrite: "All",
    management: true,
    s3: "logs\n  uploads/in/ \n\n*",
    lambda: "arn:aws:lambda:us-east-1:000000000000:function:fn\n*",
  })
  assert.deepEqual(result, {
    selectors: [
      {
        ReadWriteType: "All",
        IncludeManagementEvents: true,
        DataResources: [
          {
            Type: "AWS::S3::Object",
            Values: ["arn:aws:s3:::logs/", "arn:aws:s3:::uploads/in/", "arn:aws:s3"],
          },
          {
            Type: "AWS::Lambda::Function",
            Values: ["arn:aws:lambda:us-east-1:000000000000:function:fn", "arn:aws:lambda"],
          },
        ],
      },
    ],
  })
})

test("a form with no data events sends no data resources", () => {
  const form = { readWrite: "ReadOnly" as const, management: false, s3: "", lambda: "" }
  assert.deepEqual(toEventSelectors(form), {
    selectors: [{ ReadWriteType: "ReadOnly", IncludeManagementEvents: false, DataResources: [] }],
  })
})

test("the form refuses lines that name no bucket or no function", () => {
  assert.deepEqual(
    toEventSelectors({ readWrite: "All", management: true, s3: "/prefix\nmy bucket", lambda: "" }),
    { error: "Not a bucket or bucket/prefix: /prefix, my bucket" },
  )
  assert.deepEqual(
    toEventSelectors({ readWrite: "All", management: true, s3: "", lambda: "my-fn" }),
    { error: "Not a function ARN or *: my-fn" },
  )
})

test("advanced selectors typed as JSON need FieldSelectors in each", () => {
  const ok = '[{"Name":"s3","FieldSelectors":[{"Field":"eventCategory","Equals":["Data"]}]}]'
  assert.deepEqual(parseAdvancedSelectors(ok), {
    selectors: [{ Name: "s3", FieldSelectors: [{ Field: "eventCategory", Equals: ["Data"] }] }],
  })
  assert.ok("error" in parseAdvancedSelectors("{"))
  assert.deepEqual(parseAdvancedSelectors("[]"), {
    error: "Advanced selectors are a list of one or more selectors.",
  })
  assert.deepEqual(parseAdvancedSelectors('[{"Name":"x"}]'), {
    error: "Each selector needs FieldSelectors: a list of one or more fields.",
  })
  assert.deepEqual(parseAdvancedSelectors("[5]"), {
    error: "Each selector needs FieldSelectors: a list of one or more fields.",
  })
})

test("read/write settings read as plain words", () => {
  assert.equal(readWriteLabel("All"), "Reads and writes")
  assert.equal(readWriteLabel("ReadOnly"), "Reads only")
  assert.equal(readWriteLabel("WriteOnly"), "Writes only")
})

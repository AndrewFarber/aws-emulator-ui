// CloudTrail's event history in the console: time ranges, filters on loaded
// events, following, lookups from an event, and the pages an event leads to.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { CloudTrailEvent } from "../src/api/cloudtrail/client.ts"
import {
  eventLinks,
  filterEvents,
  isoToLocalInput,
  localInputToIso,
  lookupTimes,
  lookupValues,
  mergeEvents,
  pageId,
  prettyJson,
  rangeProblem,
} from "../src/features/cloudtrail/events.ts"

/** An event with only what a test sets. */
function event(part: Partial<CloudTrailEvent>): CloudTrailEvent {
  return { id: "", time: "", name: "", source: "", resources: [], json: "", ...part }
}

test("a relative range starts that long before now and has no end", () => {
  const now = Date.parse("2026-12-18T10:00:00.000Z")
  assert.deepEqual(lookupTimes({ kind: "relative", ms: 60 * 60_000 }, now), {
    StartTime: "2026-12-18T09:00:00.000Z",
  })
})

test("an absolute range sends its start and end as they are", () => {
  const range = {
    kind: "absolute" as const,
    start: "2026-12-18T08:00:00.000Z",
    end: "2026-12-18T09:00:00.000Z",
  }
  assert.deepEqual(lookupTimes(range, 0), {
    StartTime: "2026-12-18T08:00:00.000Z",
    EndTime: "2026-12-18T09:00:00.000Z",
  })
})

test("datetime-local values round-trip through ISO strings in local time", () => {
  const iso = localInputToIso("2026-12-18T10:30")
  assert.ok(iso)
  assert.equal(isoToLocalInput(iso), "2026-12-18T10:30")
  assert.equal(localInputToIso(""), undefined)
  assert.equal(localInputToIso("not a time"), undefined)
})

test("an absolute range needs both ends, the start first", () => {
  assert.equal(rangeProblem(undefined, "2026-12-18T09:00:00.000Z"), "Pick a start and an end.")
  assert.equal(
    rangeProblem("2026-12-18T09:00:00.000Z", "2026-12-18T08:00:00.000Z"),
    "The start must come before the end.",
  )
  assert.equal(
    rangeProblem("2026-12-18T09:00:00.000Z", "2026-12-18T09:00:00.000Z"),
    "The start must come before the end.",
  )
  assert.equal(rangeProblem("2026-12-18T08:00:00.000Z", "2026-12-18T09:00:00.000Z"), undefined)
})

test("loaded events filter on errors and on whether they only read", () => {
  const events = [
    event({ id: "read-ok", readOnly: true }),
    event({ id: "write-failed", readOnly: false, errorCode: "AccessDenied" }),
    event({ id: "write-ok", readOnly: false }),
    event({ id: "unknown" }),
  ]
  const ids = (shown: CloudTrailEvent[]) => shown.map((e) => e.id)
  assert.deepEqual(ids(filterEvents(events, { errorsOnly: false, access: "all" })), [
    "read-ok",
    "write-failed",
    "write-ok",
    "unknown",
  ])
  assert.deepEqual(ids(filterEvents(events, { errorsOnly: true, access: "all" })), [
    "write-failed",
  ])
  assert.deepEqual(ids(filterEvents(events, { errorsOnly: false, access: "read" })), ["read-ok"])
  assert.deepEqual(ids(filterEvents(events, { errorsOnly: false, access: "write" })), [
    "write-failed",
    "write-ok",
  ])
  assert.deepEqual(ids(filterEvents(events, { errorsOnly: true, access: "read" })), [])
})

test("following merges a newer first page by event ID, newest first, up to a cap", () => {
  const seen = [
    event({ id: "b", time: "2026-12-18T10:00:02Z" }),
    event({ id: "a", time: "2026-12-18T10:00:01Z" }),
  ]
  const page = [
    event({ id: "c", time: "2026-12-18T10:00:03Z" }),
    event({ id: "b", time: "2026-12-18T10:00:02Z", name: "newer copy" }),
  ]
  const merged = mergeEvents(seen, page)
  assert.deepEqual(
    merged.map((e) => e.id),
    ["c", "b", "a"],
  )
  // The page's copy wins: it's the newer read.
  assert.equal(merged[1].name, "newer copy")
  assert.deepEqual(
    mergeEvents(seen, page, 2).map((e) => e.id),
    ["c", "b"],
  )
  assert.deepEqual(mergeEvents([], []), [])
})

test("an event's values that LookupEvents can look up, without the empty ones", () => {
  const values = lookupValues(
    event({ name: "SendMessage", source: "sqs.amazonaws.com", accessKeyId: "AKIA1" }),
  )
  assert.deepEqual(values, [
    { key: "EventName", label: "Event name", value: "SendMessage" },
    { key: "EventSource", label: "Event source", value: "sqs.amazonaws.com" },
    { key: "AccessKeyId", label: "Access key ID", value: "AKIA1" },
  ])
})

test("a name or ARN becomes the ID the app's page takes", () => {
  assert.equal(pageId("AWS::S3::Bucket", "arn:aws:s3:::logs"), "logs")
  assert.equal(pageId("AWS::S3::Bucket", "logs/key.txt"), "logs")
  assert.equal(
    pageId("AWS::Lambda::Function", "arn:aws:lambda:us-east-1:000000000000:function:fn:$LATEST"),
    "fn",
  )
  assert.equal(pageId("AWS::IAM::Role", "arn:aws:iam::000000000000:role/path/app"), "app")
  assert.equal(pageId("AWS::IAM::User", "emulator"), "emulator")
  assert.equal(pageId("AWS::KMS::Key", "arn:aws:kms:us-east-1:000000000000:key/k1"), "k1")
  assert.equal(pageId("AWS::KMS::Key", "alias/app"), undefined)
  assert.equal(
    pageId("AWS::Logs::LogGroup", "arn:aws:logs:us-east-1:000000000000:log-group:/app/x:*"),
    "/app/x",
  )
  assert.equal(
    pageId("AWS::ECR::Repository", "arn:aws:ecr:us-east-1:000000000000:repository/repo"),
    "repo",
  )
  assert.equal(pageId("AWS::Events::EventBus", "default"), "default")
  const queueUrl = "http://localhost/000000000000/q"
  assert.equal(pageId("AWS::SQS::Queue", queueUrl), queueUrl)
  assert.equal(pageId("AWS::DynamoDB::Table", "t"), undefined)
})

test("an event's links come from its resources when CloudTrail filled them", () => {
  const links = eventLinks(
    event({
      source: "sqs.amazonaws.com",
      resources: [
        { type: "AWS::SQS::Queue", name: "from-resources" },
        { type: "AWS::SQS::Queue", name: "from-resources" },
        { name: "untyped" },
      ],
      requestParameters: { queueName: "from-request" },
    }),
  )
  assert.deepEqual(links, [{ type: "AWS::SQS::Queue", id: "from-resources" }])
})

test("without resources, an event's links come from its request parameters, in any case", () => {
  assert.deepEqual(
    eventLinks(event({ source: "s3.amazonaws.com", requestParameters: { BucketName: "logs" } })),
    [{ type: "AWS::S3::Bucket", id: "logs" }],
  )
  assert.deepEqual(
    eventLinks(
      event({
        source: "iam.amazonaws.com",
        requestParameters: { roleName: "app", userName: "dev" },
      }),
    ),
    [
      { type: "AWS::IAM::Role", id: "app" },
      { type: "AWS::IAM::User", id: "dev" },
    ],
  )
  assert.deepEqual(
    eventLinks(event({ source: "kms.amazonaws.com", requestParameters: { keyId: "alias/x" } })),
    [],
  )
  assert.deepEqual(eventLinks(event({ source: "dynamodb.amazonaws.com" })), [])
  assert.deepEqual(eventLinks(event({ source: "sqs.amazonaws.com", requestParameters: null })), [])
})

test("JSON parts of a record print pretty, and nothing prints as nothing", () => {
  assert.equal(prettyJson({ a: 1 }), '{\n  "a": 1\n}')
  assert.equal(prettyJson(null), undefined)
  assert.equal(prettyJson(undefined), undefined)
})

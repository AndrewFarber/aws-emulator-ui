// CloudTrail's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  parseEventRecord,
  prettyCloudTrailEvent,
  recordToEvent,
  toCloudTrailEvent,
  toInsightTypes,
  toTrail,
  toTrailDetails,
  toTrailStatus,
  toTrailTags,
  trailLogsFolder,
} from "../src/api/cloudtrail/map.ts"
import type { CloudTrail, Jsonified } from "../src/api/sdk.ts"

test("an event's record is pretty-printed; text that isn't JSON stays as it is", () => {
  assert.equal(prettyCloudTrailEvent('{"eventVersion":"1.08"}'), '{\n  "eventVersion": "1.08"\n}')
  assert.equal(prettyCloudTrailEvent("not json"), "not json")
  assert.equal(prettyCloudTrailEvent(undefined), "")
  assert.equal(prettyCloudTrailEvent(""), "")
})

test("a record is read as an object only when it is one", () => {
  assert.deepEqual(parseEventRecord('{"eventName":"PutObject"}'), { eventName: "PutObject" })
  assert.equal(parseEventRecord("[1, 2]"), undefined)
  assert.equal(parseEventRecord("not json"), undefined)
  assert.equal(parseEventRecord(undefined), undefined)
})

test("a trail's log files go under AWSLogs/, after its key prefix when it has one", () => {
  assert.equal(trailLogsFolder("audit"), "audit/AWSLogs/")
  assert.equal(trailLogsFolder(""), "AWSLogs/")
  assert.equal(trailLogsFolder(undefined), "AWSLogs/")
})

/** A failed CreateQueue's record, as AWS writes one. */
const failedRecord = {
  eventVersion: "1.08",
  userIdentity: {
    type: "IAMUser",
    arn: "arn:aws:iam::000000000000:user/emulator",
    accessKeyId: "AKIAEXAMPLE",
    userName: "emulator",
    accountId: "000000000000",
  },
  eventTime: "2026-12-01T10:00:00Z",
  eventSource: "sqs.amazonaws.com",
  eventName: "CreateQueue",
  awsRegion: "us-east-1",
  sourceIPAddress: "127.0.0.1",
  userAgent: "aws-cli/2",
  errorCode: "QueueAlreadyExists",
  errorMessage: "A queue already exists with the same name",
  requestParameters: { queueName: "smoke-queue" },
  responseElements: null,
  readOnly: false,
  eventID: "e1",
}

test("an event from LookupEvents: its record's identity, request and error", () => {
  const event: Jsonified<CloudTrail.Event> = {
    EventId: "e1",
    EventName: "CreateQueue",
    EventTime: "2026-12-01T10:00:00.000Z",
    EventSource: "sqs.amazonaws.com",
    Username: "emulator",
    ReadOnly: "false",
    Resources: [
      { ResourceType: "AWS::SQS::Queue", ResourceName: "smoke-queue" },
      { ResourceName: "untyped" },
      { ResourceType: "AWS::SQS::Queue" },
    ],
    CloudTrailEvent: JSON.stringify(failedRecord),
  }
  const mapped = toCloudTrailEvent(event)
  assert.deepEqual(
    { ...mapped, json: undefined },
    {
      id: "e1",
      time: "2026-12-01T10:00:00.000Z",
      name: "CreateQueue",
      source: "sqs.amazonaws.com",
      username: "emulator",
      accessKeyId: "AKIAEXAMPLE",
      readOnly: false,
      resources: [
        { type: "AWS::SQS::Queue", name: "smoke-queue" },
        { type: undefined, name: "untyped" },
      ],
      identity: {
        type: "IAMUser",
        arn: "arn:aws:iam::000000000000:user/emulator",
        accessKeyId: "AKIAEXAMPLE",
        userName: "emulator",
        accountId: "000000000000",
      },
      sourceIp: "127.0.0.1",
      userAgent: "aws-cli/2",
      region: "us-east-1",
      errorCode: "QueueAlreadyExists",
      errorMessage: "A queue already exists with the same name",
      requestParameters: { queueName: "smoke-queue" },
      responseElements: undefined,
      json: undefined,
    },
  )
  assert.match(mapped.json, /^\{\n {2}"eventVersion": "1.08"/)
})

test("an event's access key and read-only fall back to its record", () => {
  const event = toCloudTrailEvent({
    EventId: "e2",
    CloudTrailEvent: JSON.stringify({ readOnly: true, userIdentity: { accessKeyId: "AKIA2" } }),
  })
  assert.equal(event.accessKeyId, "AKIA2")
  assert.equal(event.readOnly, true)
})

test("an event missing its optional members", () => {
  assert.deepEqual(toCloudTrailEvent({}), {
    id: "",
    time: "",
    name: "",
    source: "",
    username: undefined,
    accessKeyId: undefined,
    readOnly: undefined,
    resources: [],
    identity: undefined,
    sourceIp: undefined,
    userAgent: undefined,
    region: undefined,
    errorCode: undefined,
    errorMessage: undefined,
    requestParameters: undefined,
    responseElements: undefined,
    json: "",
  })
})

test("a log file's record becomes an event, its resources from type and ARN", () => {
  const event = recordToEvent({
    ...failedRecord,
    userIdentity: { type: "AssumedRole", arn: "arn:aws:sts::000000000000:assumed-role/app/s1" },
    resources: [{ type: "AWS::SQS::Queue", ARN: "arn:aws:sqs:us-east-1:000000000000:q" }],
  })
  assert.equal(event.id, "e1")
  assert.equal(event.time, "2026-12-01T10:00:00Z")
  assert.equal(event.name, "CreateQueue")
  assert.equal(event.username, "s1")
  assert.equal(event.errorCode, "QueueAlreadyExists")
  assert.deepEqual(event.resources, [
    { type: "AWS::SQS::Queue", name: "arn:aws:sqs:us-east-1:000000000000:q" },
  ])
  assert.match(event.json, /"eventName": "CreateQueue"/)
  assert.equal(recordToEvent("not a record").name, "")
})

test("a trail keeps its bucket, prefix and regions", () => {
  const trail: Jsonified<CloudTrail.Trail> = {
    Name: "management",
    TrailARN: "arn:aws:cloudtrail:us-east-1:000000000000:trail/management",
    S3BucketName: "trail-logs",
    S3KeyPrefix: "audit",
    IsMultiRegionTrail: true,
    HomeRegion: "us-east-1",
  }
  assert.deepEqual(toTrail(trail), {
    name: "management",
    arn: "arn:aws:cloudtrail:us-east-1:000000000000:trail/management",
    bucket: "trail-logs",
    keyPrefix: "audit",
    multiRegion: true,
    homeRegion: "us-east-1",
  })
  assert.deepEqual(toTrail({}), {
    name: "",
    arn: "",
    bucket: "",
    keyPrefix: undefined,
    multiRegion: false,
    homeRegion: undefined,
  })
})

test("a trail's details: every setting GetTrail returns", () => {
  const details = toTrailDetails({
    Name: "t",
    S3BucketName: "b",
    SnsTopicName: "notify",
    SnsTopicARN: "arn:aws:sns:us-east-1:000000000000:notify",
    IncludeGlobalServiceEvents: true,
    LogFileValidationEnabled: true,
    CloudWatchLogsLogGroupArn: "arn:aws:logs:us-east-1:000000000000:log-group:trail:*",
    CloudWatchLogsRoleArn: "arn:aws:iam::000000000000:role/trail-logs",
    KmsKeyId: "arn:aws:kms:us-east-1:000000000000:key/k1",
    HasCustomEventSelectors: true,
    HasInsightSelectors: false,
    IsOrganizationTrail: false,
  })
  assert.equal(details.snsTopicName, "notify")
  assert.equal(details.globalServiceEvents, true)
  assert.equal(details.logFileValidation, true)
  assert.equal(details.logGroupArn, "arn:aws:logs:us-east-1:000000000000:log-group:trail:*")
  assert.equal(details.logsRoleArn, "arn:aws:iam::000000000000:role/trail-logs")
  assert.equal(details.kmsKeyId, "arn:aws:kms:us-east-1:000000000000:key/k1")
  assert.equal(details.customEventSelectors, true)
  const bare = toTrailDetails({})
  assert.equal(bare.globalServiceEvents, false)
  assert.equal(bare.snsTopicName, undefined)
})

test("a trail's status: logging, and each delivery with its error", () => {
  const output: Jsonified<CloudTrail.GetTrailStatusResponse> = {
    IsLogging: true,
    StartLoggingTime: "2026-12-01T10:00:00.000Z",
    LatestDeliveryTime: "2026-12-01T10:05:00.000Z",
    LatestDeliveryError: "AccessDenied",
    LatestDigestDeliveryTime: "2026-12-01T11:00:00.000Z",
    LatestCloudWatchLogsDeliveryError: "AccessDeniedException",
    LatestNotificationTime: "2026-12-01T10:05:01.000Z",
  }
  assert.deepEqual(toTrailStatus(output), {
    logging: true,
    started: "2026-12-01T10:00:00.000Z",
    stopped: undefined,
    latestDelivery: "2026-12-01T10:05:00.000Z",
    latestDeliveryError: "AccessDenied",
    latestDigest: "2026-12-01T11:00:00.000Z",
    latestDigestError: undefined,
    latestLogsDelivery: undefined,
    latestLogsDeliveryError: "AccessDeniedException",
    latestNotification: "2026-12-01T10:05:01.000Z",
    latestNotificationError: undefined,
  })
  assert.equal(toTrailStatus({}).logging, false)
})

test("a trail's tags, by key, across every ResourceTag ListTags returns", () => {
  assert.deepEqual(
    toTrailTags({
      ResourceTagList: [
        { ResourceId: "arn", TagsList: [{ Key: "team", Value: "platform" }, { Key: "env" }] },
      ],
    }),
    [
      { key: "env", value: "" },
      { key: "team", value: "platform" },
    ],
  )
  assert.deepEqual(toTrailTags({}), [])
})

test("the Insights a trail records", () => {
  assert.deepEqual(
    toInsightTypes({
      InsightSelectors: [{ InsightType: "ApiCallRateInsight" }, { EventCategories: ["Data"] }],
    }),
    ["ApiCallRateInsight"],
  )
  assert.deepEqual(toInsightTypes({}), [])
})

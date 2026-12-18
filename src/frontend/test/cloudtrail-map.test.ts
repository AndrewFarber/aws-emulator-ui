// CloudTrail's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  prettyCloudTrailEvent,
  toCloudTrailEvent,
  toTrail,
  toTrailStatus,
  trailLogsFolder,
} from "../src/api/cloudtrail/map.ts"
import type { CloudTrail, Jsonified } from "../src/api/sdk.ts"

test("an event's record is pretty-printed; text that isn't JSON stays as it is", () => {
  assert.equal(prettyCloudTrailEvent('{"eventVersion":"1.08"}'), '{\n  "eventVersion": "1.08"\n}')
  assert.equal(prettyCloudTrailEvent("not json"), "not json")
  assert.equal(prettyCloudTrailEvent(undefined), "")
  assert.equal(prettyCloudTrailEvent(""), "")
})

test("a trail's log files go under AWSLogs/, after its key prefix when it has one", () => {
  assert.equal(trailLogsFolder("audit"), "audit/AWSLogs/")
  assert.equal(trailLogsFolder(""), "AWSLogs/")
  assert.equal(trailLogsFolder(undefined), "AWSLogs/")
})

test("an event names its resources as type and name", () => {
  const event: Jsonified<CloudTrail.Event> = {
    EventId: "0f6e6a3c-7a3f-4d8e-9c1b-2e5f8a9b0c1d",
    EventName: "CreateBucket",
    EventTime: "2026-12-01T10:00:00.000Z",
    EventSource: "s3.amazonaws.com",
    Username: "admin",
    ReadOnly: "false",
    Resources: [
      { ResourceType: "AWS::S3::Bucket", ResourceName: "logs" },
      { ResourceName: "untyped" },
    ],
    CloudTrailEvent: '{"eventName":"CreateBucket"}',
  }
  assert.deepEqual(toCloudTrailEvent(event), {
    id: "0f6e6a3c-7a3f-4d8e-9c1b-2e5f8a9b0c1d",
    time: "2026-12-01T10:00:00.000Z",
    name: "CreateBucket",
    source: "s3.amazonaws.com",
    username: "admin",
    resources: ["AWS::S3::Bucket logs", "untyped"],
    json: '{\n  "eventName": "CreateBucket"\n}',
  })
})

test("an event missing its optional members", () => {
  assert.deepEqual(toCloudTrailEvent({}), {
    id: "",
    time: "",
    name: "",
    source: "",
    username: undefined,
    resources: [],
    json: "",
  })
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

test("a trail's status: logging, and its latest delivery", () => {
  const output: Jsonified<CloudTrail.GetTrailStatusResponse> = {
    IsLogging: true,
    LatestDeliveryTime: "2026-12-01T10:05:00.000Z",
    LatestDeliveryError: "AccessDenied",
  }
  assert.deepEqual(toTrailStatus(output), {
    logging: true,
    latestDelivery: "2026-12-01T10:05:00.000Z",
    latestDeliveryError: "AccessDenied",
  })
  assert.deepEqual(toTrailStatus({}), {
    logging: false,
    latestDelivery: undefined,
    latestDeliveryError: undefined,
  })
})

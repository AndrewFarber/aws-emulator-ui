// A CloudTrail trail's settings in the console's forms: tags, general
// settings for UpdateTrail, and CloudWatch Logs.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { TrailDetails } from "../src/api/cloudtrail/client.ts"
import {
  changesSomething,
  generalSettingsOf,
  generalUpdate,
  logGroupName,
  logsUpdate,
  parseTags,
} from "../src/features/cloudtrail/trail-form.ts"

test("tags typed as key=value lines; a value may be empty or hold =", () => {
  assert.deepEqual(parseTags("env=dev\n\n team = platform \nflag\nquery=a=b"), {
    tags: [
      { Key: "env", Value: "dev" },
      { Key: "team", Value: "platform" },
      { Key: "flag", Value: "" },
      { Key: "query", Value: "a=b" },
    ],
  })
  assert.deepEqual(parseTags(""), { tags: [] })
})

test("tags refuse a missing key and a key typed twice", () => {
  assert.deepEqual(parseTags("=dev"), { error: "A tag needs a key: =dev" })
  assert.deepEqual(parseTags("env=dev\nenv=prod"), { error: "Tag env is there twice" })
})

test("a log group's name comes from the ARN CloudTrail keeps", () => {
  assert.equal(logGroupName("arn:aws:logs:us-east-1:000000000000:log-group:/trail/x:*"), "/trail/x")
  assert.equal(logGroupName("arn:aws:logs:us-east-1:000000000000:log-group:trail"), "trail")
  assert.equal(logGroupName("not an arn"), undefined)
})

const trail: TrailDetails = {
  name: "t",
  arn: "arn:aws:cloudtrail:us-east-1:000000000000:trail/t",
  bucket: "logs",
  keyPrefix: "audit",
  multiRegion: true,
  globalServiceEvents: true,
  logFileValidation: false,
  snsTopicName: "notify",
  customEventSelectors: false,
  insightSelectors: false,
  organization: false,
}

test("general settings start from the trail; missing text is empty", () => {
  assert.deepEqual(generalSettingsOf(trail), {
    bucket: "logs",
    keyPrefix: "audit",
    multiRegion: true,
    globalServiceEvents: true,
    logFileValidation: false,
    snsTopicName: "notify",
    kmsKeyId: "",
  })
})

test("UpdateTrail gets only what changed; cleared text goes as empty to remove it", () => {
  const before = generalSettingsOf(trail)
  assert.deepEqual(generalUpdate("t", before, before), { Name: "t" })
  assert.equal(changesSomething(generalUpdate("t", before, before)), false)
  const after = {
    ...before,
    bucket: "other",
    keyPrefix: " new ",
    multiRegion: false,
    logFileValidation: true,
    snsTopicName: "",
    kmsKeyId: "arn:aws:kms:us-east-1:000000000000:key/k1",
  }
  const input = generalUpdate("t", before, after)
  assert.deepEqual(input, {
    Name: "t",
    S3BucketName: "other",
    S3KeyPrefix: "new",
    IsMultiRegionTrail: false,
    EnableLogFileValidation: true,
    SnsTopicName: "",
    KmsKeyId: "arn:aws:kms:us-east-1:000000000000:key/k1",
  })
  assert.equal(changesSomething(input), true)
  assert.deepEqual(generalUpdate("t", before, { ...before, keyPrefix: "audit " }), { Name: "t" })
})

test("CloudWatch Logs: a group and role to deliver, or both empty to stop", () => {
  assert.deepEqual(logsUpdate("t", { logGroupArn: "group-arn", roleArn: "role-arn" }), {
    Name: "t",
    CloudWatchLogsLogGroupArn: "group-arn",
    CloudWatchLogsRoleArn: "role-arn",
  })
  assert.deepEqual(logsUpdate("t", undefined), {
    Name: "t",
    CloudWatchLogsLogGroupArn: "",
    CloudWatchLogsRoleArn: "",
  })
})

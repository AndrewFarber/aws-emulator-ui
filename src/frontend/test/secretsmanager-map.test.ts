// Secrets Manager's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, SecretsManager } from "../src/api/sdk.ts"
import {
  base64Bytes,
  secretDetails,
  secretValue,
  secretVersion,
  toSecret,
} from "../src/api/secretsmanager/map.ts"

const arn = "arn:aws:secretsmanager:us-east-1:000000000000:secret:db/password-AbCdEf"

test("a list entry keeps its name, ARN, description, dates, key, tags, owner and rotation", () => {
  const entry: Jsonified<SecretsManager.SecretListEntry> = {
    Name: "db/password",
    ARN: arn,
    Description: "The database's master password",
    LastChangedDate: "2026-12-01T10:00:00.000Z",
    DeletedDate: "2026-12-10T08:30:00.000Z",
    KmsKeyId: "alias/app",
    Tags: [{ Key: "env", Value: "dev" }],
    OwningService: "rds",
    RotationEnabled: true,
  }
  assert.deepEqual(toSecret(entry), {
    name: "db/password",
    arn,
    description: "The database's master password",
    lastChanged: "2026-12-01T10:00:00.000Z",
    deleted: "2026-12-10T08:30:00.000Z",
    kmsKeyId: "alias/app",
    tags: [{ key: "env", value: "dev" }],
    owningService: "rds",
    rotationEnabled: true,
  })
})

test("a list entry missing its optional members", () => {
  assert.deepEqual(toSecret({}), {
    name: "",
    arn: "",
    description: undefined,
    lastChanged: undefined,
    deleted: undefined,
    kmsKeyId: undefined,
    tags: [],
    owningService: undefined,
    rotationEnabled: false,
  })
})

test("DescribeSecret's output adds dates, the KMS key, tags and rotation", () => {
  const output: Jsonified<SecretsManager.DescribeSecretResponse> = {
    Name: "db/password",
    ARN: arn,
    CreatedDate: "2026-11-30T09:00:00.000Z",
    LastAccessedDate: "2026-12-02T00:00:00.000Z",
    LastChangedDate: "2026-12-01T10:00:00.000Z",
    KmsKeyId: "alias/aws/secretsmanager",
    Tags: [{ Key: "team", Value: "data" }, { Key: "empty" }],
    RotationEnabled: true,
    RotationLambdaARN: "arn:aws:lambda:us-east-1:000000000000:function:rotate-db",
    RotationRules: { AutomaticallyAfterDays: 30, Duration: "3h" },
    LastRotatedDate: "2026-12-01T10:00:00.000Z",
    NextRotationDate: "2026-12-31T00:00:00.000Z",
  }
  assert.deepEqual(secretDetails(output), {
    name: "db/password",
    arn,
    description: undefined,
    lastChanged: "2026-12-01T10:00:00.000Z",
    deleted: undefined,
    kmsKeyId: "alias/aws/secretsmanager",
    tags: [
      { key: "team", value: "data" },
      { key: "empty", value: "" },
    ],
    owningService: undefined,
    rotationEnabled: true,
    created: "2026-11-30T09:00:00.000Z",
    lastAccessed: "2026-12-02T00:00:00.000Z",
    rotation: {
      enabled: true,
      lambdaArn: "arn:aws:lambda:us-east-1:000000000000:function:rotate-db",
      afterDays: 30,
      schedule: undefined,
      duration: "3h",
      lastRotated: "2026-12-01T10:00:00.000Z",
      nextRotation: "2026-12-31T00:00:00.000Z",
    },
  })
})

test("a secret that doesn't rotate has rotation off and nothing else set", () => {
  assert.deepEqual(secretDetails({ Name: "plain" }).rotation, {
    enabled: false,
    lambdaArn: undefined,
    afterDays: undefined,
    schedule: undefined,
    duration: undefined,
    lastRotated: undefined,
    nextRotation: undefined,
  })
})

test("a secret with no tags has an empty list of them", () => {
  assert.deepEqual(secretDetails({ Name: "plain" }).tags, [])
})

test("a version keeps its ID, stages and creation date", () => {
  const version: Jsonified<SecretsManager.SecretVersionsListEntry> = {
    VersionId: "a1b2c3d4-5678-90ab-cdef-EXAMPLE11111",
    VersionStages: ["AWSCURRENT"],
    CreatedDate: "2026-12-01T10:00:00.000Z",
  }
  assert.deepEqual(secretVersion(version), {
    id: "a1b2c3d4-5678-90ab-cdef-EXAMPLE11111",
    stages: ["AWSCURRENT"],
    created: "2026-12-01T10:00:00.000Z",
  })
  assert.deepEqual(secretVersion({}), { id: "", stages: [], created: undefined })
})

test("a text value is kept as text", () => {
  const output: Jsonified<SecretsManager.GetSecretValueResponse> = {
    VersionId: "v1",
    SecretString: '{"password":"hunter2"}',
  }
  assert.deepEqual(secretValue(output), {
    versionId: "v1",
    text: '{"password":"hunter2"}',
    binary: undefined,
    binaryBytes: undefined,
  })
})

test("a binary value keeps its base64 and its size in bytes", () => {
  assert.equal(base64Bytes("AAEC"), 3)
  const output: Jsonified<SecretsManager.GetSecretValueResponse> = {
    VersionId: "v2",
    SecretBinary: "aGVsbG8=",
  }
  assert.deepEqual(secretValue(output), {
    versionId: "v2",
    text: undefined,
    binary: "aGVsbG8=",
    binaryBytes: 5,
  })
})

test("a value with no version ID or content", () => {
  assert.deepEqual(secretValue({}), {
    versionId: "",
    text: undefined,
    binary: undefined,
    binaryBytes: undefined,
  })
})

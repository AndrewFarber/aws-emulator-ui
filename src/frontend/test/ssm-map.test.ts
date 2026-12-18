// SSM's outputs in the shapes its console (Parameter Store) works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, SSM } from "../src/api/sdk.ts"
import {
  listedValues,
  parameterDetails,
  parameterSummary,
  parameterTags,
  parameterVersion,
  readParameter,
} from "../src/api/ssm/map.ts"

test("a DescribeParameters entry is the list's summary, with everything it says", () => {
  const metadata: Jsonified<SSM.ParameterMetadata> = {
    Name: "/app/db/url",
    Type: "SecureString",
    KeyId: "alias/aws/ssm",
    Version: 3,
    LastModifiedDate: "2026-12-17T10:15:00.000Z",
    LastModifiedUser: "arn:aws:iam::000000000000:root",
    Tier: "Advanced",
    DataType: "text",
    Description: "The database",
    AllowedPattern: "^postgres://",
    Policies: [{ PolicyType: "Expiration", PolicyStatus: "Pending", PolicyText: "{}" }],
    ARN: "arn:aws:ssm:us-east-1:000000000000:parameter/app/db/url",
  }
  assert.deepEqual(parameterSummary(metadata), {
    name: "/app/db/url",
    type: "SecureString",
    version: 3,
    modified: "2026-12-17T10:15:00.000Z",
    modifiedBy: "arn:aws:iam::000000000000:root",
    description: "The database",
    keyId: "alias/aws/ssm",
    tier: "Advanced",
    dataType: "text",
    allowedPattern: "^postgres://",
    policies: ["Expiration"],
    arn: "arn:aws:ssm:us-east-1:000000000000:parameter/app/db/url",
  })
})

test("a summary missing its members is a String at version 0", () => {
  assert.deepEqual(parameterSummary({}), {
    name: "",
    type: "String",
    version: 0,
    modified: "",
    modifiedBy: "",
    description: "",
    keyId: "",
    tier: "",
    dataType: "",
    allowedPattern: "",
    policies: [],
    arn: "",
  })
})

test("GetParameter's parameter is the details", () => {
  const parameter: Jsonified<SSM.Parameter> = {
    Name: "/app/colors",
    Type: "StringList",
    Value: "red,green",
    Version: 2,
    LastModifiedDate: "2026-12-17T10:15:00.000Z",
    ARN: "arn:aws:ssm:us-east-1:000000000000:parameter/app/colors",
    DataType: "text",
  }
  assert.deepEqual(parameterDetails(parameter), {
    name: "/app/colors",
    type: "StringList",
    value: "red,green",
    version: 2,
    arn: "arn:aws:ssm:us-east-1:000000000000:parameter/app/colors",
    dataType: "text",
    modified: "2026-12-17T10:15:00.000Z",
  })
})

test("details missing their members are empty", () => {
  assert.deepEqual(parameterDetails({}), {
    name: "",
    type: "String",
    value: "",
    version: 0,
    arn: "",
    dataType: "",
    modified: "",
  })
})

test("a history entry is one version, who changed it and when", () => {
  const history: Jsonified<SSM.ParameterHistory> = {
    Name: "/app/db/url",
    Type: "String",
    Value: "postgres://db:5432/app",
    Version: 1,
    Description: "The database",
    LastModifiedDate: "2026-12-16T09:00:00.000Z",
    LastModifiedUser: "arn:aws:iam::000000000000:user/deployer",
    Labels: ["stable"],
    KeyId: "alias/app",
  }
  assert.deepEqual(parameterVersion(history), {
    version: 1,
    type: "String",
    value: "postgres://db:5432/app",
    description: "The database",
    modified: "2026-12-16T09:00:00.000Z",
    modifiedBy: "arn:aws:iam::000000000000:user/deployer",
    labels: ["stable"],
    keyId: "alias/app",
  })
})

test("a history entry missing its members is empty", () => {
  assert.deepEqual(parameterVersion({}), {
    version: 0,
    type: "String",
    value: "",
    description: "",
    modified: "",
    modifiedBy: "",
    labels: [],
    keyId: "",
  })
})

test("the list's values leave SecureStrings out, since they come encrypted", () => {
  assert.deepEqual(
    listedValues([
      { Name: "/app/host", Type: "String", Value: "db.local" },
      { Name: "/app/colors", Type: "StringList", Value: "red,green" },
      { Name: "/app/password", Type: "SecureString", Value: "AQICAHh-ciphertext" },
    ]),
    { "/app/host": "db.local", "/app/colors": "red,green" },
  )
})

test("a path's SecureString read without decryption is hidden, with no value", () => {
  const secure: Jsonified<SSM.Parameter> = {
    Name: "/app/password",
    Type: "SecureString",
    Value: "AQICAHh-ciphertext",
  }
  assert.deepEqual(readParameter(secure, false), {
    name: "/app/password",
    type: "SecureString",
    value: "",
    hidden: true,
  })
  assert.deepEqual(readParameter({ ...secure, Value: "s3cret" }, true), {
    name: "/app/password",
    type: "SecureString",
    value: "s3cret",
    hidden: false,
  })
  assert.deepEqual(readParameter({ Name: "/app/host", Type: "String", Value: "x" }, false), {
    name: "/app/host",
    type: "String",
    value: "x",
    hidden: false,
  })
})

test("a parameter's tags are sorted by key", () => {
  assert.deepEqual(
    parameterTags([
      { Key: "team", Value: "x" },
      { Key: "env", Value: "dev" },
    ]),
    [
      { key: "env", value: "dev" },
      { key: "team", value: "x" },
    ],
  )
})

// SSM's outputs in the shapes its console (Parameter Store) works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, SSM } from "../src/api/sdk.ts"
import { parameterDetails, parameterSummary, parameterVersion } from "../src/api/ssm/map.ts"

test("a DescribeParameters entry is the list's summary", () => {
  const metadata: Jsonified<SSM.ParameterMetadata> = {
    Name: "/app/db/url",
    Type: "SecureString",
    KeyId: "alias/aws/ssm",
    Version: 3,
    LastModifiedDate: "2026-12-17T10:15:00.000Z",
    LastModifiedUser: "arn:aws:iam::000000000000:root",
    Tier: "Standard",
    DataType: "text",
  }
  assert.deepEqual(parameterSummary(metadata), {
    name: "/app/db/url",
    type: "SecureString",
    version: 3,
    modified: "2026-12-17T10:15:00.000Z",
  })
})

test("a summary missing its members is a String at version 0", () => {
  assert.deepEqual(parameterSummary({}), { name: "", type: "String", version: 0, modified: "" })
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
  }
  assert.deepEqual(parameterVersion(history), {
    version: 1,
    type: "String",
    value: "postgres://db:5432/app",
    description: "The database",
    modified: "2026-12-16T09:00:00.000Z",
    modifiedBy: "arn:aws:iam::000000000000:user/deployer",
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
  })
})

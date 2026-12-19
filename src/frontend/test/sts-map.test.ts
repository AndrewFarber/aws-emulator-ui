// STS's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { IAM, Jsonified, STS } from "../src/api/sdk.ts"
import {
  toAssumableRole,
  toAssumedRole,
  toCallerIdentity,
  toTemporaryCredentials,
} from "../src/api/sts/map.ts"

const credentials: Jsonified<STS.Credentials> = {
  AccessKeyId: "ASIAEXAMPLE123456789",
  SecretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  SessionToken: "FwoGZXIvYXdzEBYaDExampleSessionToken",
  Expiration: "2026-12-17T11:15:00Z",
}

test("the caller's identity is its account, ARN and user ID", () => {
  const output: Jsonified<STS.GetCallerIdentityResponse> = {
    Account: "000000000000",
    Arn: "arn:aws:iam::000000000000:root",
    UserId: "000000000000",
  }
  assert.deepEqual(toCallerIdentity(output), {
    account: "000000000000",
    arn: "arn:aws:iam::000000000000:root",
    userId: "000000000000",
  })
  assert.deepEqual(toCallerIdentity({}), { account: "", arn: "", userId: "" })
})

test("an assumable role is its name, ARN, path, maximum session and readable trust policy", () => {
  const role: Jsonified<IAM.Role> = {
    RoleName: "orders-function",
    RoleId: "AROAEXAMPLE1234567890",
    Arn: "arn:aws:iam::000000000000:role/service/orders-function",
    Path: "/service/",
    CreateDate: "2026-12-17T10:15:00Z",
    MaxSessionDuration: 7200,
    AssumeRolePolicyDocument: encodeURIComponent('{"Version":"2012-10-17","Statement":[]}'),
  }
  assert.deepEqual(toAssumableRole(role), {
    name: "orders-function",
    arn: "arn:aws:iam::000000000000:role/service/orders-function",
    path: "/service/",
    maxSessionSeconds: 7200,
    trustPolicy: '{\n  "Version": "2012-10-17",\n  "Statement": []\n}',
  })
  const missing: Jsonified<IAM.Role> = {
    Path: undefined,
    RoleName: undefined,
    RoleId: undefined,
    Arn: undefined,
    CreateDate: undefined,
  }
  assert.deepEqual(toAssumableRole(missing), {
    name: "",
    arn: "",
    path: "",
    maxSessionSeconds: undefined,
    trustPolicy: "",
  })
})

test("temporary credentials keep their expiration as an ISO string", () => {
  assert.deepEqual(toTemporaryCredentials(credentials), {
    accessKeyId: "ASIAEXAMPLE123456789",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    sessionToken: "FwoGZXIvYXdzEBYaDExampleSessionToken",
    expiration: "2026-12-17T11:15:00Z",
  })
})

test("missing credentials are an error", () => {
  assert.throws(() => toTemporaryCredentials(undefined), /STS returned no credentials/)
})

test("an assumed role is its session's ARN and ID, with its credentials", () => {
  const output: Jsonified<STS.AssumeRoleResponse> = {
    Credentials: credentials,
    AssumedRoleUser: {
      AssumedRoleId: "AROAEXAMPLE1234567890:console",
      Arn: "arn:aws:sts::000000000000:assumed-role/orders-function/console",
    },
  }
  const assumed = toAssumedRole(output)
  assert.equal(assumed.arn, "arn:aws:sts::000000000000:assumed-role/orders-function/console")
  assert.equal(assumed.assumedRoleId, "AROAEXAMPLE1234567890:console")
  assert.equal(assumed.credentials.accessKeyId, "ASIAEXAMPLE123456789")
  assert.equal(assumed.sourceIdentity, undefined)
  assert.equal(
    toAssumedRole({ ...output, SourceIdentity: "probe-person" }).sourceIdentity,
    "probe-person",
  )
})

test("an assumed role without its user has empty names", () => {
  const assumed = toAssumedRole({ Credentials: credentials })
  assert.equal(assumed.arn, "")
  assert.equal(assumed.assumedRoleId, "")
})

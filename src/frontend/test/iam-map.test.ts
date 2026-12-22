// IAM's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  readablePolicyDocument,
  toAccessKey,
  toAttachedPolicy,
  toIamPolicy,
  toIamRole,
  toIamUser,
  toPolicyEntities,
  toPolicyVersion,
  toSimulationResult,
} from "../src/api/iam/map.ts"
import type { IAM, Jsonified } from "../src/api/sdk.ts"
import { arnAccount } from "../src/lib/arn.ts"

/** A trust policy as IAM returns it: URL-encoded JSON. */
const encodedTrustPolicy = encodeURIComponent(
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}',
)

test("a policy document is decoded and pretty-printed", () => {
  const readable = readablePolicyDocument(encodeURIComponent('{"Version":"2012-10-17"}'))
  assert.equal(readable, '{\n  "Version": "2012-10-17"\n}')
})

test("a policy document already decoded is pretty-printed too", () => {
  assert.equal(readablePolicyDocument('{"a":1}'), '{\n  "a": 1\n}')
})

test("text that isn't JSON, or isn't URL-encoding, comes back as it is", () => {
  assert.equal(readablePolicyDocument("not json"), "not json")
  assert.equal(readablePolicyDocument("100%"), "100%")
})

test("a user is its name, IDs and path", () => {
  const user: Jsonified<IAM.User> = {
    Path: "/apps/",
    UserName: "deployer",
    UserId: "AIDAEXAMPLE1234567890",
    Arn: "arn:aws:iam::000000000000:user/apps/deployer",
    CreateDate: "2026-12-17T10:15:00Z",
  }
  assert.deepEqual(toIamUser(user), {
    name: "deployer",
    id: "AIDAEXAMPLE1234567890",
    arn: "arn:aws:iam::000000000000:user/apps/deployer",
    path: "/apps/",
    created: "2026-12-17T10:15:00Z",
  })
})

test("a user missing its members has AWS's default path", () => {
  const missing: Jsonified<IAM.User> = {
    Path: undefined,
    UserName: undefined,
    UserId: undefined,
    Arn: undefined,
    CreateDate: undefined,
  }
  assert.deepEqual(toIamUser(missing), { name: "", id: "", arn: "", path: "/", created: undefined })
})

test("a role's trust policy is readable JSON", () => {
  const role: Jsonified<IAM.Role> = {
    Path: "/",
    RoleName: "orders-function",
    RoleId: "AROAEXAMPLE1234567890",
    Arn: "arn:aws:iam::000000000000:role/orders-function",
    CreateDate: "2026-12-17T10:15:00Z",
    AssumeRolePolicyDocument: encodedTrustPolicy,
    Description: "Runs the orders function",
    MaxSessionDuration: 3600,
  }
  const mapped = toIamRole(role)
  assert.equal(mapped.name, "orders-function")
  assert.equal(mapped.description, "Runs the orders function")
  assert.equal(mapped.maxSessionSeconds, 3600)
  assert.equal(JSON.parse(mapped.trustPolicy).Statement[0].Action, "sts:AssumeRole")
  assert.ok(mapped.trustPolicy.includes("\n  "))
})

test("a role with an empty description has none", () => {
  const missing: Jsonified<IAM.Role> = {
    Path: undefined,
    RoleName: undefined,
    RoleId: undefined,
    Arn: undefined,
    CreateDate: undefined,
    Description: "",
  }
  assert.deepEqual(toIamRole(missing), {
    name: "",
    id: "",
    arn: "",
    path: "/",
    description: undefined,
    created: undefined,
    maxSessionSeconds: undefined,
    trustPolicy: "",
  })
})

test("a policy in the aws account is AWS managed", () => {
  const policy: Jsonified<IAM.Policy> = {
    PolicyName: "ReadOnlyAccess",
    PolicyId: "ANPAEXAMPLE1234567890",
    Arn: "arn:aws:iam::aws:policy/ReadOnlyAccess",
    Path: "/",
    DefaultVersionId: "v3",
    AttachmentCount: 2,
    IsAttachable: true,
    CreateDate: "2015-02-06T18:39:48Z",
    UpdateDate: "2026-11-01T00:00:00Z",
  }
  assert.deepEqual(toIamPolicy(policy), {
    name: "ReadOnlyAccess",
    id: "ANPAEXAMPLE1234567890",
    arn: "arn:aws:iam::aws:policy/ReadOnlyAccess",
    path: "/",
    description: undefined,
    defaultVersion: "v3",
    attachmentCount: 2,
    awsManaged: true,
    created: "2015-02-06T18:39:48Z",
    updated: "2026-11-01T00:00:00Z",
  })
})

test("a policy in this account is customer managed", () => {
  const policy = toIamPolicy({ Arn: "arn:aws:iam::000000000000:policy/orders-read" })
  assert.equal(policy.awsManaged, false)
  assert.equal(policy.attachmentCount, 0)
  assert.equal(policy.defaultVersion, "")
})

test("an ARN's account is its fifth part", () => {
  assert.equal(arnAccount("arn:aws:iam::000000000000:user/deployer"), "000000000000")
  assert.equal(arnAccount(""), "")
})

test("an access key is its ID, status and creation", () => {
  const key: Jsonified<IAM.AccessKeyMetadata> = {
    UserName: "deployer",
    AccessKeyId: "AKIAEXAMPLE123456789",
    Status: "Active",
    CreateDate: "2026-12-17T10:15:00Z",
  }
  assert.deepEqual(toAccessKey(key), {
    id: "AKIAEXAMPLE123456789",
    status: "Active",
    created: "2026-12-17T10:15:00Z",
  })
  assert.deepEqual(toAccessKey({}), { id: "", status: "", created: undefined })
})

test("a policy version says whether it is the default", () => {
  const version: Jsonified<IAM.PolicyVersion> = {
    VersionId: "v2",
    IsDefaultVersion: true,
    CreateDate: "2026-12-17T10:15:00Z",
  }
  assert.deepEqual(toPolicyVersion(version), {
    id: "v2",
    isDefault: true,
    created: "2026-12-17T10:15:00Z",
  })
  assert.deepEqual(toPolicyVersion({}), { id: "", isDefault: false, created: undefined })
})

test("a policy's entities are named across every page", () => {
  const pages: Jsonified<IAM.ListEntitiesForPolicyResponse>[] = [
    { PolicyUsers: [{ UserName: "deployer", UserId: "AIDA1" }], IsTruncated: true, Marker: "m" },
    { PolicyRoles: [{ RoleName: "orders-function" }], PolicyGroups: [{ GroupName: "admins" }] },
  ]
  assert.deepEqual(toPolicyEntities(pages), {
    users: ["deployer"],
    roles: ["orders-function"],
    groups: ["admins"],
  })
  assert.deepEqual(toPolicyEntities([]), { users: [], roles: [], groups: [] })
})

test("an attached policy is its name and ARN", () => {
  const attached: Jsonified<IAM.AttachedPolicy> = {
    PolicyName: "ReadOnlyAccess",
    PolicyArn: "arn:aws:iam::aws:policy/ReadOnlyAccess",
  }
  assert.deepEqual(toAttachedPolicy(attached), {
    name: "ReadOnlyAccess",
    arn: "arn:aws:iam::aws:policy/ReadOnlyAccess",
  })
  assert.deepEqual(toAttachedPolicy({}), { name: "", arn: "" })
})

test("a simulation result names the policies that decided it", () => {
  const result: Jsonified<IAM.EvaluationResult> = {
    EvalActionName: "s3:GetObject",
    EvalResourceName: "arn:aws:s3:::orders/*",
    EvalDecision: "allowed",
    MatchedStatements: [{ SourcePolicyId: "ReadOnlyAccess" }, { SourcePolicyType: "resource" }],
  }
  assert.deepEqual(toSimulationResult(result, "arn:aws:s3:::orders/*"), {
    action: "s3:GetObject",
    resource: "arn:aws:s3:::orders/*",
    decision: "allowed",
    matchedPolicies: ["ReadOnlyAccess"],
  })
})

test("a simulation result without a resource is about the one asked for", () => {
  assert.deepEqual(
    toSimulationResult({ EvalActionName: undefined, EvalDecision: "implicitDeny" }, "*"),
    {
      action: "",
      resource: "*",
      decision: "implicitDeny",
      matchedPolicies: [],
    },
  )
})

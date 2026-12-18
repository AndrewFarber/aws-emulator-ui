// Finding a service by name or ID.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { ServiceSummary } from "../src/api/types.ts"
import { matchesSearch } from "../src/features/services/search.ts"

const cognito: ServiceSummary = {
  service: "cognitoidentityprovider",
  name: "Amazon Cognito Identity Provider",
  category: "Security, Identity, & Compliance",
  operations: 1,
  notImplemented: 0,
}

test("a service matches part of its name, ignoring case and outer spaces", () => {
  assert.equal(matchesSearch(cognito, "  COGNITO identity "), true)
})

test("a service matches part of its ID, ignoring case", () => {
  assert.equal(matchesSearch(cognito, "IdentityProv"), true)
})

test("empty search matches every service; other text doesn't", () => {
  assert.equal(matchesSearch(cognito, ""), true)
  assert.equal(matchesSearch(cognito, "dynamo"), false)
})

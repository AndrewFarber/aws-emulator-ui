// A user pool's users and URLs as the console searches and copies them (cognito-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { issuerUrls, userFilter } from "../src/features/cognito/cognito-data.ts"

test("ListUsers filters: a prefix for names, a whole value for status and sub", () => {
  assert.equal(userFilter("email", " ali "), 'email ^= "ali"')
  assert.equal(userFilter("username", 'a"b'), 'username ^= "a\\"b"')
  assert.equal(
    userFilter("cognito:user_status", "UNCONFIRMED"),
    'cognito:user_status = "UNCONFIRMED"',
  )
  assert.equal(userFilter("sub", "960c"), 'sub = "960c"')
  assert.equal(userFilter("email", "  "), undefined)
})

test("the issuer, as the instance serves it, and its well-known URLs", () => {
  assert.deepEqual(issuerUrls("https://127.0.0.1:9297", "us-east-1_03f993280"), {
    issuer: "https://127.0.0.1:9297/us-east-1_03f993280",
    jwks: "https://127.0.0.1:9297/us-east-1_03f993280/.well-known/jwks.json",
    openid: "https://127.0.0.1:9297/us-east-1_03f993280/.well-known/openid-configuration",
  })
})

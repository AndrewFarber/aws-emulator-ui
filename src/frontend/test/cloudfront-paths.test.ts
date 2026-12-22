// Which behavior serves a path, and the curl line for it (features/cloudfront/paths.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  behaviorFor,
  curlLine,
  normalizedPath,
  patternMatches,
} from "../src/features/cloudfront/paths.ts"

test("path patterns: * spans slashes, ? is one character, case counts", () => {
  assert.equal(patternMatches("/api/*", "/api/data.json"), true)
  assert.equal(patternMatches("/api/*", "/api/v1/orders"), true)
  assert.equal(patternMatches("/api/*", "/API/data.json"), false)
  assert.equal(patternMatches("*.jpg", "/images/cat.jpg"), true)
  assert.equal(patternMatches("/v?/x", "/v2/x"), true)
  assert.equal(patternMatches("/v?/x", "/v10/x"), false)
  assert.equal(patternMatches("/a.b", "/aXb"), false)
})

test("the first matching behavior serves a path; none means the default", () => {
  const patterns = ["/api/*", "*.json"]
  assert.equal(behaviorFor(patterns, "/api/data.json"), 0)
  assert.equal(behaviorFor(patterns, "/data.json"), 1)
  assert.equal(behaviorFor(patterns, "/index.html"), undefined)
})

test("typed paths start with / and curl trusts the instance's CA", () => {
  assert.equal(normalizedPath(" index.html "), "/index.html")
  assert.equal(normalizedPath("/"), "/")
  assert.equal(
    curlLine("https://127.0.0.1:9297/_aws/cloudfront/E1", "/x", "/run/ca.pem"),
    "curl -i --cacert /run/ca.pem https://127.0.0.1:9297/_aws/cloudfront/E1/x",
  )
  assert.equal(curlLine("https://h", "/", undefined), "curl -i -k https://h/")
  assert.equal(
    curlLine("https://h", "/a b", "/home/my name/ca.pem"),
    "curl -i --cacert '/home/my name/ca.pem' 'https://h/a b'",
  )
})

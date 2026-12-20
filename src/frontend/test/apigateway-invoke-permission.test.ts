// Whether a function lets an API invoke it (features/apigateway/invoke-permission.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { allowsApi, functionArnOf } from "../src/api/lambda/invoke-permission.ts"
import { lambdaFunctionName } from "../src/api/lambda/map.ts"

const fn = "arn:aws:lambda:us-east-1:000000000000:function:echo"

function policy(...statements: object[]): string {
  return JSON.stringify({ Version: "2012-10-17", Statement: statements })
}

const forApi = (sourceArn: string) => ({
  Sid: "apigateway-abc123",
  Effect: "Allow",
  Principal: { Service: "apigateway.amazonaws.com" },
  Action: "lambda:InvokeFunction",
  Resource: fn,
  Condition: { ArnLike: { "AWS:SourceArn": sourceArn } },
})

test("the function in an integration's URI, plain or in API Gateway's form", () => {
  assert.equal(functionArnOf(fn), fn)
  assert.equal(
    functionArnOf(
      `arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/${fn}:live/invocations`,
    ),
    `${fn}:live`,
  )
  assert.equal(functionArnOf("https://example.com"), undefined)
  assert.equal(lambdaFunctionName(`${fn}:live`), "echo")
})

test("a statement for this API, for every API, or a route of it allows; another API's doesn't", () => {
  assert.equal(
    allowsApi(policy(forApi("arn:aws:execute-api:us-east-1:000000000000:abc123/*")), fn, "abc123"),
    true,
  )
  assert.equal(
    allowsApi(policy(forApi("arn:aws:execute-api:us-east-1:000000000000:*")), fn, "abc123"),
    true,
  )
  assert.equal(
    allowsApi(
      policy(forApi("arn:aws:execute-api:us-east-1:000000000000:abc123/*/GET/hello")),
      fn,
      "abc123",
    ),
    true,
  )
  assert.equal(
    allowsApi(policy(forApi("arn:aws:execute-api:us-east-1:000000000000:zzz999/*")), fn, "abc123"),
    false,
  )
})

test("another principal, a Deny, or no policy doesn't allow", () => {
  const s3 = { ...forApi("arn:aws:s3:::bucket"), Principal: { Service: "s3.amazonaws.com" } }
  assert.equal(allowsApi(policy(s3), fn, "abc123"), false)
  const deny = { ...forApi("arn:aws:execute-api:us-east-1:000000000000:abc123/*"), Effect: "Deny" }
  assert.equal(allowsApi(policy(deny), fn, "abc123"), false)
  const { Condition: _, ...anyApi } = forApi("")
  assert.equal(allowsApi(policy(anyApi), fn, "abc123"), true)
  assert.equal(allowsApi("", fn, "abc123"), false)
})

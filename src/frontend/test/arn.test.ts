// Amazon Resource Names, read for the parts the consoles show (src/lib/arn.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { arnAccount, arnName } from "../src/lib/arn.ts"

test("an ARN's name: after its resource's last slash, else its last colon", () => {
  assert.equal(arnName("arn:aws:sns:us-east-1:000000000000:orders"), "orders")
  assert.equal(arnName("arn:aws:sqs:us-east-1:000000000000:orders-dlq"), "orders-dlq")
  assert.equal(
    arnName("arn:aws:iam::000000000000:role/service/emulator-ui-lambda-role"),
    "emulator-ui-lambda-role",
  )
  assert.equal(
    arnName("arn:aws:acm:us-east-1:000000000000:certificate/9f2b6a1c-4e1d"),
    "9f2b6a1c-4e1d",
  )
  assert.equal(arnName("arn:aws:ecs:us-east-1:000000000000:task-definition/web:3"), "web:3")
  assert.equal(arnName("arn:aws:cloudfront::000000000000:function/add-header"), "add-header")
  assert.equal(arnName("just-a-name"), "just-a-name")
})

test("an ARN's account, or none", () => {
  assert.equal(arnAccount("arn:aws:iam::000000000000:user/deployer"), "000000000000")
  assert.equal(arnAccount("arn:aws:ecr:us-east-1:123456789012:repository/web"), "123456789012")
  assert.equal(arnAccount(""), "")
})

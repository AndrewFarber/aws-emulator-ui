// A message to publish as the SNS form holds it (features/sns/message.ts).

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  attributeProblem,
  formattedBody,
  messageFor,
  perProtocolProblem,
  publishedAttributes,
} from "../src/features/sns/message.ts"

describe("message attributes", () => {
  test("each type is checked as SNS checks it", () => {
    assert.equal(attributeProblem({ name: "n", type: "Number", value: "7.5" }), undefined)
    assert.equal(
      attributeProblem({ name: "n", type: "Number", value: "seven" }),
      "n isn't a number.",
    )
    assert.equal(
      attributeProblem({ name: "t", type: "String.Array", value: '["a", 1]' }),
      undefined,
    )
    assert.match(
      attributeProblem({ name: "t", type: "String.Array", value: "a,b" }) ?? "",
      /JSON array/,
    )
    assert.equal(attributeProblem({ name: "b", type: "Binary", value: "aGk=" }), undefined)
    assert.equal(
      attributeProblem({ name: "b", type: "Binary", value: "not base64!" }),
      "b needs base64.",
    )
    assert.equal(attributeProblem({ name: "s", type: "String", value: "" }), "s needs a value.")
    assert.equal(attributeProblem({ name: " ", type: "Number", value: "x" }), undefined)
  })

  test("named rows become the attributes a filter policy reads", () => {
    assert.deepEqual(
      publishedAttributes([
        { name: " kind ", type: "String", value: "paid" },
        { name: "", type: "String", value: "dropped" },
      ]),
      { kind: { type: "String", value: "paid" } },
    )
  })
})

describe("a message per protocol", () => {
  test("needs a JSON object with a default", () => {
    assert.equal(perProtocolProblem('{"default": "d", "sqs": "q"}'), undefined)
    assert.match(perProtocolProblem('{"sqs": "q"}') ?? "", /default/)
    assert.match(perProtocolProblem("[1]") ?? "", /JSON object/)
  })

  test("each protocol gets its own key, else the default", () => {
    const body = '{"default": "d", "sqs": "for queues"}'
    assert.equal(messageFor(body, true, "sqs"), "for queues")
    assert.equal(messageFor(body, true, "lambda"), "d")
    assert.equal(messageFor(body, false, "sqs"), body)
  })
})

test("a JSON body is formatted; text isn't", () => {
  assert.equal(formattedBody('{"a":1}'), '{\n  "a": 1\n}')
  assert.equal(formattedBody("hello"), undefined)
  assert.equal(formattedBody("42"), undefined)
})

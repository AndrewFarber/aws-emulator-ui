// A failed call in words, as every console shows one (src/components/call-failure.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { failureText } from "../src/components/call-failure.ts"

/** An error as the engine's calls throw it: a message, its kind and the instance's code. */
function engineError(message: string, kind?: string, code?: string): Error {
  return Object.assign(new Error(message), { kind, code })
}

test("the instance's message, with its code when the message doesn't say it", () => {
  assert.equal(
    failureText(engineError("No such queue", "notFound", "QueueDoesNotExist")),
    "No such queue (QueueDoesNotExist)",
  )
  assert.equal(
    failureText(engineError("QueueDoesNotExist: gone", "notFound", "QueueDoesNotExist")),
    "QueueDoesNotExist: gone",
  )
})

test("a 501 says the instance doesn't implement the operation", () => {
  assert.equal(
    failureText(engineError("Not Implemented", "unsupported")),
    "Not Implemented The instance doesn't implement this operation.",
  )
})

test("anything that isn't an Error is shown as its text", () => {
  assert.equal(failureText("broken"), "broken")
  assert.equal(failureText(new Error("plain")), "plain")
})

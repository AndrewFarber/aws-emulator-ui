// Keys and values a person edits (components/pairs.ts): tags, metadata, attributes.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { pairsProblem, pairsRecord } from "../src/components/pairs.ts"

describe("pairs", () => {
  test("every key is named, once", () => {
    assert.equal(pairsProblem([{ key: "a", value: "1" }]), undefined)
    assert.equal(pairsProblem([{ key: " ", value: "1" }]), "Every key needs a name.")
    assert.equal(
      pairsProblem([
        { key: "a", value: "1" },
        { key: "a ", value: "2" },
      ]),
      "Keys must differ.",
    )
  })

  test("pairs become a record with trimmed keys", () => {
    assert.deepEqual(pairsRecord([{ key: " owner ", value: "me" }]), { owner: "me" })
  })
})

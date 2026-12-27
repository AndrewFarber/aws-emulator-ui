// How the Start dialog runs a managed instance (src/components/runs-as.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import { runsAsChoice } from "../src/components/runs-as.ts"

test("the person's choice stands while it's offered", () => {
  assert.equal(runsAsChoice("container", ["process", "container"]), "container")
  assert.equal(runsAsChoice("process", ["process", "container"]), "process")
})

test("a choice no longer offered falls back to the first way offered", () => {
  // Docker was chosen, then stopped.
  assert.equal(runsAsChoice("container", ["process"]), "process")
  // The dialog opened before the engine answered, then only Docker was offered.
  assert.equal(runsAsChoice("process", ["container"]), "container")
})

test("nothing offered keeps process, which the engine refuses with its reason", () => {
  assert.equal(runsAsChoice("container", []), "process")
})

// What a change to a secret's tags or staging labels calls for.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  moveStageTo,
  removeStage,
  rotationPending,
  stageProblem,
  tagChanges,
  versionWithStage,
} from "../src/api/secretsmanager/changes.ts"
import type { SecretVersion } from "../src/api/secretsmanager/client.ts"

test("saving tags removes the keys taken out, and puts the new and changed ones", () => {
  const saved = [
    { key: "env", value: "dev" },
    { key: "team", value: "data" },
    { key: "old", value: "x" },
  ]
  const edited = [
    { key: "env", value: "dev" },
    { key: "team", value: "platform" },
    { key: " owner ", value: "me" },
  ]
  assert.deepEqual(tagChanges(saved, edited), {
    put: [
      { key: "team", value: "platform" },
      { key: "owner", value: "me" },
    ],
    remove: ["old"],
  })
})

test("unchanged tags need no call", () => {
  const tags = [{ key: "env", value: "dev" }]
  assert.deepEqual(tagChanges(tags, tags), { put: [], remove: [] })
})

const versions: SecretVersion[] = [
  { id: "v3", stages: ["AWSCURRENT"] },
  { id: "v2", stages: ["AWSPREVIOUS", "blue"] },
  { id: "v1", stages: [] },
]

test("making a version current moves AWSCURRENT from the version that has it", () => {
  assert.equal(versionWithStage(versions, "AWSCURRENT"), "v3")
  assert.deepEqual(moveStageTo(versions, "AWSCURRENT", "v1"), {
    stage: "AWSCURRENT",
    to: "v1",
    from: "v3",
  })
})

test("a label no version has goes on without a version to remove it from", () => {
  assert.deepEqual(moveStageTo(versions, "green", "v1"), { stage: "green", to: "v1" })
})

test("removing a label names only the version it comes off", () => {
  assert.deepEqual(removeStage("blue", "v2"), { stage: "blue", from: "v2" })
})

test("a label must be new to the version, and AWSCURRENT only moves with Make current", () => {
  const v2 = versions[1] as SecretVersion
  assert.equal(stageProblem(v2, "  "), "Enter a label.")
  assert.equal(stageProblem(v2, "blue"), "This version already has blue.")
  assert.equal(stageProblem(v2, "AWSCURRENT"), "AWSCURRENT moves with Make current.")
  assert.equal(stageProblem(v2, "x".repeat(257)), "A label is at most 256 characters.")
  assert.equal(stageProblem(v2, "green"), undefined)
  const full = { id: "v9", stages: Array.from({ length: 20 }, (_, i) => `l${i}`) }
  assert.equal(stageProblem(full, "green"), "A version has at most 20 labels.")
})

test("a rotation is pending while a version has AWSPENDING without AWSCURRENT", () => {
  assert.equal(rotationPending(versions), false)
  assert.equal(rotationPending([...versions, { id: "v4", stages: ["AWSPENDING"] }]), true)
  assert.equal(rotationPending([{ id: "v4", stages: ["AWSCURRENT", "AWSPENDING"] }]), false)
})

import assert from "node:assert/strict"
import { test } from "node:test"

import { EngineError, toErrorData } from "../src/errors.ts"
import { methodInfos } from "../src/protocol.ts"

const byName = new Map(methodInfos().map((m) => [m.name, m]))

test("hello's method list names the methods the app needs", () => {
  for (const name of ["engine.hello", "subscribe", "instances.list", "instances.start", "call"]) {
    assert.ok(byName.has(name as never), `${name} is missing`)
  }
})

test("stopping an instance is destructive", () => {
  assert.equal(byName.get("instances.stop")?.destructive, true)
})

test("only the methods taking a file or folder path are mainOnly", () => {
  const mainOnly = methodInfos()
    .filter((m) => m.mainOnly)
    .map((m) => m.name)
    .sort()
  assert.deepEqual(mainOnly, [
    "assembly.check",
    "assembly.deploy",
    "assembly.strip",
    "s3.download",
    "s3.upload",
  ])
})

test("an engine error keeps its kind and the instance's code", () => {
  const data = toErrorData(new EngineError("instance", "no such bucket", "NoSuchBucket"))
  assert.deepEqual(data, { kind: "instance", message: "no such bucket", code: "NoSuchBucket" })
})

test("an unexpected error has no kind, only its message", () => {
  assert.deepEqual(toErrorData(new Error("boom")), { message: "boom" })
  assert.deepEqual(toErrorData("plain"), { message: "plain" })
})

// A forced deletion waits until the secret leaves the list.

import assert from "node:assert/strict"
import { test } from "node:test"

import { waitUntilUnlisted } from "../src/api/secretsmanager/unlisted.ts"

/** A clock that only moves when the wait sleeps, and the lists each read returns. */
function fakeList(reads: string[][]) {
  let clock = 0
  let calls = 0
  return {
    listNames: async () => {
      const names = reads[Math.min(calls, reads.length - 1)] ?? []
      calls += 1
      return names
    },
    sleep: async (ms: number) => {
      clock += ms
    },
    now: () => clock,
    calls: () => calls,
  }
}

test("a force-deleted secret still listed for a moment is waited out", async () => {
  const list = fakeList([["app/db", "other"], ["app/db", "other"], ["other"]])
  const gone = await waitUntilUnlisted("app/db", list.listNames, list.sleep, list.now)
  assert.equal(gone, true)
  assert.equal(list.calls(), 3)
})

test("a secret already gone needs one read", async () => {
  const list = fakeList([["other"]])
  assert.equal(await waitUntilUnlisted("app/db", list.listNames, list.sleep, list.now), true)
  assert.equal(list.calls(), 1)
})

test("another secret whose name starts the same doesn't keep it waiting", async () => {
  const list = fakeList([["app/db-replica"]])
  assert.equal(await waitUntilUnlisted("app/db", list.listNames, list.sleep, list.now), true)
})

test("a secret that stays listed is given up on at the deadline, quietly", async () => {
  const list = fakeList([["app/db"]])
  const gone = await waitUntilUnlisted("app/db", list.listNames, list.sleep, list.now)
  assert.equal(gone, false)
  assert.ok(list.now() >= 30_000)
  assert.ok(list.now() <= 31_000)
})

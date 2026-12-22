// Against the real aws-emulator, when it's installed: start a managed instance
// through the registry and the watchdog, see it healthy, stop it. It runs in a
// temporary HOME, so it never touches ~/.aws/emulator.

import assert from "node:assert/strict"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import {
  type RealEmulator,
  skipWithoutEmulator,
  startRealEmulator,
} from "./fixtures/real-emulator.ts"

describe("a real emulator", { skip: skipWithoutEmulator }, () => {
  let emulator: RealEmulator

  before(async () => {
    emulator = await startRealEmulator()
  })

  after(async () => {
    await emulator.stop()
  })

  test("starts healthy, with its release and connection", async () => {
    const { instance } = emulator
    assert.match(instance.release ?? "", /^\d+\.\d+\.\d+$/)
    const status = await instance.status()
    assert.equal(status.healthy, true, status.error)
    assert.equal(status.endpoint, `https://127.0.0.1:${instance.port}`)
    const connection = await instance.connection()
    assert.ok(connection.accessKeyId)
    assert.ok(connection.ca.includes("BEGIN CERTIFICATE"))
  })

  test("stops, and empties its run folder", async () => {
    const instance = await emulator.registry.stop(emulator.instance.id)
    assert.equal(instance.process?.status().state, "stopped")
    const dir = join(emulator.home, ".aws", "emulator", instance.id)
    assert.ok(!existsSync(join(dir, "config")), `left: ${existsSync(dir) ? readdirSync(dir) : []}`)
  })
})

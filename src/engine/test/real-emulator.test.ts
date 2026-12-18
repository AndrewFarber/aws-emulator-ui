// Against the real aws-emulator, when it's installed: start a managed instance
// through the registry and the watchdog, see it healthy, stop it. It runs in a
// temporary HOME, so it never touches ~/.aws/emulator.

import assert from "node:assert/strict"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { findBinary } from "../src/instances/binary.ts"
import { Registry } from "../src/instances/registry.ts"
import { freePort, tempDir, waitUntil, watchdog } from "./fixtures/helpers.ts"

const bin = findBinary()

describe("a real emulator", { skip: bin === undefined && "aws-emulator isn't on PATH" }, () => {
  const home = tempDir()
  const savedHome = process.env.HOME
  let registry: Registry
  let port: number

  before(async () => {
    // The emulator writes its run folder under $HOME.
    process.env.HOME = home
    registry = new Registry({ watchdog, home })
    port = await freePort()
  })

  after(async () => {
    await registry.shutdown()
    process.env.HOME = savedHome
  })

  test("starts healthy, with its release and connection", async () => {
    const instance = await registry.start(port)
    assert.match(instance.release ?? "", /^\d+\.\d+\.\d+$/)
    await waitUntil(() => instance.process?.status().state === "running", 60_000)

    const status = await instance.status()
    assert.equal(status.healthy, true, status.error)
    assert.equal(status.endpoint, `https://127.0.0.1:${port}`)
    const connection = await instance.connection()
    assert.ok(connection.accessKeyId)
    assert.ok(connection.ca.includes("BEGIN CERTIFICATE"))
  })

  test("stops, and empties its run folder", async () => {
    const instance = await registry.stop(String(port))
    assert.equal(instance.process?.status().state, "stopped")
    const dir = join(home, ".aws", "emulator", String(port))
    assert.ok(!existsSync(join(dir, "config")), `left: ${existsSync(dir) ? readdirSync(dir) : []}`)
  })
})

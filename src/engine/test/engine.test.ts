// The engine's methods, end to end over a fake emulator.

import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { downloadedCatalogs } from "../src/catalog/catalog.ts"
import { CatalogStore } from "../src/catalog/store.ts"
import { Engine } from "../src/engine.ts"
import type { InstanceLog } from "../src/protocol.ts"
import {
  deployWorker,
  fakeEmulator,
  freePort,
  shellFakes,
  tempDir,
  waitUntil,
  watchdog,
} from "./fixtures/helpers.ts"

const catalogs = fileURLToPath(new URL("../catalogs/", import.meta.url))

function newEngine(notifications: InstanceLog[] = []): Engine {
  return new Engine(
    { version: "test", catalogs, watchdog, deployWorker, bin: fakeEmulator(), home: tempDir() },
    (method, params) => {
      if (method === "instance.log") notifications.push(params as InstanceLog)
    },
  )
}

describe("engine", () => {
  test("hello says whether it can start instances, and lists the catalogs", async () => {
    const hello = await newEngine().request("engine.hello", {})
    assert.ok(hello.ok)
    assert.equal(hello.result.canManage, true)
    assert.deepEqual(hello.result.catalogs, new CatalogStore(catalogs).releases())
    assert.ok(hello.result.catalogs.length > 0)
    assert.equal(hello.result.canDownload, false)
  })

  test("without an app data folder, no catalog downloads", async () => {
    const downloaded = await newEngine().request("catalogs.download", { release: "1.0.1" })
    assert.ok(!downloaded.ok)
    assert.equal(downloaded.error.kind, "unavailable")
  })

  test("an instance uses its release's downloaded catalog (rule 4)", {
    skip: shellFakes,
  }, async () => {
    const appData = tempDir()
    const release = "0.0.0-fake"
    mkdirSync(join(downloadedCatalogs(appData), release), { recursive: true })
    writeFileSync(
      join(downloadedCatalogs(appData), release, "catalog.json"),
      JSON.stringify({ release, source: "abc", services: [], resourceTypes: [] }),
    )
    const engine = new Engine(
      {
        version: "test",
        catalogs,
        appData,
        watchdog,
        deployWorker,
        bin: fakeEmulator(),
        home: tempDir(),
      },
      () => {},
    )
    const hello = await engine.request("engine.hello", {})
    assert.ok(hello.ok)
    assert.equal(hello.result.canDownload, true)
    assert.ok(hello.result.catalogs.includes(release))
    const port = await freePort()
    const started = await engine.request("instances.start", { port })
    assert.ok(started.ok, JSON.stringify(started))
    assert.equal(started.result.catalog, release)
    await engine.shutdown()
  })

  test("instances start, list with their catalog, and stop", { skip: shellFakes }, async () => {
    const engine = newEngine()
    const port = await freePort()
    const started = await engine.request("instances.start", { port })
    assert.ok(started.ok, JSON.stringify(started))
    assert.equal(started.result.id, String(port))
    assert.equal(started.result.ownership, "managed")
    // The fake's release has no catalog: the newest one is assumed.
    assert.equal(started.result.release, "0.0.0-fake")
    assert.match(started.result.catalog, /^\d+\.\d+\.\d+$/)

    const listed = await engine.request("instances.list", {})
    assert.ok(listed.ok)
    assert.deepEqual(
      listed.result.map((i) => i.id),
      [String(port)],
    )
    const stopped = await engine.request("instances.stop", { instance: String(port) })
    assert.ok(stopped.ok)
    assert.equal(stopped.result.process?.state, "stopped")
  })

  test("capture is on for a managed instance, and can't be switched off there (rule 15)", {
    skip: shellFakes,
  }, async () => {
    const engine = newEngine()
    const port = await freePort()
    const started = await engine.request("instances.start", { port })
    assert.ok(started.ok, JSON.stringify(started))
    const listed = await engine.request("inbox.list", { instance: String(port) })
    assert.ok(listed.ok)
    // The fake emulator has no KMS, so capture starts and fails, but it's on.
    assert.notEqual(listed.result.capture.state, "off")
    assert.equal(listed.result.capture.switchable, false)
    const off = await engine.request("inbox.capture", { instance: String(port), on: false })
    assert.ok(!off.ok)
    assert.equal(off.error.kind, "conflict")
    await engine.request("instances.stop", { instance: String(port) })
    const after = await engine.request("inbox.list", { instance: String(port) })
    assert.ok(after.ok)
    assert.equal(after.result.capture.state, "off")
    await engine.shutdown()
  })

  test("capture is off for an external instance until the person switches it on", async () => {
    const engine = newEngine()
    const port = await freePort()
    engine.registry.attach(port)
    const listed = await engine.request("inbox.list", { instance: String(port) })
    assert.ok(listed.ok)
    assert.equal(listed.result.capture.state, "off")
    assert.equal(listed.result.capture.switchable, true)
    assert.deepEqual(listed.result.messages, [])
    const on = await engine.request("inbox.capture", { instance: String(port), on: true })
    assert.ok(on.ok, JSON.stringify(on))
    assert.notEqual(on.result.state, "off")
    await engine.shutdown()
  })

  test("a refused Stop on an external instance leaves its capture on", async () => {
    const engine = newEngine()
    const port = await freePort()
    engine.registry.attach(port)
    await engine.request("inbox.capture", { instance: String(port), on: true })
    const stopped = await engine.request("instances.stop", { instance: String(port) })
    assert.ok(!stopped.ok)
    assert.equal(stopped.error.kind, "conflict")
    const listed = await engine.request("inbox.list", { instance: String(port) })
    assert.ok(listed.ok)
    assert.notEqual(listed.result.capture.state, "off")
    await engine.shutdown()
  })

  test("forgetting an external instance stops its capture", async () => {
    const engine = newEngine()
    const port = await freePort()
    engine.registry.attach(port)
    await engine.request("inbox.capture", { instance: String(port), on: true })
    const forgot = await engine.request("instances.forget", { instance: String(port) })
    assert.ok(forgot.ok, JSON.stringify(forgot))
    engine.registry.attach(port)
    const listed = await engine.request("inbox.list", { instance: String(port) })
    assert.ok(listed.ok)
    assert.equal(listed.result.capture.state, "off")
    await engine.shutdown()
  })

  test("errors come back as values with kinds", async () => {
    const engine = newEngine()
    const cases = [
      [await engine.request("instances.stop", { instance: "1" }), "notFound"],
      [await engine.request("instances.start", { port: 0 }), "invalid"],
      [await engine.request("nope" as never, {} as never), "notFound"],
    ] as const
    for (const [envelope, kind] of cases) {
      assert.equal(envelope.ok, false)
      if (!envelope.ok) {
        assert.equal(envelope.error.kind, kind, envelope.error.message)
      }
    }
  })

  test("services, shapes and resource types come from the instance's catalog", async () => {
    const engine = newEngine()
    const port = await freePort()
    engine.registry.attach(port)
    const instance = String(port)
    const services = await engine.request("services.list", { instance })
    assert.ok(services.ok)
    const listed = services.result.services.map((service) => service.service)
    assert.ok(
      listed.includes("s3") && listed.includes("dynamodb"),
      "every service the release ships",
    )
    const s3 = await engine.request("services.describe", { instance, service: "s3" })
    assert.ok(s3.ok)
    const put = s3.result.operations.find((o) => o.name === "PutBucketCors")
    assert.ok(put?.implemented)
    const shapes = await engine.request("shapes.get", {
      instance,
      service: "s3",
      ids: [put.input ?? ""],
    })
    assert.ok(shapes.ok)
    assert.ok(shapes.result.length > 1, "the input and every shape it reaches")
    const types = await engine.request("resourceTypes.list", { instance })
    assert.ok(types.ok)
    assert.ok(
      types.result.resourceTypes.some((t) => t.resourceType === "AWS::S3::Bucket" && t.created),
    )
  })

  test("log lines reach subscribers, and the kept lines can be read", {
    skip: shellFakes,
  }, async () => {
    const notifications: InstanceLog[] = []
    const engine = newEngine(notifications)
    const port = await freePort()
    const instance = String(port)
    await engine.request("instances.start", { port })
    assert.ok((await engine.request("subscribe", { topic: "instance.log", key: instance })).ok)
    await engine.request("instances.stop", { instance })
    await waitUntil(() =>
      notifications.some((n) => n.lines.some((l) => l.text.includes("emulator stopped"))),
    )

    const logs = await engine.request("instances.logs", { instance, after: -1 })
    assert.ok(logs.ok)
    assert.ok(logs.result.lines.some((line) => line.text.startsWith("AWS Emulator UI: starting")))
    assert.equal(logs.result.lines[0].seq, 0)
    await engine.request("unsubscribe", { topic: "instance.log", key: instance })
  })

  test("a subscription follows an instance started again on its port", {
    skip: shellFakes,
  }, async () => {
    const notifications: InstanceLog[] = []
    const engine = newEngine(notifications)
    const port = await freePort()
    const instance = String(port)
    await engine.request("instances.start", { port })
    assert.ok((await engine.request("subscribe", { topic: "instance.log", key: instance })).ok)
    await engine.request("instances.stop", { instance })
    notifications.length = 0

    await engine.request("instances.start", { port })
    await waitUntil(() =>
      notifications.some((n) =>
        n.lines.some((l) => l.text.startsWith("AWS Emulator UI: starting")),
      ),
    )
    await engine.request("unsubscribe", { topic: "instance.log", key: instance })
    await engine.shutdown()
  })

  test("an external instance has no logs to follow", async () => {
    const engine = newEngine()
    const port = await freePort()
    engine.registry.attach(port)
    const subscribed = await engine.request("subscribe", {
      topic: "instance.log",
      key: String(port),
    })
    assert.equal(subscribed.ok, false)
    // The same kind as stopping or deploying onto one.
    assert.equal(subscribed.ok === false && subscribed.error.kind, "conflict")
  })

  test("shutdown stops managed instances", { skip: shellFakes }, async () => {
    const engine = newEngine()
    const port = await freePort()
    await engine.request("instances.start", { port })
    await engine.shutdown()
    const listed = await engine.request("instances.list", {})
    assert.ok(listed.ok)
    assert.equal(listed.result[0].process?.state, "stopped")
  })
})

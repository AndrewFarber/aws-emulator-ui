// The instances code: logs, the run folder, the binary, the process and its
// watchdog, and the registry.

import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { EngineError } from "../src/errors.ts"
import { parseVersion } from "../src/instances/binary.ts"
import { LogBuffer } from "../src/instances/logs.ts"
import { groupListensOn } from "../src/instances/ports.ts"
import { EmulatorProcess } from "../src/instances/process.ts"
import { Registry } from "../src/instances/registry.ts"
import { checkEndpoint, parseIni, readConnection } from "../src/instances/run-folder.ts"
import {
  alive,
  fakeEmulator,
  freePort,
  shellFakes,
  tempDir,
  waitUntil,
  watchdog,
} from "./fixtures/helpers.ts"

/** Asserts that fn throws an EngineError of the kind. */
async function rejectsWithKind(fn: () => unknown, kind: string): Promise<void> {
  await assert.rejects(
    async () => fn(),
    (error: unknown) => {
      assert.ok(error instanceof EngineError, `not an EngineError: ${error}`)
      assert.equal(error.kind, kind, error.message)
      return true
    },
  )
}

function logText(logs: LogBuffer): string {
  return logs
    .since(-1)
    .map((line) => line.text)
    .join("\n")
}

function newProcess(bin: string, port: number, readyTimeoutMs?: number): EmulatorProcess {
  return new EmulatorProcess({ bin, port, watchdog, ready: async () => {}, readyTimeoutMs })
}

describe("logs", () => {
  test("lines are numbered, a partial line waits, old lines go", () => {
    const logs = new LogBuffer(2)
    logs.write("one\ntw")
    assert.deepEqual(logs.since(-1), [{ seq: 0, text: "one" }])
    logs.write("o\r\nthree\n")
    assert.deepEqual(logs.since(-1), [
      { seq: 1, text: "two" },
      { seq: 2, text: "three" },
    ])
    assert.deepEqual(logs.since(1), [{ seq: 2, text: "three" }])
  })

  test("a line that never ends is cut into 64 KiB pieces", () => {
    const logs = new LogBuffer(10)
    logs.write("x".repeat(64 * 1024 + 10))
    assert.equal(logs.since(-1)[0].text.length, 64 * 1024)
  })

  test("listeners get each batch; epochs differ", () => {
    const logs = new LogBuffer(10)
    const batches: string[][] = []
    const stop = logs.listen((lines) => batches.push(lines.map((l) => l.text)))
    logs.write("a\nb\n")
    stop()
    logs.write("c\n")
    assert.deepEqual(batches, [["a", "b"]])
    assert.notEqual(new LogBuffer(1).epoch, new LogBuffer(1).epoch)
  })
})

describe("run folder and binary", () => {
  test("the version comes from `aws-emulator --version`", () => {
    assert.equal(parseVersion("Version: 1.0.1296\nRelease date: 2026.12.04\n"), "1.0.1296")
    assert.equal(parseVersion("something else"), undefined)
  })

  test("INI files parse into sections", () => {
    const ini = parseIni(
      "# comment\n[default]\nregion = us-east-1\nendpoint_url=https://127.0.0.1:9297\n",
    )
    assert.deepEqual(ini, {
      default: { region: "us-east-1", endpoint_url: "https://127.0.0.1:9297" },
    })
  })

  test("only an HTTPS endpoint on this machine and port is accepted", () => {
    checkEndpoint("https://127.0.0.1:9297", 9297)
    checkEndpoint("https://localhost:9297/", 9297)
    for (const endpoint of [
      "http://127.0.0.1:9297",
      "https://example.com:9297",
      "https://10.0.0.1:9297",
      "https://127.0.0.1:9298",
      "https://127.0.0.1:9297/path",
      "https://user@127.0.0.1:9297",
      "https://127.0.0.1:9297?x=1",
      "not a url",
    ]) {
      assert.throws(() => checkEndpoint(endpoint, 9297), EngineError, endpoint)
    }
  })

  test("the CA is the run folder's own, whatever the config's ca_bundle names", async () => {
    // A container's emulator names the CA's path inside the container (rule 17).
    const dir = tempDir()
    writeFileSync(
      join(dir, "config"),
      "[default]\nregion = eu-west-1\nendpoint_url = https://127.0.0.1:9555\n" +
        "ca_bundle = /home/emulator/.aws/emulator/9555/ca.pem\n",
    )
    writeFileSync(
      join(dir, "emulator_credentials"),
      "[default]\naws_access_key_id = AKIDEXAMPLE\naws_secret_access_key = secret\n",
    )
    writeFileSync(
      join(dir, "ca.pem"),
      "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n",
    )
    const connection = await readConnection(dir, 9555)
    assert.match(connection.ca, /MIIB/)
    assert.equal(connection.endpoint, "https://127.0.0.1:9555")
  })
})

describe("process", { skip: shellFakes }, () => {
  test("starts, runs, refuses a second start, stops, and starts again", async () => {
    const port = await freePort()
    const process = newProcess(fakeEmulator(), port)
    await process.start()
    await waitUntil(() => process.status().state === "running")
    assert.ok(process.status().pid)
    assert.ok(process.status().started)
    await rejectsWithKind(() => process.start(), "conflict")

    await process.stop()
    assert.deepEqual(process.status(), { state: "stopped" })
    const logs = logText(process.logs)
    for (const want of [
      `fake emulator -p ${port} -b 127.0.0.1 --auth on --telemetry off`,
      "telemetry=off",
      "got TERM",
      "AWS Emulator UI: emulator stopped",
    ]) {
      assert.ok(logs.includes(want), `logs miss ${JSON.stringify(want)}:\n${logs}`)
    }
    await rejectsWithKind(() => process.stop(), "conflict")

    await process.start()
    await waitUntil(() => process.status().state === "running")
    await process.stop()
  })

  test("a stop during the first health check ends stopped, not exited", async () => {
    let checking: (() => void) | undefined
    const checked = new Promise<void>((resolve) => {
      checking = resolve
    })
    let answer: (() => void) | undefined
    const process = new EmulatorProcess({
      bin: fakeEmulator(),
      port: await freePort(),
      watchdog,
      ready: () =>
        new Promise<void>((resolve) => {
          answer = resolve
          checking?.()
        }),
    })
    await process.start()
    await checked
    await process.stop()
    // The check answers late: its answer mustn't make a stopped emulator running.
    answer?.()
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.deepEqual(process.status(), { state: "stopped" })
  })

  test("a stop leaves no timer behind to keep Node running", async () => {
    const timers = () =>
      globalThis.process.getActiveResourcesInfo().filter((kind) => kind === "Timeout").length
    const process = newProcess(fakeEmulator(), await freePort())
    await process.start()
    await waitUntil(() => process.status().state === "running")
    const before = timers()
    await process.stop()
    assert.equal(timers(), before)
  })

  test("binds loopback with auth whatever the environment says", async () => {
    globalThis.process.env.EMULATOR_BIND_ADDRESS = "0.0.0.0"
    try {
      const port = await freePort()
      const process = newProcess(fakeEmulator(), port)
      await process.start()
      await waitUntil(() => process.status().state === "running")
      await process.stop()
      assert.ok(logText(process.logs).includes(`-p ${port} -b 127.0.0.1 --auth on --telemetry off`))
    } finally {
      delete globalThis.process.env.EMULATOR_BIND_ADDRESS
    }
  })

  test("a start fails, with why, when the binary can't be run", async () => {
    const bin = join(tempDir(), "aws-emulator")
    writeFileSync(bin, "not executable")
    const process = newProcess(bin, await freePort())
    await rejectsWithKind(() => process.start(), "unavailable")
    assert.equal(process.status().state, "exited")
    assert.match(process.status().error ?? "", /EACCES/)
  })

  test("a start fails when the watchdog ends without a word", { timeout: 10_000 }, async () => {
    const script = join(tempDir(), "silent-watchdog.mjs")
    writeFileSync(script, "process.exit(1)\n")
    const process = new EmulatorProcess({
      bin: fakeEmulator(),
      port: await freePort(),
      watchdog: { node: watchdog.node, script },
      ready: async () => {},
    })
    await rejectsWithKind(() => process.start(), "unavailable")
    assert.equal(process.status().state, "exited")
  })

  test("a start fails when the watchdog writes a line that isn't JSON", async () => {
    const script = join(tempDir(), "garbled-watchdog.mjs")
    writeFileSync(script, 'import { writeSync } from "node:fs"\nwriteSync(3, "not json\\n")\n')
    const process = new EmulatorProcess({
      bin: fakeEmulator(),
      port: await freePort(),
      watchdog: { node: watchdog.node, script },
      ready: async () => {},
    })
    await rejectsWithKind(() => process.start(), "unavailable")
  })

  test("an emulator that exits on its own is exited, with why", async () => {
    const process = newProcess(fakeEmulator({ exitCode: 3, exitAfterMs: 100 }), await freePort())
    await process.start()
    await waitUntil(() => process.status().state === "exited")
    assert.match(process.status().error ?? "", /code 3/)
  })

  test("refuses a port another program holds", async () => {
    const server = createServer().listen(0, "127.0.0.1")
    await new Promise((resolve) => server.once("listening", resolve))
    const port = (server.address() as { port: number }).port
    try {
      const process = newProcess(fakeEmulator(), port)
      await rejectsWithKind(() => process.start(), "conflict")
      assert.equal(process.status().state, "stopped")
    } finally {
      server.close()
    }
  })

  test("a stop finishes even when a helper holds the output pipe", async () => {
    const process = newProcess(fakeEmulator({ holdStdout: true }), await freePort())
    await process.start()
    await waitUntil(() => process.status().state === "running")
    await process.stop()
    assert.equal(process.status().state, "stopped")
    const holder = /holder pid (\d+)/.exec(logText(process.logs))
    if (holder) {
      globalThis.process.kill(Number(holder[1]))
    }
  })

  test("an emulator that ignores SIGTERM is killed after the grace period", async () => {
    globalThis.process.env.EMU_UI_WATCHDOG_GRACE_MS = "300"
    try {
      const process = newProcess(fakeEmulator({ ignoreTerm: true }), await freePort())
      await process.start()
      await waitUntil(() => process.status().state === "running")
      const pid = process.status().pid ?? 0
      await process.stop()
      assert.equal(process.status().state, "stopped")
      assert.equal(alive(pid), false)
    } finally {
      delete globalThis.process.env.EMU_UI_WATCHDOG_GRACE_MS
    }
  })

  // Only Linux's /proc tells who holds a listening socket (ports.ts); elsewhere
  // the check can't tell, and lets the listener pass.
  const linuxOnly = globalThis.process.platform !== "linux" && "only Linux's /proc tells"
  test("never counts another program's listener as its emulator", { skip: linuxOnly }, async () => {
    const port = await freePort()
    const process = newProcess(fakeEmulator({ noListen: true }), port, 1500)
    await process.start()
    // Someone else binds the port after the start; the health check passes.
    const server = createServer().listen(port, "127.0.0.1")
    try {
      await waitUntil(() => process.status().state === "exited", 10_000)
      assert.match(process.status().error ?? "", /not from the emulator AWS Emulator UI started/)
    } finally {
      server.close()
      // A failure leaves it running, and its watchdog would keep this file from exiting.
      if (process.status().state !== "exited") {
        await process.stop().catch(() => {})
      }
    }
  })

  /** Starts the stand-in app in its own process group; resolves with it and its emulator's pid. */
  async function startApp(port: number) {
    const app = spawn(
      globalThis.process.execPath,
      [fileURLToPath(new URL("./fixtures/app.ts", import.meta.url)), fakeEmulator(), String(port)],
      // Its own process group, as a test driver (Playwright) launches the app.
      { stdio: ["ignore", "pipe", "inherit"], detached: true },
    )
    const lines = createInterface({ input: app.stdout })
    const pid = await new Promise<number>((resolve) =>
      lines.on("line", (line) => {
        const match = /emulator pid (\d+)/.exec(line)
        if (match) {
          resolve(Number(match[1]))
        }
      }),
    )
    assert.ok(alive(pid))
    return { app, pid }
  }

  test("the emulator stops when the app is killed", async () => {
    const { app, pid } = await startApp(await freePort())
    app.kill("SIGKILL")
    await waitUntil(() => !alive(pid))
  })

  test("the emulator stops when the app's whole process group is killed", async () => {
    const { app, pid } = await startApp(await freePort())
    // Playwright, a terminal or a service manager may kill the group at once.
    globalThis.process.kill(-(app.pid ?? 0), "SIGKILL")
    await waitUntil(() => !alive(pid))
  })
})

describe("listening sockets", { skip: globalThis.process.platform !== "linux" }, () => {
  test("a process group's listener is found, another's isn't", async () => {
    const server = createServer().listen(0, "127.0.0.1")
    await new Promise((resolve) => server.once("listening", resolve))
    const port = (server.address() as { port: number }).port
    try {
      // This process is in its own group only when run alone; use its group via /proc.
      const pgid = Number(
        (await import("node:fs"))
          .readFileSync("/proc/self/stat", "utf8")
          .split(") ")[1]
          .split(" ")[2],
      )
      assert.equal(await groupListensOn(pgid, port), "yes")
      assert.equal(await groupListensOn(pgid, await freePort()), "no")
    } finally {
      server.close()
    }
  })
})

describe("registry", { skip: shellFakes }, () => {
  function newRegistry(bin = fakeEmulator()): { registry: Registry; home: string } {
    const home = tempDir()
    return { registry: new Registry({ watchdog, bin, home }), home }
  }

  test("a started instance is managed, listed and found", async () => {
    const { registry } = newRegistry()
    const port = await freePort()
    const instance = await registry.start(port)
    assert.equal(instance.ownership, "managed")
    assert.equal(instance.release, "0.0.0-fake")
    assert.equal(registry.get(String(port)), instance)
    const [status] = await Promise.all(registry.all().map((i) => i.status()))
    assert.equal(status.id, String(port))
    assert.equal(status.ownership, "managed")
    assert.equal(status.healthy, false, "the fake writes no run folder")
    await registry.shutdown()
  })

  test("start refuses a port an instance holds", async () => {
    const { registry } = newRegistry()
    const port = await freePort()
    registry.attach(port)
    await rejectsWithKind(() => registry.start(port), "conflict")

    const other = await freePort()
    await registry.start(other)
    await rejectsWithKind(() => registry.start(other), "conflict")
    await registry.shutdown()
  })

  test("start replaces a stopped managed instance", async () => {
    const { registry } = newRegistry()
    const port = await freePort()
    const first = await registry.start(port)
    await registry.stop(String(port))
    const second = await registry.start(port)
    assert.notEqual(second, first)
    assert.equal(second.logs, first.logs, "a port keeps one log across its runs")
    await registry.shutdown()
  })

  test("attach returns the same instance, and refuses a managed one's port", async () => {
    const { registry } = newRegistry()
    const port = await freePort()
    assert.equal(registry.attach(port), registry.attach(port))
    assert.equal(registry.attach(port).ownership, "external")

    const managed = await freePort()
    await registry.start(managed)
    await rejectsWithKind(() => registry.attach(managed), "conflict")
    await registry.shutdown()
  })

  test("discover attaches run folders with a config, on ports not held", async () => {
    const { registry, home } = newRegistry()
    const root = join(home, ".aws", "emulator")
    for (const [name, withConfig] of [
      ["9001", true],
      ["9002", false],
      ["notes", true],
    ] as const) {
      mkdirSync(join(root, name), { recursive: true })
      if (withConfig) {
        writeFileSync(join(root, name, "config"), "[default]\n")
      }
    }
    await registry.discover()
    assert.deepEqual(
      registry.all().map((i) => [i.id, i.ownership]),
      [["9001", "external"]],
    )
  })

  test("discover with no run folders finds nothing", async () => {
    const { registry } = newRegistry()
    await registry.discover()
    assert.deepEqual(registry.all(), [])
  })

  test("forget refuses a running managed instance, and drops a stopped one", async () => {
    const { registry } = newRegistry()
    const port = await freePort()
    await registry.start(port)
    assert.throws(() => registry.forget(String(port)), EngineError)
    await registry.stop(String(port))
    registry.forget(String(port))
    assert.deepEqual(registry.all(), [])
  })

  test("stop and shutdown never stop an external instance", async () => {
    const { registry } = newRegistry()
    const externalPort = await freePort()
    // An emulator someone else started, which the registry only attaches to.
    const outside = newProcess(fakeEmulator(), externalPort)
    await outside.start()
    await waitUntil(() => outside.status().state === "running")
    const external = registry.attach(externalPort)
    const managed = await registry.start(await freePort())

    await rejectsWithKind(() => registry.stop(external.id), "conflict")
    await registry.shutdown()
    assert.equal(managed.process?.status().state, "stopped")
    assert.equal(outside.status().state, "running")
    await outside.stop()
  })

  test("unknown instances, bad ports and a missing binary have kinds", async () => {
    const registry = new Registry({ watchdog, bin: undefined, home: tempDir() })
    assert.throws(
      () => registry.get("1234"),
      (e: unknown) => e instanceof EngineError && e.kind === "notFound",
    )
    assert.throws(
      () => registry.attach(0),
      (e: unknown) => e instanceof EngineError && e.kind === "invalid",
    )
    const savedPath = globalThis.process.env.PATH
    globalThis.process.env.PATH = tempDir()
    try {
      assert.deepEqual(await registry.runsAs(), [], "no binary, and no image to run")
      const port = await freePort()
      await rejectsWithKind(() => registry.start(port), "unavailable")
    } finally {
      globalThis.process.env.PATH = savedPath
    }
  })
})

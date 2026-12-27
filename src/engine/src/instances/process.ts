// One managed aws-emulator, run through the watchdog so it never outlives the app.

import { type ChildProcess, spawn } from "node:child_process"
import { createInterface } from "node:readline"
import type { Readable } from "node:stream"

import { EngineError } from "../errors.ts"
import type { ProcessStatus } from "../protocol.ts"
import { LogBuffer } from "./logs.ts"
import { groupListensOn, portInUse } from "./ports.ts"

/** How to run the watchdog: a Node binary and the watchdog script. */
export interface WatchdogCommand {
  /** A binary that runs Node: `node`, or Electron with ELECTRON_RUN_AS_NODE=1. */
  node: string
  /** The watchdog script (watchdog.ts, or its bundle). */
  script: string
}

export interface ProcessOptions {
  bin: string
  port: number
  watchdog: WatchdogCommand
  /** Resolves when the emulator answers; the process is running from then on. */
  ready: () => Promise<void>
  /** How long a new emulator may take to answer. */
  readyTimeoutMs?: number
  /** The log to write to: the port's earlier run's, so a log view keeps following it. */
  logs?: LogBuffer
}

/** How long a stop waits for the emulator to exit before giving up. */
const stopTimeoutMs = 25_000

/** The arguments every start passes. Flags win over the environment and the
 * emulator's config file, so loopback, auth and no telemetry hold whatever the
 * person has set: EMULATOR_BIND_ADDRESS=0.0.0.0 would expose it to the network. */
export function emulatorArgs(port: number): string[] {
  return ["-p", String(port), "-b", "127.0.0.1", "--auth", "on", "--telemetry", "off"]
}

/** One line the watchdog writes to fd 3. */
interface WatchdogEvent {
  pid?: number
  exit?: number | null
  signal?: string | null
  error?: string
}

/** One line a child wrote to fd 3, as JSON; undefined when it isn't JSON. */
export function parseEvent<Event>(line: string): Event | undefined {
  try {
    return JSON.parse(line) as Event
  } catch {
    return undefined
  }
}

/** A managed instance's emulator, run as a process or in a container. */
export interface ManagedEmulator {
  readonly logs: LogBuffer
  status(): ProcessStatus
  /** Whether it is starting, running or stopping, so the port is taken. */
  active(): boolean
  start(): Promise<void>
  stop(): Promise<void>
}

/** One emulator process AWS Emulator UI started. It can be started again after it stops. */
export class EmulatorProcess implements ManagedEmulator {
  readonly logs: LogBuffer
  private readonly options: ProcessOptions
  private state: ProcessStatus = { state: "stopped" }
  private watchdog?: ChildProcess
  /** Resolves when the current watchdog has exited and its last event is recorded. */
  private exited?: Promise<void>

  constructor(options: ProcessOptions) {
    this.options = options
    this.logs = options.logs ?? new LogBuffer(2000)
  }

  status(): ProcessStatus {
    return { ...this.state }
  }

  /** Whether the process is starting, running or stopping, so the port is taken. */
  active(): boolean {
    return ["starting", "running", "stopping"].includes(this.state.state)
  }

  /** Starts the emulator. Resolves once its process runs; it is running when it answers. */
  async start(): Promise<void> {
    if (this.active()) {
      throw new EngineError("conflict", `the emulator on port ${this.options.port} already runs`)
    }
    // Claim the start before probing the port, so a second start is refused.
    const before = this.state
    this.state = { state: "starting" }
    if (await portInUse(this.options.port)) {
      this.state = before
      throw new EngineError("conflict", `port ${this.options.port} is in use`)
    }
    await this.launch()
    void this.waitReady()
  }

  /** Runs the watchdog; resolves once the emulator's process runs. */
  private launch(): Promise<void> {
    const { bin, port, watchdog } = this.options
    this.logs.write(`AWS Emulator UI: starting ${bin} ${emulatorArgs(port).join(" ")}\n`)
    const child = spawn(watchdog.node, [watchdog.script, bin, ...emulatorArgs(port)], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", EMULATOR_TELEMETRY: "off" },
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      // Its own process group, so killing the app's whole group (as a test
      // driver or service manager may) leaves the watchdog alive to see the
      // pipe close and stop the emulator.
      detached: true,
    })
    this.watchdog = child
    child.stdout?.setEncoding("utf8").on("data", (text: string) => this.logs.write(text))
    child.stderr?.setEncoding("utf8").on("data", (text: string) => this.logs.write(text))

    // The watchdog's events arrive on fd 3, which only the watchdog holds: it
    // closes when the watchdog exits, after its last event. (The emulator's
    // output pipes can stay open longer, held by a helper it started.)
    const events = createInterface({ input: child.stdio[3] as Readable })
    let recordingExit: Promise<void> = Promise.resolve()

    return new Promise((resolve, reject) => {
      // Whether the start has resolved or rejected: a watchdog that ends
      // without saying either still rejects it, when fd 3 closes.
      let settled = false
      const started = () => {
        settled = true
        resolve()
      }
      const failed = (error: string) => {
        settled = true
        reject(new EngineError("unavailable", error))
      }

      this.exited = new Promise((resolveExited) => {
        events.once("close", async () => {
          await recordingExit
          if (this.active()) {
            this.state = { state: "exited", error: "the watchdog ended unexpectedly" }
            this.logs.write(`AWS Emulator UI: ${this.state.error}\n`)
          }
          if (!settled) {
            failed(this.state.error ?? "the watchdog ended unexpectedly")
          }
          resolveExited()
        })
      })

      events.on("line", (line) => {
        const event = parseEvent<WatchdogEvent>(line)
        if (!event) {
          this.logs.write(`AWS Emulator UI: the watchdog wrote a line that isn't JSON: ${line}\n`)
        } else if (event.pid !== undefined) {
          this.state = { state: "starting", pid: event.pid, started: new Date().toISOString() }
          started()
        } else if (event.error !== undefined) {
          this.logs.write(`AWS Emulator UI: start failed: ${event.error}\n`)
          this.state = { state: "exited", error: event.error }
          failed(event.error)
        } else {
          recordingExit = this.onExit(event.exit, event.signal)
        }
      })
      child.once("error", (error) => {
        this.state = { state: "exited", error: error.message }
        failed(`start the watchdog: ${error.message}`)
      })
    })
  }

  /** Records how the emulator ended. */
  private async onExit(code?: number | null, signal?: string | null): Promise<void> {
    if (this.state.state === "stopping" && !this.state.error) {
      this.state = { state: "stopped" }
      this.logs.write("AWS Emulator UI: emulator stopped\n")
      return
    }
    let message = signal ? `exited on ${signal}` : `exited with code ${code}`
    if (code === 0 && !signal) {
      message = "exited on its own"
    }
    if (this.state.state === "starting") {
      message = `failed to start, ${message}`
      if (await portInUse(this.options.port)) {
        message += ` (port ${this.options.port} is in use by another program)`
      }
    }
    this.state = { state: "exited", error: this.state.error || message }
    this.logs.write(`AWS Emulator UI: emulator ${this.state.error}\n`)
  }

  /** Moves from starting to running once the emulator answers; stops one that never does. */
  private async waitReady(): Promise<void> {
    const deadline = Date.now() + (this.options.readyTimeoutMs ?? 60_000)
    let lastError: unknown
    while (this.state.state === "starting") {
      await sleep(250)
      if (this.state.state !== "starting") {
        return
      }
      try {
        await this.options.ready()
        await this.checkOwnsPort()
        // A stop (or an exit) during the check wins: it isn't starting any more.
        if (this.state.state !== "starting") {
          return
        }
        this.state = { ...this.state, state: "running" }
        this.logs.write("AWS Emulator UI: emulator is healthy\n")
        return
      } catch (error) {
        lastError = error
      }
      if (Date.now() > deadline) {
        const reason = lastError instanceof Error ? lastError.message : String(lastError)
        this.state = { ...this.state, error: `not healthy in time: ${reason}` }
        await this.stop().catch(() => {})
        return
      }
    }
  }

  /**
   * Makes sure the emulator answering is the one AWS Emulator UI started: a process
   * in its group must hold the listening socket, where the system can tell.
   * Otherwise one someone else started on the port, between the port check and
   * our child's bind, would pass for ours.
   */
  private async checkOwnsPort(): Promise<void> {
    const pid = this.state.pid
    if (pid === undefined) {
      return
    }
    const listening = await groupListensOn(pid, this.options.port)
    if (listening === "no") {
      throw new Error(
        `port ${this.options.port} answers, but not from the emulator AWS Emulator UI started (pid ${pid})`,
      )
    }
  }

  /** Stops the emulator: the watchdog sends SIGTERM, then SIGKILL after its grace period. */
  async stop(): Promise<void> {
    const watchdog = this.watchdog
    if (!watchdog || !this.active()) {
      throw new EngineError("conflict", `no emulator runs on port ${this.options.port}`)
    }
    if (this.state.state !== "stopping") {
      this.state = { ...this.state, state: "stopping" }
      this.logs.write("AWS Emulator UI: stopping emulator\n")
      watchdog.stdin?.end()
    }
    // Cleared once the race is over: a pending timer would keep Node running
    // for the whole timeout after every stop.
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), stopTimeoutMs)
    })
    const finished = await Promise.race([this.exited?.then(() => true), timedOut])
    clearTimeout(timer)
    if (!finished) {
      // SIGKILL can't be ignored, so this shouldn't happen. Don't leave the
      // watchdog behind; say the emulator may still run.
      watchdog.kill("SIGKILL")
      throw new EngineError(
        "unavailable",
        `the emulator on port ${this.options.port} didn't stop in time`,
      )
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

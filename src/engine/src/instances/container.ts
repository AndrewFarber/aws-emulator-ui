// One managed aws-emulator in a container (ontology rule 17). The engine runs
// `docker run --interactive` and holds the pipe to its stdin: when the app
// ends, however it ended, the pipe closes, Docker closes the container's
// stdin, and the image's entrypoint stops the emulator. No watchdog: the
// container isn't in the app's process group, and needs none.

import { type ChildProcess, spawn } from "node:child_process"
import { mkdir } from "node:fs/promises"

import { EngineError } from "../errors.ts"
import type { ProcessStatus } from "../protocol.ts"
import {
  containerArgs,
  containerName,
  dockerCommand,
  ensureImage,
  type PortRange,
} from "./docker.ts"
import { dockerEnv } from "./docker-binary.ts"
import { LogBuffer } from "./logs.ts"
import { portInUse } from "./ports.ts"
import type { ManagedEmulator } from "./process.ts"

export interface ContainerOptions {
  /** The docker binary. */
  docker: string
  /** The folder holding the image's Dockerfile, entrypoint and release.json. */
  imageDir: string
  port: number
  /** The instance's run folder on this machine. */
  runDir: string
  /** The ports its resource endpoints listen on. */
  listener: PortRange
  /** The pid of the engine that owns it, for its label. */
  owner: number
  /** "uid:gid" to run as, on rootful Docker on Linux. */
  user?: string
  /** Resolves when the emulator answers; the container is running from then on. */
  ready: () => Promise<void>
  /** How long a new emulator may take to answer, once its image is built. */
  readyTimeoutMs?: number
  /** The log to write to: the port's earlier run's, so a log view keeps following it. */
  logs?: LogBuffer
}

/** How long a stop waits for the container to end before removing it by force. */
const stopTimeoutMs = 25_000

/** One container AWS Emulator UI started. It can be started again after it stops. */
export class EmulatorContainer implements ManagedEmulator {
  readonly logs: LogBuffer
  readonly listener: PortRange
  private readonly options: ContainerOptions
  private state: ProcessStatus = { state: "stopped" }
  private client?: ChildProcess
  /** Resolves when the current docker client has exited and its exit is recorded. */
  private exited?: Promise<void>
  /** A start that hasn't run `docker run` yet (it may be building the image), and how to cancel it. */
  private preparing?: { cancel: AbortController; done: Promise<void> }

  constructor(options: ContainerOptions) {
    this.options = options
    this.listener = options.listener
    this.logs = options.logs ?? new LogBuffer(2000)
  }

  status(): ProcessStatus {
    return { ...this.state }
  }

  active(): boolean {
    return ["starting", "running", "stopping"].includes(this.state.state)
  }

  /**
   * Starts the container, building its image first if Docker doesn't have it.
   * Resolves once the docker client runs; it is running when the emulator answers.
   */
  async start(): Promise<void> {
    const { port } = this.options
    if (this.active()) {
      throw new EngineError("conflict", `the emulator on port ${port} already runs`)
    }
    // Claim the start before the first await, so a second start is refused.
    const before = this.state
    this.state = { state: "starting" }
    const cancel = new AbortController()
    let prepared = () => {}
    const done = new Promise<void>((resolve) => {
      prepared = resolve
    })
    this.preparing = { cancel, done }
    try {
      if (await portInUse(port)) {
        this.state = before
        throw new EngineError("conflict", `port ${port} is in use`)
      }
      // Made here, so Docker doesn't make it (as root, on rootful Docker).
      await mkdir(this.options.runDir, { recursive: true })
      const write = (text: string) => this.logs.write(text)
      const { docker, imageDir } = this.options
      const image = await ensureImage(docker, imageDir, write, cancel.signal)
      if (cancel.signal.aborted) {
        this.stoppedBeforeLaunch()
        return
      }
      this.launch(image)
    } catch (error) {
      if (cancel.signal.aborted) {
        this.stoppedBeforeLaunch()
        return
      }
      if (this.state.state === "starting") {
        const reason = error instanceof Error ? error.message : String(error)
        this.state = { state: "exited", error: reason }
        this.logs.write(`AWS Emulator UI: start failed: ${reason}\n`)
      }
      throw error
    } finally {
      this.preparing = undefined
      prepared()
    }
    void this.waitReady()
  }

  /** Records a start that a stop ended before `docker run`. */
  private stoppedBeforeLaunch(): void {
    this.state = { state: "stopped" }
    this.logs.write("AWS Emulator UI: stopped before the container started\n")
  }

  /** Runs `docker run`; the container's output goes to the log. */
  private launch(image: string): void {
    const { docker, port, runDir, listener, owner, user } = this.options
    const args = containerArgs({ port, listener, image, runDir, owner, user })
    this.logs.write(`AWS Emulator UI: starting ${docker} ${args.join(" ")}\n`)
    const client = spawn(docker, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: dockerEnv(docker),
    })
    this.client = client
    this.state = { state: "starting", started: new Date().toISOString() }
    client.stdout?.setEncoding("utf8").on("data", (text: string) => this.logs.write(text))
    client.stderr?.setEncoding("utf8").on("data", (text: string) => this.logs.write(text))
    // A stop ends stdin on purpose; an error writing to it means the client is gone.
    client.stdin?.on("error", () => {})
    this.exited = new Promise((resolve) => {
      client.once("error", (error) => {
        this.state = { state: "exited", error: `start docker: ${error.message}` }
        this.logs.write(`AWS Emulator UI: ${this.state.error}\n`)
        resolve()
      })
      client.once("exit", (code, signal) => {
        this.onExit(code, signal)
        resolve()
      })
    })
  }

  /** Records how the container ended. */
  private onExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.state.state === "stopping" && !this.state.error) {
      this.state = { state: "stopped" }
      this.logs.write("AWS Emulator UI: container stopped\n")
      return
    }
    let message = signal ? `exited on ${signal}` : `exited with code ${code}`
    if (code === 0 && !signal) {
      message = "exited on its own"
    }
    if (this.state.state === "starting") {
      message = `failed to start, ${message}`
    }
    this.state = { state: "exited", error: this.state.error || message }
    this.logs.write(`AWS Emulator UI: container ${this.state.error}\n`)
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
   * Stops the container: closing stdin makes its entrypoint stop the emulator.
   * One that doesn't end in time is removed by force.
   */
  async stop(): Promise<void> {
    const preparing = this.preparing
    if (preparing) {
      // Not running yet: cancel the start (and the image's build), and wait for it to end.
      this.state = { state: "stopping" }
      this.logs.write("AWS Emulator UI: stopping before the container starts\n")
      preparing.cancel.abort()
      await preparing.done
      return
    }
    const client = this.client
    if (!client || !this.active()) {
      throw new EngineError("conflict", `no emulator runs on port ${this.options.port}`)
    }
    if (this.state.state !== "stopping") {
      this.state = { ...this.state, state: "stopping" }
      this.logs.write("AWS Emulator UI: stopping container\n")
      client.stdin?.end()
    }
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), stopTimeoutMs)
    })
    const finished = await Promise.race([this.exited?.then(() => true), timedOut])
    clearTimeout(timer)
    if (!finished) {
      const name = containerName(this.options.port)
      await dockerCommand(this.options.docker, ["rm", "--force", name]).catch(() => {})
      client.kill("SIGKILL")
      throw new EngineError(
        "unavailable",
        `the container on port ${this.options.port} didn't stop in time; it was removed`,
      )
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

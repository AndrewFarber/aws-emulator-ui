// Runs slipwork-engine and talks JSON-RPC 2.0 to it over stdin and stdout,
// one JSON object per line.

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process"
import { createInterface } from "node:readline"

import type { EngineEvent, EngineNotification, Envelope } from "../../frontend/src/api/bridge"
import type { MethodName, Methods } from "../../frontend/src/api/types"

/** How long close waits for the engine to stop its managed instances. */
const closeTimeoutMs = 35_000

/** JSON-RPC's code for an internal error, used when the engine is gone. */
const internalErrorCode = -32603

type Pending = (envelope: Envelope<unknown>) => void

/** A message the engine writes: a response (with an id) or a notification. */
interface EngineMessage {
  id?: number
  result?: unknown
  error?: { code: number; message: string; data?: never }
  method?: string
  params?: unknown
}

export class EngineClient {
  private readonly command: string
  private readonly args: string[]
  private process?: ChildProcessWithoutNullStreams
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private restarts = 0
  private closing = false
  private readonly notificationListeners = new Set<(n: EngineNotification) => void>()
  private readonly eventListeners = new Set<(e: EngineEvent) => void>()

  /** command is the slipwork-engine binary; args are passed to it. */
  constructor(command: string, args: string[]) {
    this.command = command
    this.args = args
  }

  /** Starts the engine. */
  start(): void {
    const child = spawn(this.command, this.args, { stdio: ["pipe", "pipe", "pipe"] })
    this.process = child

    const lines = createInterface({ input: child.stdout })
    lines.on("line", (line) => this.receive(line))
    child.stderr.on("data", (chunk: Buffer) => {
      process.stderr.write(`[engine] ${chunk.toString()}`)
    })
    child.on("error", (err) => {
      console.error(`slipwork: couldn't run ${this.command}: ${err.message}`)
    })
    child.on("exit", (code, signal) => this.exited(code, signal))
  }

  /** Calls a method and resolves with its outcome; it never rejects. */
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Envelope<Methods[M]["result"]>> {
    const child = this.process
    if (!child || child.exitCode !== null) {
      return Promise.resolve(failure("the engine isn't running"))
    }
    const id = this.nextId++
    const message = JSON.stringify({ jsonrpc: "2.0", id, method, params })
    return new Promise((resolve) => {
      this.pending.set(id, resolve as Pending)
      child.stdin.write(`${message}\n`)
    })
  }

  onNotification(listener: (n: EngineNotification) => void): void {
    this.notificationListeners.add(listener)
  }

  onEvent(listener: (e: EngineEvent) => void): void {
    this.eventListeners.add(listener)
  }

  /**
   * Stops the engine: closing its stdin makes it stop the instances it
   * manages and exit. If it takes too long, it is killed.
   */
  async close(): Promise<void> {
    this.closing = true
    const child = this.process
    if (!child || child.exitCode !== null) {
      return
    }
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()))
    child.stdin.end()
    const timeout = new Promise<"timeout">((resolve) =>
      setTimeout(() => resolve("timeout"), closeTimeoutMs),
    )
    if ((await Promise.race([exited, timeout])) === "timeout") {
      console.error("slipwork: the engine didn't stop in time; killing it")
      child.kill("SIGKILL")
    }
  }

  private receive(line: string): void {
    let message: EngineMessage
    try {
      message = JSON.parse(line) as EngineMessage
    } catch {
      console.error(`slipwork: the engine wrote a line that isn't JSON: ${line}`)
      return
    }

    if (message.id !== undefined && message.id !== null) {
      const resolve = this.pending.get(message.id)
      this.pending.delete(message.id)
      if (!resolve) {
        return
      }
      resolve(
        message.error ? { ok: false, error: message.error } : { ok: true, result: message.result },
      )
      return
    }
    if (message.method) {
      for (const listener of this.notificationListeners) {
        listener(message as EngineNotification)
      }
    }
  }

  /** Fails every waiting request, then restarts the engine once if it crashed. */
  private exited(code: number | null, signal: NodeJS.Signals | null): void {
    for (const resolve of this.pending.values()) {
      resolve(failure("the engine stopped"))
    }
    this.pending.clear()
    if (this.closing) {
      return
    }

    console.error(`slipwork: the engine exited (code ${code}, signal ${signal})`)
    if (this.restarts >= 1) {
      this.emit("failed")
      return
    }
    this.restarts++
    this.start()
    this.emit("restarted")
  }

  private emit(event: EngineEvent): void {
    for (const listener of this.eventListeners) {
      listener(event)
    }
  }
}

function failure(message: string): Envelope<never> {
  return { ok: false, error: { code: internalErrorCode, message } }
}

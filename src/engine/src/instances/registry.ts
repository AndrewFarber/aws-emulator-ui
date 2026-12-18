// The instances the engine knows, by ID: the only place instances are created.
// It enforces one instance per port, never stops or replaces an external
// instance, and on shutdown stops managed instances only (ontology rule 1).

import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"

import { EngineError } from "../errors.ts"
import type { InstanceID, InstanceStatus, Ownership } from "../protocol.ts"
import { findBinary, readVersion } from "./binary.ts"
import type { LogBuffer } from "./logs.ts"
import { EmulatorProcess, type WatchdogCommand } from "./process.ts"
import {
  type Connection,
  checkHealth,
  readConnection,
  runDir,
  runRoot,
  runStamp,
} from "./run-folder.ts"

/** An instance's status before the catalog adds which release's catalog it uses. */
export type InstanceReport = Omit<InstanceStatus, "catalog">

/** One AWS Emulator, managed or external. */
export class Instance {
  readonly port: number
  readonly id: InstanceID
  readonly runDir: string
  /** Runs a managed instance; undefined for an external one. */
  readonly process?: EmulatorProcess
  /** The release, read from the binary; undefined for an external instance. */
  release?: string
  private cached?: { stamp: string; connection: Connection }

  constructor(port: number, runDir: string, process?: EmulatorProcess) {
    this.port = port
    this.id = String(port)
    this.runDir = runDir
    this.process = process
  }

  get ownership(): Ownership {
    return this.process ? "managed" : "external"
  }

  /** A managed instance's output; undefined for an external one. */
  get logs(): LogBuffer | undefined {
    return this.process?.logs
  }

  /**
   * How to reach the instance's current run. Read again whenever the run
   * folder changes: an emulator restarted on the same port has new keys.
   */
  async connection(): Promise<Connection> {
    const stamp = await runStamp(this.runDir)
    if (this.cached?.stamp !== stamp) {
      this.cached = { stamp, connection: await readConnection(this.runDir, this.port) }
    }
    return this.cached.connection
  }

  /** The instance's status, after checking its health. */
  async status(): Promise<InstanceReport> {
    const report: InstanceReport = {
      id: this.id,
      port: this.port,
      ownership: this.ownership,
      release: this.release,
      process: this.process?.status(),
      healthy: false,
      runDir: this.runDir,
    }
    try {
      const connection = await this.connection()
      report.endpoint = connection.endpoint
      report.region = connection.region
      await checkHealth(connection)
      report.healthy = true
    } catch (error) {
      report.error = error instanceof Error ? error.message : String(error)
    }
    return report
  }
}

export interface RegistryOptions {
  watchdog: WatchdogCommand
  /** The aws-emulator binary; found on PATH when not given. */
  bin?: string
  /** The home folder whose ~/.aws/emulator holds the run folders. */
  home?: string
  readyTimeoutMs?: number
  stopTimeoutMs?: number
}

export class Registry {
  private readonly options: RegistryOptions
  private readonly instances = new Map<InstanceID, Instance>()

  constructor(options: RegistryOptions) {
    this.options = options
  }

  /** The aws-emulator binary to run, if there is one. */
  private binary(): string | undefined {
    return this.options.bin ?? findBinary()
  }

  /** Whether an emulator binary is here, so instances can be started. */
  canManage(): boolean {
    return this.binary() !== undefined
  }

  /**
   * Starts a managed instance on port. A stopped managed instance on the port
   * is replaced; anything else holding it is a conflict.
   */
  async start(port: number): Promise<Instance> {
    checkPort(port)
    const bin = this.binary()
    if (!bin) {
      throw new EngineError("unavailable", "aws-emulator isn't installed: it isn't on PATH")
    }
    const id = String(port)
    const existing = this.instances.get(id)
    if (existing && (existing.ownership === "external" || existing.process?.active())) {
      throw new EngineError(
        "conflict",
        `port ${port} is held by instance ${id} (${existing.ownership})`,
      )
    }
    const dir = runDir(port, this.options.home)
    let instance: Instance
    const process = new EmulatorProcess({
      bin,
      port,
      watchdog: this.options.watchdog,
      ready: async () => checkHealth(await instance.connection()),
      readyTimeoutMs: this.options.readyTimeoutMs,
      stopTimeoutMs: this.options.stopTimeoutMs,
      // The stopped instance's log, so the app's log view follows the new run.
      logs: existing?.logs,
    })
    instance = new Instance(port, dir, process)
    // Hold the port before the first await, so a second start is refused.
    this.instances.set(id, instance)
    try {
      await process.start()
    } catch (error) {
      if (existing) {
        this.instances.set(id, existing)
      } else {
        this.instances.delete(id)
      }
      throw error
    }
    instance.release = await readVersion(bin)
    return instance
  }

  /**
   * The external instance on port, added if the registry doesn't hold it. It
   * need not be running yet; its status says whether it answers.
   */
  attach(port: number): Instance {
    checkPort(port)
    const id = String(port)
    const existing = this.instances.get(id)
    if (existing) {
      if (existing.ownership === "external") {
        return existing
      }
      throw new EngineError("conflict", `port ${port} is held by a managed instance`)
    }
    const instance = new Instance(port, runDir(port, this.options.home))
    this.instances.set(id, instance)
    return instance
  }

  /**
   * Attaches every emulator whose run folder holds a config, on ports the
   * registry doesn't hold yet. Each emulator writes its run folder when it
   * starts and empties it when it stops.
   */
  async discover(): Promise<void> {
    const root = runRoot(this.options.home)
    const names = await readdir(root).catch(() => [] as string[])
    for (const name of names) {
      if (!/^\d+$/.test(name) || this.instances.has(name)) {
        continue
      }
      const config = await stat(join(root, name, "config")).catch(() => undefined)
      if (config?.isFile()) {
        this.attach(Number(name))
      }
    }
  }

  /** The instance with the ID, or a notFound error. */
  get(id: InstanceID): Instance {
    const instance = this.instances.get(id)
    if (!instance) {
      throw new EngineError("notFound", `no instance ${id}`)
    }
    return instance
  }

  /** Every instance, by port. */
  all(): Instance[] {
    return [...this.instances.values()].sort((a, b) => a.port - b.port)
  }

  /** Every instance's status, by port, health checked at the same time. */
  list(): Promise<InstanceReport[]> {
    return Promise.all(this.all().map((instance) => instance.status()))
  }

  /** Stops a managed instance. An external instance is never stopped. */
  async stop(id: InstanceID): Promise<Instance> {
    const instance = this.get(id)
    if (!instance.process) {
      throw new EngineError("conflict", `instance ${id} is external: slipwork never stops it`)
    }
    await instance.process.stop()
    return instance
  }

  /** Removes an instance. An external one keeps running; a managed one must be stopped first. */
  forget(id: InstanceID): void {
    const instance = this.get(id)
    if (instance.process?.active()) {
      throw new EngineError("conflict", `instance ${id} runs: stop it before forgetting it`)
    }
    this.instances.delete(id)
  }

  /** Stops every managed instance at once; external ones keep running. */
  async shutdown(): Promise<void> {
    const running = this.all().filter((instance) => instance.process?.active())
    await Promise.allSettled(running.map((instance) => instance.process?.stop()))
  }
}

/** Refuses a port that isn't a TCP port number. */
function checkPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EngineError("invalid", `${port} isn't a port number`)
  }
}

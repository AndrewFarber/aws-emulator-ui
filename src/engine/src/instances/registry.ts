// The instances the engine knows, by ID: the only place instances are created.
// It enforces one instance per port, never stops or replaces an external
// instance, and on shutdown stops managed instances only (ontology rule 1).

import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"

import { EngineError } from "../errors.ts"
import type { InstanceID, InstanceStatus, Ownership, RunsAs } from "../protocol.ts"
import { findBinary, readVersion } from "./binary.ts"
import { EmulatorContainer } from "./container.ts"
import {
  checkNameFree,
  containerUser,
  type DockerInfo,
  dockerInfo,
  ListenerRanges,
  type PortRange,
  quickInfoTimeoutMs,
  readContainerRelease,
  removeOrphans,
} from "./docker.ts"
import { findDocker } from "./docker-binary.ts"
import type { LogBuffer } from "./logs.ts"
import { EmulatorProcess, type ManagedEmulator, type WatchdogCommand } from "./process.ts"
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
  /** Runs a managed instance, as a process or in a container; undefined for an external one. */
  readonly process?: ManagedEmulator
  /** The release, from the binary or the image; undefined for an external instance. */
  release?: string
  private cached?: { stamp: string; connection: Connection }

  constructor(port: number, runDir: string, process?: ManagedEmulator) {
    this.port = port
    this.id = String(port)
    this.runDir = runDir
    this.process = process
  }

  get ownership(): Ownership {
    return this.process ? "managed" : "external"
  }

  /** How a managed instance runs; undefined for an external one. */
  get runsAs(): RunsAs | undefined {
    if (!this.process) {
      return undefined
    }
    return this.process instanceof EmulatorContainer ? "container" : "process"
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
      runsAs: this.runsAs,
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
  /** The docker binary; found on PATH or at a known install path when not given. */
  docker?: string
  /**
   * The folder holding the container image's Dockerfile, entrypoint and
   * release.json (the app's dist/container: src/engine/container, with src/engine/release.json
   * copied in by src/desktop/build.mjs). Without it, no instance runs in a container.
   */
  imageDir?: string
  /** The pid that owns the containers this registry starts: the engine's own when not given. */
  owner?: number
}

export class Registry {
  private readonly options: RegistryOptions
  private readonly instances = new Map<InstanceID, Instance>()
  /** The listener ranges picked for containers that aren't started yet. */
  private readonly listenerRanges = new ListenerRanges()
  /** The removal of leftover containers in progress, which every caller shares. */
  private orphanRemoval?: Promise<string[]>

  constructor(options: RegistryOptions) {
    this.options = options
  }

  /** The aws-emulator binary to run, if there is one. */
  private binary(): string | undefined {
    return this.options.bin ?? findBinary()
  }

  /** The docker binary to run, if there is one. */
  private docker(): string | undefined {
    return this.options.docker ?? findDocker()
  }

  /**
   * The docker binary, when this registry has an image to run and Docker
   * answers quickly (a hello asks), running Linux containers (the image is Linux's).
   */
  private async answeringDocker(): Promise<{ docker: string; info: DockerInfo } | undefined> {
    const docker = this.docker()
    if (!this.options.imageDir || !docker) {
      return undefined
    }
    const info = await dockerInfo(docker, quickInfoTimeoutMs)
    return info?.osType === "linux" ? { docker, info } : undefined
  }

  /**
   * Removes the containers an app labelled whose app no longer runs. A call
   * while a removal runs shares it: two would race to remove the same container.
   */
  private removeOrphans(docker: string): Promise<string[]> {
    if (!this.orphanRemoval) {
      this.orphanRemoval = removeOrphans(docker).finally(() => {
        this.orphanRemoval = undefined
      })
    }
    return this.orphanRemoval
  }

  /** The listener ranges of the containers that run (or are starting, or stopping). */
  private containerRanges(): PortRange[] {
    return this.all()
      .map((other) => other.process)
      .filter((other) => other instanceof EmulatorContainer && other.active())
      .map((other) => (other as EmulatorContainer).listener)
  }

  /**
   * How this machine can run a managed instance: as a process when an
   * aws-emulator binary is here, in a container when Docker answers.
   */
  async runsAs(): Promise<RunsAs[]> {
    const ways: RunsAs[] = []
    if (this.binary() !== undefined) {
      ways.push("process")
    }
    if (await this.answeringDocker()) {
      ways.push("container")
    }
    return ways
  }

  /**
   * Removes the containers an app labelled whose app no longer runs (rule 17);
   * resolves with their names, or none when Docker doesn't answer.
   */
  async removeOrphanContainers(): Promise<string[]> {
    const answering = await this.answeringDocker()
    if (!answering) {
      return []
    }
    return this.removeOrphans(answering.docker)
  }

  /**
   * Starts a managed instance on port, as a process unless runsAs says
   * otherwise. A stopped managed instance on the port is replaced; anything
   * else holding it is a conflict.
   */
  async start(port: number, runsAs: RunsAs = "process"): Promise<Instance> {
    checkPort(port)
    // The renderer sends it: a value it doesn't know mustn't start a process.
    if (runsAs !== "process" && runsAs !== "container") {
      throw new EngineError(
        "invalid",
        `an instance runs as a process or a container, not ${runsAs}`,
      )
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
    let instance: Instance | undefined
    const ready = async () => {
      if (!instance) {
        throw new EngineError("unavailable", `instance ${id} isn't registered yet`)
      }
      await checkHealth(await instance.connection())
    }
    // The stopped instance's log, so the app's log view follows the new run.
    const logs = existing?.logs
    let emulator: ManagedEmulator
    let release: () => Promise<string | undefined>
    if (runsAs === "container") {
      const container = await this.container(port, dir, ready, logs)
      emulator = container.emulator
      release = async () => container.release
    } else {
      const bin = this.binary()
      if (!bin) {
        throw new EngineError("unavailable", "aws-emulator isn't installed: it isn't on PATH")
      }
      emulator = new EmulatorProcess({ bin, port, watchdog: this.options.watchdog, ready, logs })
      release = () => readVersion(bin)
    }
    try {
      // Checked again: the container's setup awaited, and another start may have taken the port.
      const holder = this.instances.get(id)
      if (holder && holder !== existing) {
        throw new EngineError("conflict", `port ${port} is held by instance ${id}`)
      }
      instance = new Instance(port, dir, emulator)
      // Hold the port before the next await, so a second start is refused.
      this.instances.set(id, instance)
      try {
        await emulator.start()
      } catch (error) {
        if (existing) {
          this.instances.set(id, existing)
        } else {
          this.instances.delete(id)
        }
        throw error
      }
    } finally {
      // Started, a container's range is taken by the container; failed, it is free again.
      if (emulator instanceof EmulatorContainer) {
        this.listenerRanges.release(emulator.listener)
      }
    }
    instance.release = await release()
    return instance
  }

  /**
   * A container for the instance on port (rule 17), not started yet, and its
   * image's release. Its listener range stays reserved until start releases it.
   */
  private async container(
    port: number,
    dir: string,
    ready: () => Promise<void>,
    logs?: LogBuffer,
  ): Promise<{ emulator: EmulatorContainer; release: string }> {
    const imageDir = this.options.imageDir
    if (!imageDir) {
      throw new EngineError("unavailable", "this app has no container image to run")
    }
    const docker = this.docker()
    if (!docker) {
      throw new EngineError(
        "unavailable",
        "Docker isn't installed: no docker on PATH or where Docker installs it",
      )
    }
    const info = await dockerInfo(docker)
    if (!info) {
      throw new EngineError("unavailable", "Docker doesn't answer: is it running?")
    }
    if (info.osType !== "linux") {
      throw new EngineError(
        "unavailable",
        `Docker runs ${info.osType} containers; switch it to Linux containers`,
      )
    }
    // A leftover holding this port's container name would make `docker run` fail.
    await this.removeOrphans(docker)
    await checkNameFree(docker, port)
    const { release } = readContainerRelease(imageDir)
    // The last await: once reserved, the range is released only by start.
    const listener = await this.listenerRanges.reserve(port, () => this.containerRanges())
    const emulator = new EmulatorContainer({
      docker,
      imageDir,
      port,
      runDir: dir,
      listener,
      owner: this.options.owner ?? process.pid,
      user: containerUser(info),
      ready,
      logs,
    })
    return { emulator, release }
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

  /** Stops a managed instance. An external instance is never stopped. */
  async stop(id: InstanceID): Promise<Instance> {
    const instance = this.get(id)
    if (!instance.process) {
      throw new EngineError(
        "conflict",
        `instance ${id} is external: AWS Emulator UI never stops it`,
      )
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

// Docker, through its own CLI: whether it's here and how it runs, the image a
// container instance runs, a container's arguments, and the containers an
// ended app left behind (ontology rule 17).

import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { EngineError } from "../errors.ts"
import { dockerEnv } from "./docker-binary.ts"
import { portInUse } from "./ports.ts"

/** The label naming the app (its engine's pid) that owns a container. */
export const ownerLabel = "aws-emulator-ui.owner"

/** The label naming a container's instance, by its port. */
export const portLabel = "aws-emulator-ui.port"

/** The image's name; its tag is the release. */
export const imageName = "aws-emulator-ui/aws-emulator"

/** The home folder inside the image (its Dockerfile makes it). */
export const containerHome = "/home/emulator"

/** How many ports a container's resource endpoints get. */
export const listenerPortCount = 10

/**
 * Where listener ranges are looked for: below every system's ephemeral ports
 * (Linux's start at 32768, macOS's and Windows' at 49152), so a port the system
 * hands out on its own doesn't take one later.
 */
const listenerSearch = { from: 28000, to: 32767 }

/** How long a quick docker command may take. */
const commandTimeoutMs = 10_000

/**
 * How long `docker info` may take when a hello asks it (runsAs): a daemon
 * that's starting, or one DOCKER_HOST names that doesn't answer, mustn't hold
 * the app up. A start waits commandTimeoutMs: a slow Docker still answers.
 */
export const quickInfoTimeoutMs = 3_000

/** What the engine needs to know about the Docker daemon. */
export interface DockerInfo {
  /** Rootless Docker runs containers as the person's own user already. */
  rootless: boolean
  /** The containers the daemon runs: "linux", or "windows" (Docker Desktop can switch). */
  osType: string
}

/** The release the image is built from, and its packages' SHA-256 (the image folder's release.json). */
export interface ContainerRelease {
  release: string
  sha256: { amd64: string; arm64: string }
}

/** The ports a container's resource endpoints listen on, both ends included. */
export interface PortRange {
  from: number
  to: number
}

/** What one container instance runs with. */
export interface ContainerSpec {
  port: number
  listener: PortRange
  image: string
  /** The instance's run folder on this machine, mounted where the emulator writes it. */
  runDir: string
  /** The pid of the engine that owns the container. */
  owner: number
  /** "uid:gid" to run as, on rootful Docker on Linux; undefined otherwise. */
  user?: string
}

/** Runs one docker command; resolves with its stdout. */
export function dockerCommand(bin: string, args: string[], timeoutMs = commandTimeoutMs) {
  return new Promise<string>((resolve, reject) => {
    const options = { timeout: timeoutMs, windowsHide: true, env: dockerEnv(bin) }
    execFile(bin, args, options, (error, stdout, stderr) => {
      if (error) {
        const reason = stderr.trim() || error.message
        reject(new EngineError("unavailable", `docker ${args[0]}: ${reason}`))
      } else {
        resolve(stdout)
      }
    })
  })
}

/**
 * The daemon's information; undefined when Docker isn't installed or its daemon
 * doesn't answer within timeoutMs.
 */
export async function dockerInfo(
  bin: string,
  timeoutMs = commandTimeoutMs,
): Promise<DockerInfo | undefined> {
  try {
    const format = "{{.OSType}}\t{{json .SecurityOptions}}"
    const output = await dockerCommand(bin, ["info", "--format", format], timeoutMs)
    const [osType, options = ""] = output.trim().split("\t")
    return { rootless: options.includes("name=rootless"), osType }
  } catch {
    return undefined
  }
}

/** Reads the image folder's release.json (src/engine/release.json, which the app's build copies in). */
export function readContainerRelease(dir: string): ContainerRelease {
  const text = readFileSync(join(dir, "release.json"), "utf8")
  return JSON.parse(text) as ContainerRelease
}

/** The files the image is built from, in the image's folder. */
const imageFiles = ["Dockerfile", "entrypoint.sh", "release.json"]

/**
 * The image built from the folder: aws-emulator-ui/aws-emulator:1.0.1325-<digest>,
 * its release and the start of a SHA-256 over its files. A change to any of
 * them (a fixed entrypoint, say) names a new image, which is built, rather
 * than leaving people on the one they built before.
 */
export function imageOf(dir: string): string {
  const { release } = readContainerRelease(dir)
  const hash = createHash("sha256")
  for (const name of imageFiles) {
    hash.update(`${name}\0`)
    hash.update(readFileSync(join(dir, name)))
    hash.update("\0")
  }
  return `${imageName}:${release}-${hash.digest("hex").slice(0, 12)}`
}

/** A build of one image, which every start waiting for it shares. */
interface ImageBuild {
  done: Promise<void>
  /** The log of each start waiting for it: each gets the build's output. */
  logs: Set<(text: string) => void>
  /** Ends the build's docker client, once no start waits for it. */
  cancel: AbortController
}

/** The builds running, by docker binary and image. */
const imageBuilds = new Map<string, ImageBuild>()

/**
 * Builds the folder's image (imageOf) unless Docker has it already; resolves with its
 * name. The build's output goes to log: it downloads the release's package
 * (about 300 MB), so the first start takes minutes. Starts that want the image
 * while it builds wait for that build rather than starting another. Aborting
 * signal stops this start waiting; the last one to stop ends the build's
 * docker client, which cancels the build.
 */
export async function ensureImage(
  bin: string,
  dir: string,
  log: (text: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const image = imageOf(dir)
  const present = await dockerCommand(bin, ["image", "inspect", image]).then(
    () => true,
    () => false,
  )
  if (present) {
    return image
  }
  const key = `${bin}\0${image}`
  let build = imageBuilds.get(key)
  if (build) {
    log(`AWS Emulator UI: waiting for the build of ${image} another start began\n`)
  } else {
    log(`AWS Emulator UI: building ${image} (once; it downloads the release's package)\n`)
    build = startImageBuild(bin, dir, image)
    imageBuilds.set(key, build)
    const forget = () => imageBuilds.delete(key)
    build.done.then(forget, forget)
  }
  await waitForImageBuild(build, log, signal)
  return image
}

/** Waits for the build, its output going to log; aborting signal stops waiting. */
function waitForImageBuild(
  build: ImageBuild,
  log: (text: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const leave = () => {
      build.logs.delete(log)
      signal?.removeEventListener("abort", aborted)
    }
    const aborted = () => {
      leave()
      if (build.logs.size === 0) {
        build.cancel.abort()
      }
      reject(new EngineError("unavailable", "the start was stopped while the image built"))
    }
    if (signal?.aborted) {
      aborted()
      return
    }
    build.logs.add(log)
    signal?.addEventListener("abort", aborted, { once: true })
    build.done.then(
      () => {
        leave()
        resolve()
      },
      (error: unknown) => {
        leave()
        reject(error)
      },
    )
  })
}

/** Starts `docker build` of the folder's image, its output going to every waiting start's log. */
function startImageBuild(bin: string, dir: string, image: string): ImageBuild {
  const { release, sha256 } = readContainerRelease(dir)
  const logs = new Set<(text: string) => void>()
  const cancel = new AbortController()
  const write = (text: string) => {
    for (const log of logs) {
      log(text)
    }
  }
  const args = [
    "build",
    "--tag",
    image,
    "--build-arg",
    `EMULATOR_VERSION=${release}`,
    "--build-arg",
    `SHA256_AMD64=${sha256.amd64}`,
    "--build-arg",
    `SHA256_ARM64=${sha256.arm64}`,
    dir,
  ]
  const done = new Promise<void>((resolve, reject) => {
    const build = spawn(bin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: dockerEnv(bin),
      signal: cancel.signal,
    })
    build.stdout.setEncoding("utf8").on("data", write)
    build.stderr.setEncoding("utf8").on("data", write)
    build.once("error", (error) => reject(new EngineError("unavailable", error.message)))
    build.once("exit", (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new EngineError("unavailable", `building ${image} failed (exit ${code})`))
      }
    })
  })
  return { done, logs, cancel }
}

/** The container's name: one per port, as an instance is. */
export function containerName(port: number): string {
  return `aws-emulator-ui-${port}`
}

/** Where the emulator writes the run folder inside the container. */
export function containerRunDir(port: number): string {
  return `${containerHome}/.aws/emulator/${port}`
}

/**
 * The `docker run` arguments of one container instance (ontology rule 17):
 * every port published on 127.0.0.1 only, the same inside and out, so the
 * endpoint the emulator advertises (https://127.0.0.1:<port>) is right here;
 * the run folder mounted where the emulator writes it; owned and named by
 * labels; stdin kept open, so it stops when the engine's pipe closes. Nothing
 * else of this machine's is mounted: never the Docker socket.
 */
export function containerArgs(spec: ContainerSpec): string[] {
  const { port, listener } = spec
  const range = `${listener.from}-${listener.to}`
  const user = spec.user ? ["--user", spec.user] : []
  return [
    "run",
    "--interactive",
    "--rm",
    "--name",
    containerName(port),
    "--label",
    `${ownerLabel}=${spec.owner}`,
    "--label",
    `${portLabel}=${port}`,
    "--publish",
    `127.0.0.1:${port}:${port}`,
    "--publish",
    `127.0.0.1:${range}:${range}`,
    "--env",
    "EMULATOR_TELEMETRY=off",
    "--env",
    `EMULATOR_LISTENER_PORT_RANGE=${range}`,
    "--mount",
    `type=bind,source=${spec.runDir},target=${containerRunDir(port)}`,
    ...user,
    spec.image,
    // Inside the container it must listen on every interface for Docker to
    // forward to it; only 127.0.0.1 is published.
    "-p",
    String(port),
    "-b",
    "0.0.0.0",
    "--auth",
    "on",
    "--telemetry",
    "off",
  ]
}

/** The user to run as: the person's own on rootful Docker on Linux, so the run folder stays theirs. */
export function containerUser(info: DockerInfo): string | undefined {
  if (process.platform !== "linux" || info.rootless) {
    return undefined
  }
  const uid = process.getuid?.()
  const gid = process.getgid?.()
  return uid === undefined || gid === undefined ? undefined : `${uid}:${gid}`
}

/**
 * The first free range of listenerPortCount ports: none taken by another
 * instance's range, and nothing listening on any of them.
 */
export async function freeListenerRange(
  taken: PortRange[],
  inUse: (port: number) => Promise<boolean> = portInUse,
): Promise<PortRange> {
  for (let from = listenerSearch.from; from + listenerPortCount - 1 <= listenerSearch.to; ) {
    const range = { from, to: from + listenerPortCount - 1 }
    from += listenerPortCount
    if (taken.some((other) => other.from <= range.to && range.from <= other.to)) {
      continue
    }
    const busy = await Promise.all(ports(range).map(inUse))
    if (!busy.includes(true)) {
      return range
    }
  }
  throw new EngineError("conflict", "no free range of ports for the container's resource endpoints")
}

/**
 * The listener ranges picked for containers that aren't started yet. Ranges
 * are picked one at a time, and each stays reserved until released, so two
 * containers starting at once never get the same one.
 */
export class ListenerRanges {
  private readonly reserved = new Set<PortRange>()
  /** The pick in progress; the next waits for it. */
  private picking: Promise<unknown> = Promise.resolve()

  /**
   * A free range for the container on port, reserved until release: never
   * holding port itself, a range taken() returns when the pick runs, or one
   * reserved already.
   */
  reserve(
    port: number,
    taken: () => PortRange[],
    inUse: (port: number) => Promise<boolean> = portInUse,
  ): Promise<PortRange> {
    const pick = this.picking.then(async () => {
      const own = { from: port, to: port }
      const range = await freeListenerRange([own, ...taken(), ...this.reserved], inUse)
      this.reserved.add(range)
      return range
    })
    this.picking = pick.catch(() => {})
    return pick
  }

  /** Frees a reserved range: its container has started (and holds it), or failed to. */
  release(range: PortRange): void {
    this.reserved.delete(range)
  }
}

/** Every port of a range. */
function ports(range: PortRange): number[] {
  return Array.from({ length: range.to - range.from + 1 }, (_, index) => range.from + index)
}

/**
 * Removes the containers an app labelled whose app no longer runs; resolves
 * with the names of those it removed. The stdin pipe stops a container when its app ends, so
 * this only catches what that missed.
 */
export async function removeOrphans(
  bin: string,
  running: (pid: number) => boolean = processRuns,
): Promise<string[]> {
  const format = `{{.Names}}\t{{.Label "${ownerLabel}"}}`
  const listed = await dockerCommand(bin, [
    "ps",
    "--all",
    "--filter",
    `label=${ownerLabel}`,
    "--format",
    format,
  ])
  const orphans: string[] = []
  for (const line of listed.split("\n")) {
    const [name, owner] = line.trim().split("\t")
    if (!name || running(Number(owner))) {
      continue
    }
    // One that can't be removed (Docker is removing it already, or it's gone)
    // doesn't stop the others' removal, nor the start that asked for it.
    const removed = await dockerCommand(bin, ["rm", "--force", name]).then(
      () => true,
      () => false,
    )
    if (removed) {
      orphans.push(name)
    }
  }
  return orphans
}

/**
 * Refuses a start when a container already has the port's name: one a
 * running app owns, one whose app's pid a new process took (so removeOrphans
 * kept it), or one the person made. `docker run` would fail on it, less clearly.
 */
export async function checkNameFree(bin: string, port: number): Promise<void> {
  const name = containerName(port)
  const format = `{{.Names}}\t{{.Label "${ownerLabel}"}}`
  const listed = await dockerCommand(bin, [
    "ps",
    "--all",
    "--filter",
    `name=^${name}$`,
    "--format",
    format,
  ])
  const line = listed.split("\n").find((entry) => entry.split("\t")[0] === name)
  if (!line) {
    return
  }
  const owner = line.split("\t")[1]
  const holder = owner
    ? `the AWS Emulator UI with pid ${owner}`
    : "something other than AWS Emulator UI"
  throw new EngineError(
    "conflict",
    `Docker already has a container named ${name}, made by ${holder}; ` +
      `if nothing uses it, \`docker rm --force ${name}\` removes it`,
  )
}

/** Whether a process with the pid runs on this machine. */
function processRuns(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: it runs, as another user.
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

// Shared test helpers: free ports, the fake emulator, waiting.

import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import type { WatchdogCommand } from "../../src/instances/process.ts"

/** The watchdog, run with the Node running the tests. */
export const watchdog: WatchdogCommand = {
  node: process.execPath,
  script: fileURLToPath(new URL("../../src/instances/watchdog.ts", import.meta.url)),
}

/** The deploy worker, run with the Node running the tests. */
export const deployWorker: WatchdogCommand = {
  node: process.execPath,
  script: fileURLToPath(new URL("../../src/cdk/deploy-worker.ts", import.meta.url)),
}

/**
 * Why tests that run the fake emulator or the fake docker skip, or false when
 * they can run: the fakes are #!/bin/sh scripts, and Node runs a Windows
 * .cmd only through a shell, which the engine never uses.
 */
export const shellFakes =
  process.platform === "win32" && "the fakes are #!/bin/sh scripts, which Windows can't run"

/** A test's skip option: skipped on Windows, for the reason given. */
export function notOnWindows(reason: string): string | false {
  return process.platform === "win32" && reason
}

/** A fresh temporary folder. */
export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "aws-emulator-ui-engine-test-"))
}

/** A port nothing listens on right now. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      server.close(() => {
        if (address && typeof address === "object") {
          resolve(address.port)
        } else {
          reject(new Error("no port"))
        }
      })
    })
  })
}

export interface FakeOptions {
  /** Exit with this code after exitAfterMs, instead of running until signalled. */
  exitCode?: number
  exitAfterMs?: number
  /** Don't bind the port, like an emulator that failed to start. */
  noListen?: boolean
  /** Ignore SIGTERM, so only SIGKILL stops it. */
  ignoreTerm?: boolean
  /** Start a helper in its own session that keeps stdout open. */
  holdStdout?: boolean
}

/** Writes a script that runs the fake emulator with the options; returns its path. */
export function fakeEmulator(options: FakeOptions = {}): string {
  const fake = fileURLToPath(new URL("./fake-emulator.ts", import.meta.url))
  const env = [
    `FAKE_EXIT_CODE=${options.exitCode ?? 0}`,
    `FAKE_EXIT_AFTER_MS=${options.exitAfterMs ?? 0}`,
    `FAKE_NO_LISTEN=${options.noListen ?? false}`,
    `FAKE_IGNORE_TERM=${options.ignoreTerm ?? false}`,
    `FAKE_HOLD_STDOUT=${options.holdStdout ?? false}`,
  ].join(" ")
  const script = join(tempDir(), "aws-emulator")
  writeFileSync(script, `#!/bin/sh\n${env} exec "${process.execPath}" "${fake}" "$@"\n`)
  chmodSync(script, 0o755)
  return script
}

export interface FakeDockerOptions {
  /** The daemon doesn't answer. */
  down?: boolean
  /** The daemon is rootless Docker. */
  rootless?: boolean
  /** The image is built already. */
  imagePresent?: boolean
  /** The containers the daemon runs: "linux" when not given. */
  osType?: string
  /** How long a build takes, in milliseconds. */
  buildMs?: number
  /** How long a `docker rm` takes, in milliseconds; a second one of the same container fails meanwhile. */
  rmMs?: number
  /** How long `docker info` takes to answer, in milliseconds. */
  infoMs?: number
}

/** A fake docker CLI (fake-docker.ts), and what it was asked and holds. */
export interface FakeDocker {
  bin: string
  /** Every command it got, in order. */
  commands(): string[][]
  /** The names of the containers it holds. */
  containers(): string[]
  /** Adds a container, as one an earlier app left behind, owned by the pid. */
  leftover(name: string, owner: number): void
  /** Whether a build finished, so the image is there. */
  built(): boolean
  /** Makes the container's removal one already in progress: a `docker rm` of it fails. */
  removalInProgress(name: string): void
}

/** Writes a script that runs the fake docker CLI with the options. */
export function fakeDocker(options: FakeDockerOptions = {}): FakeDocker {
  const fake = fileURLToPath(new URL("./fake-docker.ts", import.meta.url))
  const state = tempDir()
  mkdirSync(join(state, "containers"))
  writeFileSync(join(state, "commands"), "")
  const env = [
    `FAKE_DOCKER_STATE="${state}"`,
    `FAKE_DOCKER_DOWN=${options.down ?? false}`,
    `FAKE_DOCKER_ROOTLESS=${options.rootless ?? false}`,
    `FAKE_DOCKER_IMAGE=${options.imagePresent ? "present" : "absent"}`,
    `FAKE_DOCKER_OS_TYPE=${options.osType ?? "linux"}`,
    `FAKE_DOCKER_BUILD_MS=${options.buildMs ?? 0}`,
    `FAKE_DOCKER_RM_MS=${options.rmMs ?? 0}`,
    `FAKE_DOCKER_INFO_MS=${options.infoMs ?? 0}`,
  ].join(" ")
  const bin = join(tempDir(), "docker")
  writeFileSync(bin, `#!/bin/sh\n${env} exec "${process.execPath}" "${fake}" "$@"\n`)
  chmodSync(bin, 0o755)
  return {
    bin,
    commands: () =>
      readFileSync(join(state, "commands"), "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as string[]),
    containers: () => readdirSync(join(state, "containers")),
    leftover: (name, owner) =>
      writeFileSync(join(state, "containers", name), `${name}\t${owner}\t0`),
    built: () => existsSync(join(state, "built")),
    removalInProgress: (name) => writeFileSync(join(state, `removing-${name}`), ""),
  }
}

/** The one file naming the release AWS Emulator UI supports, and its packages' SHA-256. */
export const releaseFile = fileURLToPath(new URL("../../release.json", import.meta.url))

/**
 * The image's folder, put together as the app's build does it
 * (src/desktop/build.mjs): src/engine/container, with release.json beside its files.
 */
export const imageDir = join(tempDir(), "container")
cpSync(fileURLToPath(new URL("../../container/", import.meta.url)), imageDir, { recursive: true })
copyFileSync(releaseFile, join(imageDir, "release.json"))

/** Polls check every 50 ms until it returns true; fails after timeoutMs. */
export async function waitUntil(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > deadline) {
      throw new Error(`still waiting after ${timeoutMs} ms`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

/** Whether a process with the pid exists. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

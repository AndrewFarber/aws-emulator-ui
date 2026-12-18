// Shared test helpers: free ports, the fake emulator, waiting.

import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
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

/** A fresh temporary folder. */
export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "slipwork-engine-test-"))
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
  /** How long the fake takes to exit after SIGTERM. */
  termDelayMs?: number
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
    `FAKE_TERM_DELAY_MS=${options.termDelayMs ?? 0}`,
    `FAKE_IGNORE_TERM=${options.ignoreTerm ?? false}`,
    `FAKE_HOLD_STDOUT=${options.holdStdout ?? false}`,
  ].join(" ")
  const script = join(tempDir(), "aws-emulator")
  writeFileSync(script, `#!/bin/sh\n${env} exec "${process.execPath}" "${fake}" "$@"\n`)
  chmodSync(script, 0o755)
  return script
}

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

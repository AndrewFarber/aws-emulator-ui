// The aws-emulator binary: where it is, and which release it is.

import { execFile } from "node:child_process"
import { accessSync, constants } from "node:fs"
import { delimiter, join } from "node:path"

/** Finds aws-emulator on PATH; undefined when it isn't there. */
export function findBinary(): string | undefined {
  const path = process.env.PATH ?? ""
  const names = process.platform === "win32" ? ["aws-emulator.exe"] : ["aws-emulator"]
  for (const dir of path.split(delimiter)) {
    for (const name of names) {
      const candidate = join(dir, name)
      try {
        accessSync(candidate, constants.X_OK)
        return candidate
      } catch {
        // Not here; keep looking.
      }
    }
  }
  return undefined
}

/** Asks the binary for its release ("1.0.1296"); undefined if it can't tell. */
export function readVersion(bin: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(
      bin,
      ["--version"],
      { timeout: 5000, env: { ...process.env, EMULATOR_TELEMETRY: "off" } },
      (error, stdout) => resolve(error ? undefined : parseVersion(stdout)),
    )
  })
}

/** Finds the "Version: 1.0.1296" line in `aws-emulator --version`. */
export function parseVersion(output: string): string | undefined {
  for (const line of output.split("\n")) {
    const match = /^\s*Version:\s*(\S+)/.exec(line)
    if (match) {
      return match[1]
    }
  }
  return undefined
}

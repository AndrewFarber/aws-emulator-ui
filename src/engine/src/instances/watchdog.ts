// The watchdog: runs one aws-emulator and stops it when the app goes away.
//
// The engine starts this script with Electron's own binary as plain Node
// (ELECTRON_RUN_AS_NODE=1), holding a pipe to its stdin. When the app exits,
// crashes or is killed, the system closes that pipe, and the watchdog stops
// the emulator: SIGTERM to its process group, then SIGKILL after a grace
// period. The emulator itself ignores its stdin closing, so it needs this.
// The engine starts it in a process group of its own, so killing the app's
// whole group still leaves the watchdog to clean up.
//
//   node watchdog.ts <aws-emulator> <args...>
//
// The emulator's output goes to the watchdog's stdout and stderr. Events for
// the engine go to file descriptor 3, one JSON object per line:
//   {"pid": 1234}                  the emulator started
//   {"exit": 0, "signal": null}    the emulator exited
//   {"error": "…"}                 the emulator couldn't start
//
// It imports nothing from the engine, so it bundles on its own.

import { spawn } from "node:child_process"
import { writeSync } from "node:fs"

/** How long the emulator gets after SIGTERM before SIGKILL. */
const graceMs = Number(process.env.SLIPWORK_WATCHDOG_GRACE_MS ?? 10_000)

/**
 * Writes one event to fd 3. Synchronously, so a process.exit right after it
 * can't drop it (a stream would still be writing); each line is short.
 */
function report(event: object): void {
  writeSync(3, `${JSON.stringify(event)}\n`)
}

const [bin, ...args] = process.argv.slice(2)
if (!bin) {
  report({ error: "watchdog: no emulator binary given" })
  process.exit(2)
}

// Telemetry stays off whatever the environment says; the flags say so too.
const emulator = spawn(bin, args, {
  env: { ...process.env, EMULATOR_TELEMETRY: "off" },
  stdio: ["ignore", "inherit", "inherit"],
  // Its own process group (a new session on POSIX), so a stop reaches every
  // process it started, and a Ctrl-C in the app's terminal doesn't.
  detached: true,
})

let exited = false
let stopping = false

emulator.once("spawn", () => report({ pid: emulator.pid }))

emulator.once("error", (error) => {
  exited = true
  report({ error: `start ${bin}: ${error.message}` })
  process.exit(1)
})

emulator.once("exit", (code, signal) => {
  exited = true
  report({ exit: code, signal })
  process.exit(code ?? 0)
})

/** Sends signal to the emulator's whole process group. */
function signalEmulator(signal: NodeJS.Signals): void {
  if (exited || emulator.pid === undefined) {
    return
  }
  try {
    if (process.platform === "win32") {
      emulator.kill(signal)
    } else {
      process.kill(-emulator.pid, signal)
    }
  } catch {
    // Already gone.
  }
}

/** Stops the emulator: SIGTERM, then SIGKILL if it's still there after the grace period. */
function stop(): void {
  if (stopping) {
    return
  }
  stopping = true
  signalEmulator("SIGTERM")
  setTimeout(() => signalEmulator("SIGKILL"), graceMs).unref()
}

// The engine closing our stdin is the signal to stop: on purpose, or because
// the app died.
process.stdin.on("end", stop)
process.stdin.on("close", stop)
process.stdin.resume()

// A signal to the watchdog itself (Ctrl-C in the app's terminal, a system
// shutdown) stops the emulator first, instead of leaving it behind.
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(signal, stop)
}

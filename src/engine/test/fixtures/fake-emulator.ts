// A fake aws-emulator for tests, behind a shell script that `fakeEmulator`
// (helpers.ts) writes. Its behavior comes from FAKE_* environment variables.

import { spawn } from "node:child_process"
import { createServer, type Server } from "node:net"

const args = process.argv.slice(2)

// Like the real emulator, --version prints the version and exits.
if (args.includes("--version")) {
  console.log("Version: 0.0.0-fake\nRelease date: 2026.01.01")
  process.exit(0)
}

const port = Number(args[args.indexOf("-p") + 1])
console.log(`fake emulator ${args.join(" ")}`)
console.error(`telemetry=${process.env.EMULATOR_TELEMETRY}`)

if (process.env.FAKE_HOLD_STDOUT === "true") {
  // A helper in its own session that keeps stdout open after the fake exits,
  // like one that escaped the process group.
  const holder = spawn("sleep", ["60"], { detached: true, stdio: ["ignore", "inherit", "ignore"] })
  console.log(`holder pid ${holder.pid}`)
  holder.unref()
}

let server: Server | undefined
if (process.env.FAKE_NO_LISTEN !== "true") {
  server = createServer().listen(port, "127.0.0.1")
}

const exitCode = Number(process.env.FAKE_EXIT_CODE ?? 0)
if (exitCode !== 0) {
  setTimeout(
    () => {
      server?.close()
      process.exit(exitCode)
    },
    Number(process.env.FAKE_EXIT_AFTER_MS ?? 0),
  )
}

process.on("SIGTERM", () => {
  console.log("got TERM")
  if (process.env.FAKE_IGNORE_TERM === "true") {
    return
  }
  setTimeout(
    () => {
      console.log("clean exit")
      server?.close()
      process.exit(0)
    },
    Number(process.env.FAKE_TERM_DELAY_MS ?? 0),
  )
})

// Run until signalled.
setInterval(() => {}, 1 << 30)

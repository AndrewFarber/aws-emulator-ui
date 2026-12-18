// Stands in for the app in the watchdog test: starts one emulator through the
// watchdog, prints its pid, and waits to be killed.
//
//   node app.ts <emulator binary> <port>

import { EmulatorProcess } from "../../src/instances/process.ts"
import { watchdog } from "./helpers.ts"

const [bin, port] = process.argv.slice(2)
const emulator = new EmulatorProcess({
  bin,
  port: Number(port),
  watchdog,
  ready: async () => {},
})
await emulator.start()
console.log(`emulator pid ${emulator.status().pid}`)

// Run until killed.
setInterval(() => {}, 1 << 30)

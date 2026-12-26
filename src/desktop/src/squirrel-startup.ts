// Imported first by main.ts: on Windows, answers a Squirrel event (squirrel.ts)
// and exits before anything else in the app runs.

import { spawnSync } from "node:child_process"

import { squirrelEvent } from "./squirrel"

if (process.platform === "win32") {
  const event = squirrelEvent(process.argv, process.execPath)
  if (event) {
    if (event.updateArgs) {
      // Quick: Squirrel waits for the app to exit, up to 15 s.
      spawnSync(event.updateExe, event.updateArgs, { timeout: 10_000, windowsHide: true })
    }
    process.exit(0)
  }
}

// Starts the real aws-emulator for a test file, in a temporary HOME so it
// never touches ~/.aws/emulator. Tests using it skip when it isn't installed.

import { fileURLToPath } from "node:url"

import { Caller } from "../../src/calls/caller.ts"
import { CatalogStore } from "../../src/catalog/store.ts"
import { findBinary } from "../../src/instances/binary.ts"
import { type Instance, Registry } from "../../src/instances/registry.ts"
import { freePort, tempDir, waitUntil, watchdog } from "./helpers.ts"

/** Why tests needing the real emulator skip, or false when they can run. */
export const skipWithoutEmulator = findBinary() === undefined && "aws-emulator isn't on PATH"

export interface RealEmulator {
  registry: Registry
  instance: Instance
  store: CatalogStore
  caller: Caller
  home: string
  /** Stops the emulator and restores HOME. */
  stop(): Promise<void>
}

/** Starts a managed emulator on a free port and waits until it's healthy. */
export async function startRealEmulator(): Promise<RealEmulator> {
  const home = tempDir()
  const savedHome = process.env.HOME
  // The emulator writes its run folder under $HOME.
  process.env.HOME = home
  const registry = new Registry({ watchdog, home })
  const instance = await registry.start(await freePort())
  await waitUntil(() => instance.process?.status().state === "running", 60_000)
  const store = new CatalogStore(fileURLToPath(new URL("../../catalogs/", import.meta.url)))
  return {
    registry,
    instance,
    store,
    caller: new Caller(registry, store),
    home,
    async stop() {
      await registry.shutdown()
      process.env.HOME = savedHome
    },
  }
}

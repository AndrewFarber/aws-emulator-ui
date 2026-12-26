// Stands in for the app in the container test: starts one container instance
// through the registry, says so, and waits to be killed (ontology rule 17).
//
//   node app-container.ts <docker binary> <home> <port>

import { Registry } from "../../src/instances/registry.ts"
import { imageDir, watchdog } from "./helpers.ts"

const [docker, home, port] = process.argv.slice(2)
const registry = new Registry({ watchdog, docker, home, imageDir })
const instance = await registry.start(Number(port), "container")
console.log(`container started on ${instance.port}`)

// Run until killed.
setInterval(() => {}, 1 << 30)

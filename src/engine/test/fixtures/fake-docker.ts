// A fake docker CLI for tests, behind a shell script that `fakeDocker`
// (helpers.ts) writes. It keeps its containers as files in FAKE_DOCKER_STATE
// (name, then a tab and the owner label, then a tab and the pid of the process
// standing in for the container), and appends every command it gets to
// FAKE_DOCKER_STATE/commands, one JSON array per line.
//
//   info            the daemon's security options after FAKE_DOCKER_INFO_MS, or
//                   fails when FAKE_DOCKER_DOWN
//   image inspect   succeeds when FAKE_DOCKER_IMAGE is "present"
//   build           succeeds, and the image is present from then on
//   ps / rm         list and remove the containers
//   run             a client, feeding its stdin to a container in a process
//                   group of its own (this script again), which listens on the
//                   published port until its stdin closes, as the image's
//                   entrypoint does

import { spawn } from "node:child_process"
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"

const state = process.env.FAKE_DOCKER_STATE ?? ""
const args = process.argv.slice(2)
/** Whether this process is a container a `run` client started, not a command. */
const standsInForContainer = process.env.FAKE_DOCKER_CONTAINER === "true"
if (!standsInForContainer) {
  appendFileSync(join(state, "commands"), `${JSON.stringify(args)}\n`)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** The value after a flag, like `--name x`. */
function after(flag: string, from: string[] = args): string {
  return from[from.indexOf(flag) + 1]
}

const containers = join(state, "containers")

if (args[0] === "info") {
  await sleep(Number(process.env.FAKE_DOCKER_INFO_MS))
  if (process.env.FAKE_DOCKER_DOWN === "true") {
    console.error("Cannot connect to the Docker daemon")
    process.exit(1)
  }
  const rootless = process.env.FAKE_DOCKER_ROOTLESS === "true" ? ',"name=rootless"' : ""
  console.log(`${process.env.FAKE_DOCKER_OS_TYPE}\t["name=seccomp,profile=builtin"${rootless}]`)
} else if (args[0] === "image" && args[1] === "inspect") {
  const built = existsSync(join(state, "built"))
  process.exit(process.env.FAKE_DOCKER_IMAGE === "present" || built ? 0 : 1)
} else if (args[0] === "build") {
  console.log("building")
  // Ended early (as a stop ends it), it builds nothing.
  await sleep(Number(process.env.FAKE_DOCKER_BUILD_MS))
  writeFileSync(join(state, "built"), after("--tag"))
} else if (args[0] === "ps") {
  for (const name of existsSync(containers) ? readdirSync(containers) : []) {
    const [, owner] = readFileSync(join(containers, name), "utf8").split("\t")
    console.log(`${name}\t${owner}`)
  }
} else if (args[0] === "rm") {
  const name = args[args.length - 1]
  const file = join(containers, name)
  // Like Docker, a second removal of a container being removed fails.
  const removing = join(state, `removing-${name}`)
  if (existsSync(removing)) {
    console.error(`Error response from daemon: removal of container ${name} is already in progress`)
    process.exit(1)
  }
  writeFileSync(removing, "")
  await sleep(Number(process.env.FAKE_DOCKER_RM_MS))
  rmSync(removing)
  if (existsSync(file)) {
    const [, , pid] = readFileSync(file, "utf8").split("\t")
    rmSync(file)
    // A leftover has no process ("0"); kill(0) would signal this whole process group.
    const standIn = Number(pid)
    if (Number.isInteger(standIn) && standIn > 0) {
      try {
        process.kill(standIn, "SIGKILL")
      } catch {
        // Already gone.
      }
    }
  }
} else if (args[0] === "run" && !standsInForContainer) {
  // The client: like Docker's, it feeds its stdin to a container that isn't in
  // its process group, so killing the client (or its whole group) closes the
  // container's stdin rather than killing the container.
  const container = spawn(process.execPath, [process.argv[1], ...args], {
    env: { ...process.env, FAKE_DOCKER_CONTAINER: "true" },
    stdio: ["pipe", "inherit", "inherit"],
    detached: true,
  })
  process.stdin.pipe(container.stdin)
  container.once("exit", (code) => process.exit(code ?? 1))
} else if (args[0] === "run") {
  // The container.
  const name = after("--name")
  const owner = args
    .filter((arg) => arg.startsWith("aws-emulator-ui.owner="))
    .map((arg) => arg.split("=")[1])[0]
  // The emulator's own arguments come after the image: `-p <port>`.
  const port = Number(after("-p", args.slice(args.lastIndexOf("-p"))))
  const file = join(containers, name)
  writeFileSync(file, `${name}\t${owner}\t${process.pid}`)
  const server = createServer().listen(port, "127.0.0.1")
  console.log(`fake container ${name} on ${port}`)
  const end = () => {
    server.close()
    rmSync(file, { force: true })
    process.exit(0)
  }
  // Like the entrypoint: stdin closing stops it.
  process.stdin.on("end", end)
  process.stdin.resume()
} else {
  console.error(`fake docker: unknown command ${args.join(" ")}`)
  process.exit(2)
}

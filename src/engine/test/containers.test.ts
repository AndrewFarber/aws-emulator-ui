// Container instances (ontology rule 17): the image, a container's arguments,
// listener ranges, leftover containers, and the registry running one against a
// fake docker. With AWS_EMULATOR_UI_TEST_DOCKER=1, also against real Docker:
// that builds the image the first time (it downloads about 300 MB), so it's
// asked for, not run by default.

import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { appendFileSync, cpSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { EngineError } from "../src/errors.ts"
import { EmulatorContainer } from "../src/instances/container.ts"
import {
  type ContainerSpec,
  containerArgs,
  containerName,
  containerRunDir,
  containerUser,
  freeListenerRange,
  imageOf,
  ListenerRanges,
  listenerPortCount,
  readContainerRelease,
  removeOrphans,
} from "../src/instances/docker.ts"
import { dockerEnv, findDocker } from "../src/instances/docker-binary.ts"
import { Registry } from "../src/instances/registry.ts"
import { checkHealth, readConnection } from "../src/instances/run-folder.ts"
import type { RunsAs } from "../src/protocol.ts"
import {
  fakeDocker,
  freePort,
  imageDir,
  notOnWindows,
  shellFakes,
  tempDir,
  waitUntil,
  watchdog,
} from "./fixtures/helpers.ts"

/** Asserts that fn throws an EngineError of the kind. */
async function rejectsWithKind(fn: () => unknown, kind: string): Promise<void> {
  await assert.rejects(
    async () => fn(),
    (error: unknown) => {
      assert.ok(error instanceof EngineError, `not an EngineError: ${error}`)
      assert.equal(error.kind, kind, error.message)
      return true
    },
  )
}

/** The pid of a process that has ended. */
function endedPid(): number {
  const pid = spawnSync("true").pid
  assert.ok(pid)
  return pid
}

/** The values following each occurrence of a flag. */
function valuesOf(args: string[], flag: string): string[] {
  return args.flatMap((arg, index) => (arg === flag ? [args[index + 1]] : []))
}

describe("image", () => {
  test("release.json names a release, with both packages' SHA-256", () => {
    const { release, sha256 } = readContainerRelease(imageDir)
    assert.match(release, /^\d+\.\d+\.\d+$/)
    assert.match(sha256.amd64, /^[0-9a-f]{64}$/)
    assert.match(sha256.arm64, /^[0-9a-f]{64}$/)
  })

  test("the Dockerfile starts from Debian's official image, by digest, and takes the release as build arguments", () => {
    const dockerfile = readFileSync(join(imageDir, "Dockerfile"), "utf8")
    assert.match(dockerfile, /^FROM docker\.io\/library\/debian:[\w.-]+@sha256:[0-9a-f]{64}$/m)
    for (const arg of ["EMULATOR_VERSION", "SHA256_AMD64", "SHA256_ARM64"]) {
      assert.match(dockerfile, new RegExp(`^ARG ${arg}$`, "m"), `${arg} has no default`)
    }
    assert.match(dockerfile, /sha256sum -c -/, "the package is checked by its SHA-256")
  })

  // Windows keeps no file modes; the Dockerfile makes the entrypoint executable
  // in the image either way.
  test("the entrypoint is executable", {
    skip: notOnWindows("Windows keeps no file modes"),
  }, () => {
    const mode = statSync(join(imageDir, "entrypoint.sh")).mode
    assert.ok(mode & 0o100, "the owner may run it")
  })

  test("the image's name is its release and its files: a change to one names a new image", () => {
    const { release } = readContainerRelease(imageDir)
    const name = imageOf(imageDir)
    assert.match(
      name,
      new RegExp(`^aws-emulator-ui/aws-emulator:${release.replaceAll(".", "\\.")}-[0-9a-f]{12}$`),
    )
    const copy = join(tempDir(), "container")
    cpSync(imageDir, copy, { recursive: true })
    assert.equal(imageOf(copy), name, "the same files, the same image")
    appendFileSync(join(copy, "entrypoint.sh"), "# changed\n")
    assert.notEqual(imageOf(copy), name, "a changed entrypoint, a new image")
  })

  test("the image makes its entrypoint executable, whatever the build context kept", () => {
    const dockerfile = readFileSync(join(imageDir, "Dockerfile"), "utf8")
    assert.match(dockerfile, /^RUN chmod 755 \/usr\/local\/bin\/entrypoint\.sh$/m)
  })

  // A Windows checkout (core.autocrlf) would otherwise give the entrypoint CRLF
  // line endings, and `#!/bin/sh\r` can't run.
  test("the entrypoint has LF line endings in every checkout, and in the image whatever the build context kept", () => {
    const entrypoint = fileURLToPath(new URL("../container/entrypoint.sh", import.meta.url))
    const attributes = execFileSync("git", ["check-attr", "eol", "--", entrypoint], {
      encoding: "utf8",
    })
    assert.match(attributes, /: eol: lf$/m)
    const dockerfile = readFileSync(join(imageDir, "Dockerfile"), "utf8")
    assert.match(dockerfile, /sed -i 's\/\\r\$\/\/' \/usr\/local\/bin\/entrypoint\.sh/)
  })

  // Only BuildKit sets TARGETARCH; the legacy builder (Debian 12's docker.io,
  // Docker without buildx) leaves it empty.
  test("the image's architecture falls back to the build machine's when the builder sets none", () => {
    const dockerfile = readFileSync(join(imageDir, "Dockerfile"), "utf8")
    assert.match(dockerfile, /arch="\$\{TARGETARCH:-\$\(dpkg --print-architecture\)\}"/)
    assert.ok(!/_\$\{TARGETARCH\}\.deb/.test(dockerfile), "the package is the architecture's")
  })
})

describe("container arguments", () => {
  const spec: ContainerSpec = {
    port: 9297,
    listener: { from: 28000, to: 28009 },
    image: "aws-emulator-ui/aws-emulator:1.0.1325",
    runDir: "/home/person/.aws/emulator/9297",
    owner: 4242,
  }

  test("every port is published on 127.0.0.1 only, the same inside and out", () => {
    const published = valuesOf(containerArgs(spec), "--publish")
    assert.deepEqual(published, ["127.0.0.1:9297:9297", "127.0.0.1:28000-28009:28000-28009"])
  })

  test("only the run folder is mounted: never the Docker socket", () => {
    const args = containerArgs(spec)
    assert.deepEqual(valuesOf(args, "--mount"), [
      `type=bind,source=${spec.runDir},target=${containerRunDir(9297)}`,
    ])
    for (const flag of ["--volume", "-v", "--privileged", "--network", "--net"]) {
      assert.ok(!args.includes(flag), `no ${flag}`)
    }
    assert.ok(!args.some((arg) => arg.includes("docker.sock")))
  })

  test("it keeps stdin open, is removed when it ends, and is labelled with its owner and port", () => {
    const args = containerArgs(spec)
    assert.ok(args.includes("--interactive"))
    assert.ok(args.includes("--rm"))
    assert.deepEqual(valuesOf(args, "--name"), [containerName(9297)])
    assert.deepEqual(valuesOf(args, "--label"), [
      "aws-emulator-ui.owner=4242",
      "aws-emulator-ui.port=9297",
    ])
  })

  test("the emulator runs with telemetry off, auth on, and the listener range", () => {
    const args = containerArgs(spec)
    assert.deepEqual(valuesOf(args, "--env"), [
      "EMULATOR_TELEMETRY=off",
      "EMULATOR_LISTENER_PORT_RANGE=28000-28009",
    ])
    const emulator = args.slice(args.indexOf(spec.image) + 1)
    assert.deepEqual(emulator, [
      "-p",
      "9297",
      "-b",
      "0.0.0.0",
      "--auth",
      "on",
      "--telemetry",
      "off",
    ])
  })

  test("a user is given only when asked for", () => {
    assert.deepEqual(valuesOf(containerArgs(spec), "--user"), [])
    assert.deepEqual(valuesOf(containerArgs({ ...spec, user: "1000:100" }), "--user"), ["1000:100"])
  })

  test("rootless Docker runs as the person already; rootful Docker on Linux runs as them", () => {
    assert.equal(containerUser({ rootless: true, osType: "linux" }), undefined)
    const expected =
      process.platform === "linux" ? `${process.getuid?.()}:${process.getgid?.()}` : undefined
    assert.equal(containerUser({ rootless: false, osType: "linux" }), expected)
  })
})

describe("finding docker", () => {
  /** A search on a platform where only the given files exist. */
  function search(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, files: string[]) {
    return {
      platform,
      env,
      home: platform === "win32" ? "C:\\Users\\p" : "/home/p",
      isExecutable: (path: string) => files.includes(path),
    }
  }

  test("PATH comes first, in its order", () => {
    const found = findDocker(search("linux", { PATH: "/a:/b" }, ["/b/docker", "/usr/bin/docker"]))
    assert.equal(found, "/b/docker")
  })

  test("macOS: an app opened from the Finder finds Docker Desktop's, Homebrew's and OrbStack's docker", () => {
    // The PATH a Finder-launched app gets.
    const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }
    assert.equal(
      findDocker(search("darwin", env, ["/usr/local/bin/docker"])),
      "/usr/local/bin/docker",
    )
    assert.equal(
      findDocker(search("darwin", env, ["/opt/homebrew/bin/docker"])),
      "/opt/homebrew/bin/docker",
    )
    const app = "/Applications/Docker.app/Contents/Resources/bin/docker"
    assert.equal(findDocker(search("darwin", env, [app])), app)
    const orbstack = "/home/p/.orbstack/bin/docker"
    assert.equal(findDocker(search("darwin", env, [orbstack])), orbstack)
  })

  test("Linux: distribution packages, the snap, the rootless install and NixOS", () => {
    for (const path of [
      "/usr/bin/docker",
      "/snap/bin/docker",
      "/home/p/bin/docker",
      "/run/current-system/sw/bin/docker",
    ]) {
      assert.equal(findDocker(search("linux", { PATH: "" }, [path])), path)
    }
  })

  test("Windows: Docker Desktop's docker.exe, whatever PATH's variable is called", () => {
    const desktop = "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe"
    const env = { Path: "C:\\Windows\\system32", ProgramFiles: "C:\\Program Files" }
    assert.equal(findDocker(search("win32", env, [desktop])), desktop)
    const onPath = "C:\\tools\\docker.exe"
    const withTools = { ...env, Path: "C:\\tools;C:\\Windows\\system32" }
    assert.equal(findDocker(search("win32", withTools, [onPath, desktop])), onPath)
  })

  test("no docker anywhere is undefined", () => {
    for (const platform of ["linux", "darwin", "win32"] as const) {
      assert.equal(findDocker(search(platform, { PATH: "/a" }, [])), undefined)
    }
  })

  test("docker runs with its own folder first on PATH, for the helpers beside it", () => {
    const linux = dockerEnv(
      "/usr/local/bin/docker",
      { PATH: "/usr/bin:/bin", HOME: "/home/p" },
      "linux",
    )
    assert.equal(linux.PATH, "/usr/local/bin:/usr/bin:/bin")
    assert.equal(linux.HOME, "/home/p")
    const windows = dockerEnv("C:\\Docker\\bin\\docker.exe", { Path: "C:\\Windows" }, "win32")
    assert.equal(windows.Path, "C:\\Docker\\bin;C:\\Windows")
    assert.equal(windows.PATH, undefined, "the existing variable, not a second one")
    assert.deepEqual(dockerEnv("docker", { PATH: "/usr/bin" }, "linux"), { PATH: "/usr/bin" })
  })
})

describe("listener ranges", () => {
  const none = async () => false

  test("a range is ten ports", async () => {
    const range = await freeListenerRange([], none)
    assert.equal(range.to - range.from + 1, listenerPortCount)
    assert.equal(listenerPortCount, 10)
  })

  test("a range with a busy port is skipped", async () => {
    const range = await freeListenerRange([], async (port) => port === 28003)
    assert.deepEqual(range, { from: 28010, to: 28019 })
  })

  test("a range overlapping another instance's is skipped", async () => {
    assert.deepEqual(await freeListenerRange([{ from: 28000, to: 28009 }], none), {
      from: 28010,
      to: 28019,
    })
    assert.deepEqual(await freeListenerRange([{ from: 28005, to: 28014 }], none), {
      from: 28020,
      to: 28029,
    })
  })

  test("no free range is a conflict", async () => {
    await rejectsWithKind(() => freeListenerRange([], async () => true), "conflict")
  })

  test("two containers starting at once get ranges of their own", async () => {
    const ranges = new ListenerRanges()
    // A slow probe, so the two picks would overlap if they ran at once.
    const slow = () => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 20))
    const picked = await Promise.all([
      ranges.reserve(4566, () => [], slow),
      ranges.reserve(4567, () => [], slow),
    ])
    assert.deepEqual(picked, [
      { from: 28000, to: 28009 },
      { from: 28010, to: 28019 },
    ])
  })

  test("a released range can be picked again", async () => {
    const ranges = new ListenerRanges()
    const first = await ranges.reserve(4566, () => [], none)
    ranges.release(first)
    assert.deepEqual(await ranges.reserve(4567, () => [], none), first)
  })

  test("a container's range never holds its own port", async () => {
    const ranges = new ListenerRanges()
    assert.deepEqual(await ranges.reserve(28003, () => [], none), { from: 28010, to: 28019 })
  })
})

describe("leftover containers", { skip: shellFakes }, () => {
  test("only containers whose app no longer runs are removed", async () => {
    const docker = fakeDocker()
    docker.leftover("aws-emulator-ui-9001", process.pid)
    docker.leftover("aws-emulator-ui-9002", endedPid())
    assert.deepEqual(await removeOrphans(docker.bin), ["aws-emulator-ui-9002"])
    assert.deepEqual(docker.containers(), ["aws-emulator-ui-9001"])
  })

  test("a leftover that can't be removed doesn't stop the others' removal", async () => {
    const docker = fakeDocker()
    docker.leftover("aws-emulator-ui-9001", endedPid())
    docker.removalInProgress("aws-emulator-ui-9001")
    docker.leftover("aws-emulator-ui-9002", endedPid())
    assert.deepEqual(await removeOrphans(docker.bin), ["aws-emulator-ui-9002"])
    assert.deepEqual(docker.containers(), ["aws-emulator-ui-9001"])
  })
})

describe("registry, with a fake docker", { skip: shellFakes }, () => {
  function newRegistry(options: Parameters<typeof fakeDocker>[0] = {}) {
    const docker = fakeDocker(options)
    const home = tempDir()
    const registry = new Registry({ watchdog, bin: undefined, home, docker: docker.bin, imageDir })
    return { registry, docker, home }
  }

  /**
   * Starts a container instance, then waits for the fake to hold its container:
   * a start resolves once the docker client runs, before it has said anything.
   */
  async function startContainer(
    registry: Registry,
    docker: ReturnType<typeof fakeDocker>,
    port?: number,
  ) {
    const chosen = port ?? (await freePort())
    const instance = await registry.start(chosen, "container")
    await waitUntil(() => docker.containers().includes(containerName(chosen)))
    return instance
  }

  /** The `docker run` command the fake got. */
  function runCommand(docker: ReturnType<typeof fakeDocker>): string[] {
    const run = docker.commands().find((args) => args[0] === "run")
    assert.ok(run, "docker run was called")
    return run
  }

  test("a container instance starts, is managed, reports its image's release, and stops", async () => {
    const { registry, docker } = newRegistry()
    assert.ok((await registry.runsAs()).includes("container"))
    const port = await freePort()
    const instance = await startContainer(registry, docker, port)
    assert.equal(instance.ownership, "managed")
    assert.equal(instance.runsAs, "container")
    assert.equal(instance.release, readContainerRelease(imageDir).release)
    const status = await instance.status()
    assert.equal(status.runsAs, "container")
    assert.deepEqual(docker.containers(), [containerName(port)])
    assert.ok(runCommand(docker).includes(`aws-emulator-ui.owner=${process.pid}`))

    await rejectsWithKind(() => registry.start(port, "container"), "conflict")
    await registry.stop(String(port))
    assert.equal(instance.process?.status().state, "stopped")
    assert.deepEqual(docker.containers(), [], "closing stdin ended the container")
  })

  test("the image is built once, from release.json", async () => {
    const { registry, docker } = newRegistry()
    const { release, sha256 } = readContainerRelease(imageDir)
    await startContainer(registry, docker)
    await startContainer(registry, docker)
    const builds = docker.commands().filter((args) => args[0] === "build")
    assert.equal(builds.length, 1)
    assert.deepEqual(valuesOf(builds[0], "--build-arg"), [
      `EMULATOR_VERSION=${release}`,
      `SHA256_AMD64=${sha256.amd64}`,
      `SHA256_ARM64=${sha256.arm64}`,
    ])
    assert.equal(builds[0].at(-1), imageDir)
    await registry.shutdown()
  })

  test("two container instances starting at once share one build of the image", async () => {
    const { registry, docker } = newRegistry({ buildMs: 1_000 })
    const [first, second] = [await freePort(), await freePort()]
    await Promise.all([
      startContainer(registry, docker, first),
      startContainer(registry, docker, second),
    ])
    const builds = docker.commands().filter((args) => args[0] === "build")
    assert.equal(builds.length, 1)
    await registry.shutdown()
  })

  test("a stop while two starts wait on one build cancels only its own start", async () => {
    const { registry, docker } = newRegistry({ buildMs: 1_000 })
    const [first, second] = [await freePort(), await freePort()]
    const starting = registry.start(first, "container")
    const kept = startContainer(registry, docker, second)
    await waitUntil(() => docker.commands().some((args) => args[0] === "build"))
    const stopped = await registry.stop(String(first))
    await starting
    assert.equal(stopped.process?.status().state, "stopped")
    await kept
    assert.ok(docker.built(), "the build went on for the other start")
    assert.deepEqual(docker.containers(), [containerName(second)])
    await registry.shutdown()
  })

  test("a start isn't failed by a leftover that can't be removed", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    docker.leftover("aws-emulator-ui-9001", endedPid())
    docker.removalInProgress("aws-emulator-ui-9001")
    const port = await freePort()
    await startContainer(registry, docker, port)
    assert.ok(docker.containers().includes(containerName(port)))
    await registry.shutdown()
  })

  test("a way to run an instance other than a process or a container is invalid", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    await rejectsWithKind(() => registry.start(28200, "docker" as RunsAs), "invalid")
    assert.ok(!docker.commands().some((args) => args[0] === "run"), "docker run wasn't called")
    assert.deepEqual(registry.all(), [])
  })

  test("a Docker that doesn't answer in time isn't waited on", async () => {
    const { registry } = newRegistry({ infoMs: 30_000 })
    const begun = Date.now()
    assert.ok(!(await registry.runsAs()).includes("container"))
    const waited = Date.now() - begun
    assert.ok(waited < 5_000, `waited ${waited} ms for docker info`)
  })

  test("a start waits longer for a slow Docker than a hello does", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true, infoMs: 4_000 })
    const instance = await startContainer(registry, docker)
    assert.equal(instance.ownership, "managed")
    await registry.stop(instance.id)
  })

  test("a stop during the first health check ends stopped, not exited", async () => {
    const { docker } = newRegistry({ imagePresent: true })
    const port = await freePort()
    let checking: (() => void) | undefined
    const checked = new Promise<void>((resolve) => {
      checking = resolve
    })
    let answer: (() => void) | undefined
    const container = new EmulatorContainer({
      docker: docker.bin,
      imageDir,
      port,
      runDir: join(tempDir(), String(port)),
      listener: { from: 28020, to: 28029 },
      owner: process.pid,
      ready: () =>
        new Promise<void>((resolve) => {
          answer = resolve
          checking?.()
        }),
    })
    await container.start()
    await checked
    await waitUntil(() => docker.containers().includes(containerName(port)))
    const stopping = container.stop()
    answer?.()
    await stopping
    assert.equal(container.status().state, "stopped")
  })

  test("an image Docker has already isn't built", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    await startContainer(registry, docker)
    assert.ok(!docker.commands().some((args) => args[0] === "build"))
    await registry.shutdown()
  })

  test("two container instances get ranges of their own", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    await startContainer(registry, docker)
    await startContainer(registry, docker)
    const ranges = docker
      .commands()
      .filter((args) => args[0] === "run")
      .map((args) => valuesOf(args, "--publish")[1])
    assert.equal(new Set(ranges).size, 2, ranges.join(", "))
    await registry.shutdown()
  })

  test("a container's range never holds its own port", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    // The first range's port: free here, or the test can't say anything.
    const port = 28003
    await startContainer(registry, docker, port)
    const range = valuesOf(runCommand(docker), "--publish")[1]
    const [from, to] = range.replace("127.0.0.1:", "").split(":")[0].split("-").map(Number)
    assert.ok(port < from || to < port, `${port} is in ${range}`)
    await registry.shutdown()
  })

  test("a stop while the image builds cancels the build, and nothing runs", async () => {
    const { registry, docker } = newRegistry({ buildMs: 5_000 })
    const port = await freePort()
    const starting = registry.start(port, "container")
    await waitUntil(() => docker.commands().some((args) => args[0] === "build"))
    const instance = await registry.stop(String(port))
    await starting
    assert.equal(instance.process?.status().state, "stopped")
    assert.ok(!docker.commands().some((args) => args[0] === "run"), "docker run wasn't called")
    // The build ended early, so it built no image.
    assert.equal(docker.built(), false)
  })

  test("a leftover whose app's pid now runs something else blocks its port, and says how to remove it", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    const port = await freePort()
    // This test's own pid stands in for a reused one: it runs, so the leftover stays.
    docker.leftover(containerName(port), process.pid)
    await assert.rejects(
      () => registry.start(port, "container"),
      (error: unknown) =>
        error instanceof EngineError &&
        error.kind === "conflict" &&
        error.message.includes(`docker rm --force ${containerName(port)}`),
    )
    assert.ok(!docker.commands().some((args) => args[0] === "run"), "docker run wasn't called")
  })

  test("Docker running Windows containers can't run one", async () => {
    const { registry } = newRegistry({ osType: "windows" })
    assert.ok(!(await registry.runsAs()).includes("container"))
    await assert.rejects(
      () => registry.start(28100, "container"),
      (error: unknown) =>
        error instanceof EngineError &&
        error.kind === "unavailable" &&
        error.message.includes("Linux containers"),
    )
  })

  test("removing leftovers while a start removes them too doesn't fail the start", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true, rmMs: 500 })
    const port = await freePort()
    docker.leftover(containerName(port), endedPid())
    const [removed] = await Promise.all([
      registry.removeOrphanContainers(),
      startContainer(registry, docker, port),
    ])
    assert.deepEqual(removed, [containerName(port)])
    const removals = docker.commands().filter((args) => args[0] === "rm")
    assert.equal(removals.length, 1, "one removal, shared")
    await registry.shutdown()
  })

  test("rootless Docker gets no --user; rootful Docker on Linux gets the person's", async () => {
    const rootless = newRegistry({ imagePresent: true, rootless: true })
    await startContainer(rootless.registry, rootless.docker)
    assert.deepEqual(valuesOf(runCommand(rootless.docker), "--user"), [])
    await rootless.registry.shutdown()

    const rootful = newRegistry({ imagePresent: true })
    await startContainer(rootful.registry, rootful.docker)
    const expected =
      process.platform === "linux" ? [`${process.getuid?.()}:${process.getgid?.()}`] : []
    assert.deepEqual(valuesOf(runCommand(rootful.docker), "--user"), expected)
    await rootful.registry.shutdown()
  })

  test("a start first removes containers an ended app left behind", async () => {
    const { registry, docker } = newRegistry({ imagePresent: true })
    const port = await freePort()
    docker.leftover(containerName(port), endedPid())
    await startContainer(registry, docker, port)
    assert.deepEqual(docker.containers(), [containerName(port)])
    const commands = docker.commands().map((args) => args[0])
    assert.ok(commands.indexOf("rm") < commands.indexOf("run"), commands.join(", "))
    await registry.shutdown()
  })

  test("without Docker, or without an image, nothing runs in a container", async () => {
    const port = await freePort()
    const { registry } = newRegistry({ down: true })
    assert.ok(!(await registry.runsAs()).includes("container"))
    await rejectsWithKind(() => registry.start(port, "container"), "unavailable")
    assert.deepEqual(registry.all(), [])

    const docker = fakeDocker()
    const noImage = new Registry({ watchdog, bin: undefined, home: tempDir(), docker: docker.bin })
    assert.ok(!(await noImage.runsAs()).includes("container"))
    await rejectsWithKind(() => noImage.start(port, "container"), "unavailable")
  })

  test("a container refuses a port another program holds", async () => {
    const { docker } = newRegistry({ imagePresent: true })
    const port = await freePort()
    const holder = spawn(process.execPath, [
      "-e",
      `require("node:net").createServer().listen(${port}, "127.0.0.1", () => console.log("up"))`,
    ])
    await new Promise((resolve) => holder.stdout.once("data", resolve))
    try {
      const container = new EmulatorContainer({
        docker: docker.bin,
        imageDir,
        port,
        runDir: join(tempDir(), String(port)),
        listener: { from: 28000, to: 28009 },
        owner: process.pid,
        ready: async () => {},
      })
      await rejectsWithKind(() => container.start(), "conflict")
      assert.equal(container.status().state, "stopped")
    } finally {
      holder.kill()
    }
  })

  /**
   * Starts the stand-in app in its own process group; resolves once its
   * container runs, and fails if the app exits first or takes over 30 s.
   */
  async function startApp(dockerBin: string, port: number) {
    const app = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("./fixtures/app-container.ts", import.meta.url)),
        dockerBin,
        tempDir(),
        String(port),
      ],
      { stdio: ["ignore", "pipe", "inherit"], detached: true },
    )
    const lines = createInterface({ input: app.stdout })
    let timer: NodeJS.Timeout | undefined
    try {
      await new Promise<void>((resolve, reject) => {
        lines.on("line", (line) => {
          if (line.startsWith("container started")) {
            resolve()
          }
        })
        app.once("exit", (code, signal) => {
          reject(new Error(`the app exited (${signal ?? code}) before its container started`))
        })
        timer = setTimeout(() => {
          reject(new Error("the app's container didn't start in 30 s"))
        }, 30_000)
      })
    } catch (error) {
      try {
        process.kill(-(app.pid ?? 0), "SIGKILL")
      } catch {
        // The app's whole group is already gone.
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
    return app
  }

  test("the container stops when the app is killed", async () => {
    const docker = fakeDocker({ imagePresent: true })
    const port = await freePort()
    const app = await startApp(docker.bin, port)
    await waitUntil(() => docker.containers().includes(containerName(port)))
    app.kill("SIGKILL")
    await waitUntil(() => docker.containers().length === 0)
  })

  test("the container stops when the app's whole process group is killed", async () => {
    const docker = fakeDocker({ imagePresent: true })
    const port = await freePort()
    const app = await startApp(docker.bin, port)
    await waitUntil(() => docker.containers().includes(containerName(port)))
    process.kill(-(app.pid ?? 0), "SIGKILL")
    await waitUntil(() => docker.containers().length === 0)
  })
})

describe("registry, with real Docker", {
  skip: process.env.AWS_EMULATOR_UI_TEST_DOCKER !== "1" && "AWS_EMULATOR_UI_TEST_DOCKER isn't 1",
}, () => {
  /** Whether Docker holds a container with the name. */
  function containerExists(name: string): boolean {
    const listed = execFileSync(
      "docker",
      ["ps", "--all", "--filter", `name=^${name}$`, "--format", "{{.Names}}"],
      { encoding: "utf8" },
    )
    return listed.trim() !== ""
  }

  test("a container instance answers from this machine, and goes when its app is killed", {
    timeout: 20 * 60_000,
  }, async () => {
    const home = tempDir()
    const port = await freePort()
    const app = spawn(
      process.execPath,
      [
        fileURLToPath(new URL("./fixtures/app-container.ts", import.meta.url)),
        "docker",
        home,
        String(port),
      ],
      { stdio: ["ignore", "pipe", "inherit"], detached: true },
    )
    const lines = createInterface({ input: app.stdout })
    await new Promise<void>((resolve) =>
      lines.on("line", (line) => line.startsWith("container started") && resolve()),
    )
    const runDir = join(home, ".aws", "emulator", String(port))
    // The endpoint the emulator advertises, the keys and the CA all work from here.
    await waitUntil(async () => {
      try {
        await checkHealth(await readConnection(runDir, port))
        return true
      } catch {
        return false
      }
    }, 120_000)
    assert.ok(containerExists(containerName(port)))

    app.kill("SIGKILL")
    await waitUntil(() => !containerExists(containerName(port)), 30_000)
  })
})

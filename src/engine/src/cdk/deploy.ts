// Deploys an already-synthesized assembly onto a managed instance, in a deploy
// worker of its own (deploy-worker.ts).

import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { isAbsolute, join, relative, resolve } from "node:path"
import { createInterface } from "node:readline"
import type { Readable } from "node:stream"

import { checkRegion } from "../calls/regions.ts"
import { EngineError } from "../errors.ts"
import { parseEvent, type WatchdogCommand } from "../instances/process.ts"
import type { Connection } from "../instances/run-folder.ts"
import type { DeployedStack, DeploymentProgress } from "../protocol.ts"
import { copyAssembly } from "./strip.ts"

export interface WorkerRun {
  /** How to run the worker: a Node binary and deploy-worker.ts, or its bundle. */
  worker: WatchdogCommand
  assembly: string
  connection: Connection
  /** The region the stacks are bootstrapped and deployed in (rule 16). */
  region: string
  account: string
  onProgress: (progress: Omit<DeploymentProgress, "instance">) => void
}

/** One stack an assembly declares. */
interface AssemblyStack {
  name: string
  /** The region its environment names, or undefined when it names none (unknown-region). */
  region?: string
}

interface Manifest {
  artifacts?: Record<
    string,
    {
      type?: string
      environment?: string
      properties?: { stackName?: string; directoryName?: string }
    }
  >
}

/**
 * The stacks an assembly declares, from its manifest, with those of every
 * nested assembly (a CDK Stage's), which the toolkit deploys too.
 */
function manifestStacks(assembly: string): AssemblyStack[] {
  let manifest: Manifest
  try {
    manifest = JSON.parse(readFileSync(join(assembly, "manifest.json"), "utf8"))
  } catch {
    throw new EngineError(
      "invalid",
      `${assembly} is not a cloud assembly (no readable manifest.json)`,
    )
  }
  const stacks: AssemblyStack[] = []
  for (const [id, artifact] of Object.entries(manifest.artifacts ?? {})) {
    if (artifact.type === "aws:cloudformation:stack") {
      const name = artifact.properties?.stackName ?? id
      stacks.push({ name, region: environmentRegion(artifact.environment) })
    }
    if (artifact.type === "cdk:cloud-assembly") {
      const nested = nestedAssembly(assembly, artifact.properties?.directoryName ?? id)
      stacks.push(...manifestStacks(nested))
    }
  }
  return stacks
}

/** A nested assembly's folder, refused unless it's inside the assembly's own. */
function nestedAssembly(assembly: string, directoryName: string): string {
  const folder = resolve(assembly, directoryName)
  const inside = relative(resolve(assembly), folder)
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    throw new EngineError("invalid", `${assembly} nests an assembly outside it: ${directoryName}`)
  }
  return folder
}

/**
 * The region of a stack's environment, "aws://<account>/<region>", or
 * undefined when it names none: an environment-agnostic stack says
 * unknown-region, and deploys into whichever region it's given.
 */
function environmentRegion(environment: string | undefined): string | undefined {
  const region = environment?.split("/")[3]
  if (region === undefined || region === "" || region === "unknown-region") {
    return undefined
  }
  return region
}

/** The stacks an assembly declares, by name, from its manifest. */
export function assemblyStacks(assembly: string): string[] {
  return manifestStacks(assembly).map((stack) => stack.name)
}

/**
 * Refuses an assembly with a stack whose environment names a region other
 * than region: it was synthesized for there, and deploying it here would put
 * its stack in the wrong region.
 */
export function checkStackRegions(assembly: string, region: string): void {
  const elsewhere = manifestStacks(assembly).filter(
    (stack) => stack.region !== undefined && stack.region !== region,
  )
  if (elsewhere.length > 0) {
    const named = elsewhere.map((stack) => `${stack.name} (${stack.region})`).join(", ")
    throw new EngineError(
      "invalid",
      `these stacks are for another region than ${region}: ${named}. Choose their region, or synthesize them for ${region}`,
    )
  }
}

/**
 * Runs one deployment and resolves with the stacks it deployed. It deploys
 * from a private copy of the assembly, so nothing ever writes into the
 * person's (rule 7), and gives the worker an environment that points at this
 * instance only: its checked endpoint and keys, its CA, and the region given.
 */
export async function runDeployment(run: WorkerRun): Promise<DeployedStack[]> {
  // It goes into the worker's config file: only a region's characters (rule 16).
  const region = checkRegion(run.region)
  const work = mkdtempSync(join(tmpdir(), "aws-emulator-ui-deploy-"))
  try {
    const assembly = join(work, "assembly")
    copyAssembly(run.assembly, assembly)
    const { connection } = run
    writeFileSync(
      join(work, "config"),
      `[default]\nregion = ${region}\nendpoint_url = ${connection.endpoint}\n`,
    )
    writeFileSync(
      join(work, "credentials"),
      `[default]\naws_access_key_id = ${connection.accessKeyId}\naws_secret_access_key = ${connection.secretAccessKey}\n` +
        (connection.sessionToken ? `aws_session_token = ${connection.sessionToken}\n` : ""),
    )
    writeFileSync(join(work, "ca.pem"), connection.ca)
    const env = {
      ...withoutAwsSettings(process.env),
      ELECTRON_RUN_AS_NODE: "1",
      AWS_CONFIG_FILE: join(work, "config"),
      AWS_SHARED_CREDENTIALS_FILE: join(work, "credentials"),
      NODE_EXTRA_CA_CERTS: join(work, "ca.pem"),
      CDK_DISABLE_CLI_TELEMETRY: "true",
    }
    return await runWorker(run, assembly, env)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/**
 * The environment without anything that could point the SDK elsewhere: AWS_*
 * (profiles, keys, endpoints, regions), CDK_* and NODE_EXTRA_CA_CERTS.
 */
function withoutAwsSettings(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) =>
        !name.startsWith("AWS_") && !name.startsWith("CDK_") && name !== "NODE_EXTRA_CA_CERTS",
    ),
  )
}

interface WorkerEvent {
  progress?: { level: DeploymentProgress["level"]; message: string }
  done?: { stacks: DeployedStack[] }
  error?: string
}

function runWorker(
  run: WorkerRun,
  assembly: string,
  env: NodeJS.ProcessEnv,
): Promise<DeployedStack[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(run.worker.node, [run.worker.script], {
      env,
      stdio: ["pipe", "ignore", "pipe", "pipe"],
    })
    let result: DeployedStack[] | undefined
    let failure: string | undefined
    let stderr = ""
    child.stderr?.setEncoding("utf8").on("data", (text: string) => {
      stderr = (stderr + text).slice(-4000)
    })
    const events = createInterface({ input: child.stdio[3] as Readable })
    events.on("line", (line) => {
      const event = parseEvent<WorkerEvent>(line)
      if (!event) {
        failure = `the deploy worker wrote a line that isn't JSON: ${line.slice(0, 200)}`
      } else if (event.progress) {
        run.onProgress(event.progress)
      } else if (event.done) {
        result = event.done.stacks
      } else if (event.error !== undefined) {
        failure = event.error
      }
    })
    child.once("error", (error) =>
      reject(new EngineError("unavailable", `start the deploy worker: ${error.message}`)),
    )
    // fd 3 closes when the worker exits, after its last event.
    events.once("close", () => {
      if (result) {
        resolve(result)
      } else {
        const why = failure ?? (stderr.trim() || "the deploy worker stopped without a result")
        reject(new EngineError("instance", `deployment failed: ${why}`))
      }
    })
    // A worker that exits first makes this write fail (EPIPE). The close of fd 3
    // reports that; without a listener, the error would crash the app.
    child.stdin?.on("error", () => {})
    const request = { assembly, account: run.account, region: run.region }
    child.stdin?.write(`${JSON.stringify(request)}\n`)
  })
}

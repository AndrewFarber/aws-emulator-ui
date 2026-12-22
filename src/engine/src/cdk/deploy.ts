// Deploys an already-synthesized assembly onto a managed instance, in a deploy
// worker of its own (deploy-worker.ts).

import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import type { Readable } from "node:stream"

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
  account: string
  onProgress: (progress: Omit<DeploymentProgress, "instance">) => void
}

/** The stacks an assembly declares, by name, from its manifest. */
export function assemblyStacks(assembly: string): string[] {
  let manifest: {
    artifacts?: Record<string, { type?: string; properties?: { stackName?: string } }>
  }
  try {
    manifest = JSON.parse(readFileSync(join(assembly, "manifest.json"), "utf8"))
  } catch {
    throw new EngineError(
      "invalid",
      `${assembly} is not a cloud assembly (no readable manifest.json)`,
    )
  }
  return Object.entries(manifest.artifacts ?? {})
    .filter(([, artifact]) => artifact.type === "aws:cloudformation:stack")
    .map(([id, artifact]) => artifact.properties?.stackName ?? id)
}

/**
 * Runs one deployment and resolves with the stacks it deployed. It deploys
 * from a private copy of the assembly, so nothing ever writes into the
 * person's (rule 7), and gives the worker an environment that points at this
 * instance only: its checked endpoint, region and keys, and its CA.
 */
export async function runDeployment(run: WorkerRun): Promise<DeployedStack[]> {
  const work = mkdtempSync(join(tmpdir(), "aws-emulator-ui-deploy-"))
  try {
    const assembly = join(work, "assembly")
    copyAssembly(run.assembly, assembly)
    const { connection } = run
    writeFileSync(
      join(work, "config"),
      `[default]\nregion = ${connection.region}\nendpoint_url = ${connection.endpoint}\n`,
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
    const request = { assembly, account: run.account, region: run.connection.region }
    child.stdin?.write(`${JSON.stringify(request)}\n`)
  })
}

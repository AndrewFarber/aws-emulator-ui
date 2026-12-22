// The deploy worker: bootstraps an instance if it needs it and deploys one
// already-synthesized assembly onto it, through the CDK's own toolkit
// (ontology rule 10). It never synthesizes or runs the assembly's code.
//
// The engine runs it with Electron's own binary as plain Node, in an
// environment that points the AWS SDK at one instance and nowhere else:
// AWS_CONFIG_FILE and AWS_SHARED_CREDENTIALS_FILE (its endpoint, region and
// keys) and NODE_EXTRA_CA_CERTS (its CA). Each deployment gets its own worker,
// so deployments onto different instances can't mix those up.
//
//   stdin   one JSON line: {"assembly": "...", "account": "...", "region": "..."};
//           when it closes later (the app went away), the worker stops
//   fd 3    events, one JSON object per line:
//             {"progress": {"level": "info", "message": "..."}}
//             {"done": {"stacks": [{"name": "...", "outputs": {...}}]}}
//             {"error": "..."}

import { createWriteStream } from "node:fs"
import { createInterface } from "node:readline"

import {
  BaseCredentials,
  BootstrapEnvironments,
  StackSelectionStrategy,
  Toolkit,
} from "@aws-cdk/toolkit-lib"

interface Request {
  assembly: string
  account: string
  region: string
}

const events = createWriteStream("", { fd: 3 })
const send = (event: object) => events.write(`${JSON.stringify(event)}\n`)

/** The progress levels worth showing; the toolkit's trace and debug aren't. */
const shown = new Set(["info", "warn", "error", "result"])

const toolkit = new Toolkit({
  sdkConfig: { baseCredentials: BaseCredentials.awsCliCompatible() },
  ioHost: {
    notify: async (message) => {
      if (shown.has(message.level)) {
        send({ progress: { level: message.level, message: String(message.message) } })
      }
    },
    // No one to ask: take each question's default answer.
    requestResponse: async (message) => message.defaultResponse,
  },
})

/** Reads the request, deploys, reports, and exits. */
async function main(): Promise<void> {
  const lines = createInterface({ input: process.stdin })
  const request = await new Promise<Request>((resolve) =>
    lines.once("line", (line) => resolve(JSON.parse(line) as Request)),
  )
  // The app closing our stdin means it went away: stop deploying.
  lines.on("close", () => process.exit(1))

  try {
    const assembly = await toolkit.fromAssemblyDirectory(request.assembly)
    await toolkit.bootstrap(
      BootstrapEnvironments.fromList([`aws://${request.account}/${request.region}`]),
    )
    const deployed = await toolkit.deploy(assembly, {
      stacks: { strategy: StackSelectionStrategy.ALL_STACKS },
    })
    send({
      done: {
        stacks: deployed.stacks.map((stack) => ({ name: stack.stackName, outputs: stack.outputs })),
      },
    })
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) })
  }
  events.end(() => process.exit(0))
}

void main()

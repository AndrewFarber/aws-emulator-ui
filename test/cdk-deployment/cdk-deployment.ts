// End to end through the engine: start a managed emulator, check the sample
// assembly, strip it (MODE=strip), deploy it, verify what it created, then
// delete the stack. run.sh synthesizes the assembly and holds the guards.
//
//   node test/cdk-deployment/cdk-deployment.ts <strip|emulator> <port> <synthesized assembly> <work folder>
//
// The AWS CLI checks some of it (DynamoDB's table and item, a Lambda invoke)
// independently of the engine, pointed at the instance through its run folder.
// Before it exits, it writes the emulator's log to <work folder>/emulator.log,
// which CI uploads when a run fails.

import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { Engine } from "../../src/engine/src/engine.ts"
import type { MethodName, Methods } from "../../src/engine/src/protocol.ts"

const [mode, port, synth, work] = process.argv.slice(2)
if (!["strip", "emulator"].includes(mode) || !port || !synth || !work) {
  console.error("usage: cdk-deployment.ts <strip|emulator> <port> <assembly> <work folder>")
  process.exit(2)
}

/** The region every call and the deployment go to: the sample is synthesized without one. */
const region = "us-east-1"

const engineDir = fileURLToPath(new URL("../../src/engine/", import.meta.url))
const engine = new Engine(
  {
    version: "cdk-deployment-test",
    catalogs: join(engineDir, "catalogs"),
    watchdog: { node: process.execPath, script: join(engineDir, "src/instances/watchdog.ts") },
    deployWorker: { node: process.execPath, script: join(engineDir, "src/cdk/deploy-worker.ts") },
  },
  (method, params) => {
    if (method === "deployment.progress" && "message" in params && params.level !== "info") {
      console.log(`    ${params.level}: ${params.message.split("\n")[0]}`)
    }
  },
)

let passed = 0
let failed = 0
function check(name: string, want: unknown, got: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    console.log(`  PASS  ${name}`)
    passed += 1
  } else {
    console.log(`  FAIL  ${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
    failed += 1
  }
}

/** Runs an engine method, throwing its error. */
async function request<M extends MethodName>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  const envelope = await engine.request(method, params)
  if (!envelope.ok) {
    throw new Error(`${method}: ${envelope.error.message}`)
  }
  return envelope.result
}

/** One call through the engine; undefined with the error's code when it fails. */
async function call(instance: string, service: string, operation: string, input?: unknown) {
  const envelope = await engine.request("call", { instance, region, service, operation, input })
  return envelope.ok
    ? (envelope.result.output as Record<string, unknown>)
    : { error: envelope.error.code }
}

try {
  console.log(`== start a managed aws-emulator on :${port} (mode: ${mode})`)
  const started = await request("instances.start", { port: Number(port) })
  const instance = started.id
  const deadline = Date.now() + 60_000
  for (;;) {
    const listed = await request("instances.list", {})
    if (listed.some((i) => i.id === instance && i.healthy)) break
    if (Date.now() > deadline) throw new Error("the emulator didn't become healthy")
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  console.log("== check what the release covers")
  const original = await request("assembly.check", { instance, assembly: synth })
  const custom = original.resources.filter((r) => r.custom)
  console.log(
    `  ${custom.length} custom resources; not created: ${original.resources.filter((r) => r.created === false).length}`,
  )
  check("the sample has its custom resources", 4, custom.length)

  let assembly = synth
  if (mode === "strip") {
    console.log("== strip custom resources")
    assembly = join(work, "cdk.out")
    const report = await request("assembly.strip", { assembly: synth, destination: assembly })
    check("strip removes every custom resource", custom.length, report.stripped.length)
    const after = await request("assembly.check", { instance, assembly })
    check("no custom resources after strip", 0, after.resources.filter((r) => r.custom).length)
  }

  console.log("== deploy")
  const startedAt = Date.now()
  const deployed = await engine.request("assembly.deploy", { instance, region, assembly })
  console.log(`  (${Math.round((Date.now() - startedAt) / 1000)}s)`)
  check("deploy succeeds", true, deployed.ok)
  if (!deployed.ok) {
    console.log(`  ${deployed.error.message}`)
  } else {
    const outputs = deployed.result.stacks.find((s) => s.name === "SampleStack")?.outputs ?? {}
    console.log(`  ${JSON.stringify(outputs)}`)
    if (mode === "emulator") {
      check("the result lists the custom resources", 4, deployed.result.customResources.length)
    }

    console.log("== verify")
    const run = join(process.env.HOME ?? "", ".aws", "emulator", port)
    const aws = (...args: string[]) => {
      try {
        return execFileSync("aws", args, {
          encoding: "utf8",
          env: {
            ...process.env,
            AWS_CONFIG_FILE: join(run, "config"),
            AWS_SHARED_CREDENTIALS_FILE: join(run, "emulator_credentials"),
          },
        }).trim()
      } catch (error) {
        return `failed: ${(error as Error).message.split("\n")[0]}`
      }
    }
    const bucket = outputs.BucketName ?? ""
    const table = outputs.TableName ?? ""
    check(
      "bucket exists",
      undefined,
      (await call(instance, "s3", "HeadBucket", { Bucket: bucket })).error,
    )
    const buckets = (await call(instance, "s3", "ListBuckets")).Buckets as
      | { Name: string }[]
      | undefined
    check("the engine lists the bucket", true, buckets?.some((b) => b.Name === bucket) ?? false)
    check(
      "table exists",
      "ACTIVE",
      aws(
        "dynamodb",
        "describe-table",
        "--table-name",
        table,
        "--query",
        "Table.TableStatus",
        "--output",
        "text",
      ),
    )
    const functions = (await call(instance, "lambda", "ListFunctions")).Functions as {
      FunctionName: string
    }[]
    const greeter = functions.find((f) => f.FunctionName.includes("GreeterFn"))?.FunctionName ?? ""
    const response = join(work, "invoke.json")
    aws(
      "lambda",
      "invoke",
      "--function-name",
      greeter,
      "--cli-binary-format",
      "raw-in-base64-out",
      "--payload",
      JSON.stringify({ RequestType: "Create", ResourceProperties: { Name: "direct" } }),
      response,
    )
    let greeting = ""
    try {
      greeting = JSON.parse(readFileSync(response, "utf8")).Data?.Greeting ?? ""
    } catch {
      // No response file: the invoke failed, and the check says so.
    }
    check("plain Lambda invoke (Python, emulator runtime)", "hello, direct", greeting)

    const objects = await call(instance, "s3", "ListObjectsV2", { Bucket: bucket })
    const seed = aws(
      "dynamodb",
      "get-item",
      "--table-name",
      table,
      "--key",
      '{"pk":{"S":"seed"}}',
      "--query",
      "Item.msg.S",
      "--output",
      "text",
    )
    if (mode === "strip") {
      check("BucketDeployment stripped (bucket empty)", 0, objects.KeyCount ?? 0)
      check("AwsCustomResource stripped (no seed item)", "None", seed)
      check("GreetingOutput dropped", undefined, outputs.GreetingOutput)
    } else {
      check("BucketDeployment copied hello.txt", 1, objects.KeyCount ?? 0)
      check("AwsCustomResource seeded DynamoDB", "hello from AwsCustomResource", seed)
      check("cr.Provider (Python) returned data", "hello, emulator", outputs.GreetingOutput)
    }

    console.log("== delete the stack")
    await call(instance, "cloudformation", "DeleteStack", { StackName: "SampleStack" })
    const gone = Date.now() + 120_000
    let status = ""
    for (;;) {
      const described = await call(instance, "cloudformation", "DescribeStacks", {
        StackName: "SampleStack",
      })
      status =
        (described.Stacks as { StackStatus: string }[] | undefined)?.[0]?.StackStatus ?? "gone"
      if (
        status === "gone" ||
        status === "DELETE_COMPLETE" ||
        status.endsWith("_FAILED") ||
        Date.now() > gone
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    check("stack deleted", true, status === "gone" || status === "DELETE_COMPLETE")
    // A HEAD answer has no body, so the error code is NotFound or NoSuchBucket.
    const head = await call(instance, "s3", "HeadBucket", { Bucket: bucket })
    check("bucket deleted", true, head.error !== undefined)
  }
} catch (error) {
  console.log(`  FAIL  ${(error as Error).message}`)
  failed += 1
} finally {
  await saveEmulatorLog()
  await engine.shutdown()
}

/** Writes the managed instance's log (the engine keeps it in memory) into the work folder. */
async function saveEmulatorLog(): Promise<void> {
  // A managed instance's ID is its port.
  const logs = await engine.request("instances.logs", { instance: port, after: -1 })
  if (!logs.ok) {
    console.log(`  (no emulator log: ${logs.error.message})`)
    return
  }
  const text = logs.result.lines.map((line) => `${line.text}\n`).join("")
  writeFileSync(join(work, "emulator.log"), text)
}

console.log(`== result: ${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

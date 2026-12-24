// Regions (ontology rule 16): what the engine accepts as one, the global
// services' home regions, signing for the region a call names, the global
// services' history, and assemblies synthesized for another region.

import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { type HistoryEvent, regionWriteEvents } from "../src/calls/active.ts"
import { clientFor } from "../src/calls/clients.ts"
import { checkRegion, homeRegions, regionFor, regions } from "../src/calls/regions.ts"
import { SdkService } from "../src/calls/sdk-service.ts"
import type { SmithyDocument } from "../src/catalog/smithy.ts"
import type { EventSources } from "../src/catalog/store.ts"
import { CatalogStore } from "../src/catalog/store.ts"
import { assemblyStacks, checkStackRegions, runDeployment } from "../src/cdk/deploy.ts"
import { EngineError } from "../src/errors.ts"
import type { Call, CallResult } from "../src/protocol.ts"
import { tempDir } from "./fixtures/helpers.ts"

describe("what counts as a region", () => {
  test("a region's shape passes", () => {
    for (const region of ["us-east-1", "eu-west-1", "ap-southeast-7", "us-gov-west-1"]) {
      assert.equal(checkRegion(region), region)
    }
  })

  test("anything else is refused, newlines above all: a region goes into a config file", () => {
    const refused = [
      "",
      "US-EAST-1",
      "us-east",
      "eu-west-1 ",
      "us-east-1\nendpoint_url = https://example.com",
      "../us-east-1",
      undefined,
      42,
    ]
    for (const region of refused) {
      assert.throws(
        () => checkRegion(region),
        (error: unknown) => error instanceof EngineError && error.kind === "invalid",
        JSON.stringify(region),
      )
    }
  })

  test("the offered regions are sorted, distinct and each a region; us-east-1 among them", () => {
    assert.deepEqual([...regions].sort(), regions)
    assert.equal(new Set(regions).size, regions.length)
    for (const region of regions) {
      checkRegion(region)
    }
    assert.ok(regions.includes("us-east-1"))
  })
})

describe("global services", () => {
  test("are called in their home region; every other service in the region given", () => {
    assert.equal(regionFor("iam", "eu-west-1"), "us-east-1")
    assert.equal(regionFor("globalaccelerator", "eu-west-1"), "us-west-2")
    assert.equal(regionFor("sqs", "eu-west-1"), "eu-west-1")
  })

  test("are sorted by service ID, each home an offered region", () => {
    const ids = Object.keys(homeRegions)
    assert.deepEqual([...ids].sort(), ids)
    for (const home of Object.values(homeRegions)) {
      assert.ok(regions.includes(home), home)
    }
  })

  test("are each a service of the shipped catalog", async () => {
    const store = new CatalogStore(fileURLToPath(new URL("../catalogs/", import.meta.url)))
    const list = await store.listServices(store.catalogFor(undefined))
    const shipped = new Set(list.services.map((s) => s.service))
    for (const service of Object.keys(homeRegions)) {
      assert.ok(shipped.has(service), `${service} isn't in the shipped catalog`)
    }
  })
})

describe("signing", () => {
  test("a client signs for the region it's given, not the run folder's", async () => {
    const model: SmithyDocument = {
      smithy: "2.0",
      shapes: {
        "test.regions#Thing": {
          type: "service",
          traits: { "aws.protocols#awsJson1_0": {}, "aws.auth#sigv4": { name: "thing" } },
          operations: [{ target: "test.regions#Ping" }],
        },
        "test.regions#Ping": { type: "operation" },
      },
    }
    // SigV4's Authorization header: Credential=<key>/<date>/<region>/<service>/aws4_request.
    const signedFor: string[] = []
    const server = createServer((request, response) => {
      signedFor.push(String(request.headers.authorization).split("/")[2])
      response.writeHead(200, { "content-type": "application/x-amz-json-1.0" })
      response.end("{}")
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const { port } = server.address() as AddressInfo
    const connection = {
      endpoint: `http://127.0.0.1:${port}`,
      region: "us-east-1",
      accessKeyId: "test",
      secretAccessKey: "test",
      ca: "",
    }
    const service = new SdkService(model)
    try {
      await clientFor(connection, "eu-west-1", service).send("Ping", {})
      await clientFor(connection, "us-east-1", service).send("Ping", {})
      await clientFor(connection, "eu-west-1", service).send("Ping", {})
    } finally {
      server.close()
    }
    assert.deepEqual(signedFor, ["eu-west-1", "us-east-1", "eu-west-1"])
    assert.equal(
      clientFor(connection, "eu-west-1", service),
      clientFor(connection, "eu-west-1", service),
      "a region's client is made once",
    )
  })
})

describe("the history of a region", () => {
  const sources: EventSources = new Map([
    ["sqs.amazonaws.com", [{ service: "sqs", operations: new Set(["CreateQueue"]) }]],
    ["iam.amazonaws.com", [{ service: "iam", operations: new Set(["CreateRole"]) }]],
  ])

  function event(source: string, name: string): HistoryEvent {
    return { EventSource: source, EventName: name, EventTime: "t", CloudTrailEvent: "{}" }
  }

  /** A caller whose LookupEvents answers with each region's events, recording the regions read. */
  function regionCaller(byRegion: Record<string, HistoryEvent[]>) {
    const read: string[] = []
    const caller = {
      call: async (call: Call): Promise<CallResult> => {
        read.push(call.region)
        return { output: { Events: byRegion[call.region] ?? [] }, durationMs: 0 }
      },
    }
    return { caller, read }
  }

  test("has its own services' events, and the global services' from their home regions only", async () => {
    const { caller, read } = regionCaller({
      "eu-west-1": [event("sqs.amazonaws.com", "CreateQueue"), event("iam.amazonaws.com", "X")],
      "us-east-1": [
        event("sqs.amazonaws.com", "CreateQueue"),
        event("iam.amazonaws.com", "CreateRole"),
      ],
    })
    const events = await regionWriteEvents(caller, "9297", "eu-west-1", sources)
    assert.deepEqual(
      events.map((e) => `${e.EventSource} ${e.EventName}`),
      ["sqs.amazonaws.com CreateQueue", "iam.amazonaws.com CreateRole"],
    )
    assert.ok(read.includes("eu-west-1") && read.includes("us-east-1"), read.join(", "))
  })

  test("in a home region counts its global events once", async () => {
    const { caller } = regionCaller({
      "us-east-1": [
        event("sqs.amazonaws.com", "CreateQueue"),
        event("iam.amazonaws.com", "CreateRole"),
      ],
    })
    const events = await regionWriteEvents(caller, "9297", "us-east-1", sources)
    assert.deepEqual(
      events.map((e) => e.EventName),
      ["CreateQueue", "CreateRole"],
    )
  })

  test("reads each region's history once, the home region's too", async () => {
    const { caller, read } = regionCaller({})
    await regionWriteEvents(caller, "9297", "us-east-1", sources)
    const homes = new Set(Object.values(homeRegions))
    assert.deepEqual([...read].sort(), [...homes].sort())
  })
})

describe("deploying into a region", () => {
  function assembly(environment: string): string {
    const folder = tempDir()
    const manifest = {
      version: "48.0.0",
      artifacts: {
        Here: {
          type: "aws:cloudformation:stack",
          environment: "aws://unknown-account/unknown-region",
        },
        There: { type: "aws:cloudformation:stack", environment },
      },
    }
    writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest))
    return folder
  }

  test("an environment-agnostic stack, or one for the region, deploys there", () => {
    checkStackRegions(assembly("aws://unknown-account/unknown-region"), "eu-west-1")
    checkStackRegions(assembly("aws://123456789012/eu-west-1"), "eu-west-1")
  })

  test("a stack synthesized for another region is refused, named", () => {
    assert.throws(
      () => checkStackRegions(assembly("aws://123456789012/us-west-2"), "eu-west-1"),
      (error: unknown) =>
        error instanceof EngineError &&
        error.kind === "invalid" &&
        error.message.includes("There (us-west-2)"),
    )
  })

  // A CDK Stage synthesizes into a nested assembly, and the toolkit deploys
  // its stacks too (ALL_STACKS selects recursively).
  function stagedAssembly(environment: string): string {
    const folder = tempDir()
    const top = {
      version: "48.0.0",
      artifacts: {
        "assembly-Prod": {
          type: "cdk:cloud-assembly",
          properties: { directoryName: "assembly-Prod", displayName: "Prod" },
        },
      },
    }
    const nested = {
      version: "48.0.0",
      artifacts: {
        ProdApi: {
          type: "aws:cloudformation:stack",
          environment,
          properties: { stackName: "Prod-Api" },
        },
      },
    }
    mkdirSync(join(folder, "assembly-Prod"))
    writeFileSync(join(folder, "manifest.json"), JSON.stringify(top))
    writeFileSync(join(folder, "assembly-Prod", "manifest.json"), JSON.stringify(nested))
    return folder
  }

  test("a Stage's stacks count: their names, and their regions", () => {
    assert.deepEqual(assemblyStacks(stagedAssembly("aws://123456789012/eu-west-1")), ["Prod-Api"])
    checkStackRegions(stagedAssembly("aws://123456789012/eu-west-1"), "eu-west-1")
    assert.throws(
      () => checkStackRegions(stagedAssembly("aws://123456789012/us-west-2"), "eu-west-1"),
      (error: unknown) =>
        error instanceof EngineError && error.message.includes("Prod-Api (us-west-2)"),
    )
  })

  test("a nested assembly outside the assembly's folder is refused", () => {
    const folder = tempDir()
    const top = {
      version: "48.0.0",
      artifacts: {
        Out: { type: "cdk:cloud-assembly", properties: { directoryName: "../elsewhere" } },
      },
    }
    writeFileSync(join(folder, "manifest.json"), JSON.stringify(top))
    assert.throws(
      () => assemblyStacks(folder),
      (error: unknown) => error instanceof EngineError && error.kind === "invalid",
    )
  })

  test("a deployment refuses what isn't a region before writing anything", async () => {
    const connection = {
      endpoint: "https://127.0.0.1:1",
      region: "us-east-1",
      accessKeyId: "a",
      secretAccessKey: "b",
      ca: "",
    }
    await assert.rejects(
      runDeployment({
        worker: { node: "/nonexistent/node", script: "/nonexistent/worker.js" },
        assembly: tempDir(),
        connection,
        region: "us-east-1\nendpoint_url = https://example.com",
        account: "000000000000",
        onProgress: () => {},
      }),
      (error: unknown) => error instanceof EngineError && error.kind === "invalid",
    )
  })
})

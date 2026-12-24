// Calls without an emulator: input and output conversion, streaming, the
// client built from a model, and the kinds of SDK errors.

import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { toEngineError } from "../src/calls/caller.ts"
import { clientFor } from "../src/calls/clients.ts"
import { SdkService, sdkServiceFor } from "../src/calls/sdk-service.ts"
import { fromSdkOutput, streams, toSdkInput } from "../src/calls/shapes.ts"
import type { SmithyDocument } from "../src/catalog/smithy.ts"
import { CatalogStore } from "../src/catalog/store.ts"
import { EngineError } from "../src/errors.ts"
import type { Shape } from "../src/protocol.ts"

const shapes = new Map<string, Shape>([
  [
    "t#Input",
    {
      id: "t#Input",
      type: "structure",
      members: [
        { name: "RetainUntil", shape: "t#Time", location: "body" },
        { name: "Data", shape: "t#Bytes", location: "body" },
        { name: "Times", shape: "t#Times", location: "body" },
        { name: "Choice", shape: "t#Choice", location: "body" },
      ],
    },
  ],
  ["t#Time", { id: "t#Time", type: "timestamp" }],
  ["t#Bytes", { id: "t#Bytes", type: "blob" }],
  ["t#Times", { id: "t#Times", type: "list", element: "t#Time" }],
  [
    "t#Choice",
    {
      id: "t#Choice",
      type: "union",
      members: [
        { name: "A", shape: "t#Bytes", location: "body" },
        { name: "B", shape: "t#Time", location: "body" },
      ],
    },
  ],
])

describe("input", () => {
  test("timestamps become Dates and base64 becomes bytes, in lists and unions too", () => {
    const input = toSdkInput(
      {
        RetainUntil: "2026-12-31T00:00:00Z",
        Data: "aGVsbG8=",
        Times: [1767139200],
        Choice: { B: "2026-12-31T00:00:00Z" },
      },
      "t#Input",
      shapes,
    ) as Record<string, unknown>
    assert.deepEqual(input.RetainUntil, new Date("2026-12-31T00:00:00Z"))
    assert.equal(Buffer.from(input.Data as Uint8Array).toString(), "hello")
    assert.deepEqual(input.Times, [new Date("2025-12-31T00:00:00Z")])
    assert.deepEqual(input.Choice, { B: new Date("2026-12-31T00:00:00Z") })
  })

  test("an empty input is an empty object", () => {
    for (const empty of [undefined, null, {}]) {
      assert.deepEqual(toSdkInput(empty, "t#Input", shapes), {})
    }
    assert.deepEqual(toSdkInput(undefined, undefined, shapes), {})
  })

  test("unknown members, two union members and a bad time are refused", () => {
    const refused = [
      { Colour: "blue" },
      { Choice: { A: "aGk=", B: "2026-12-31T00:00:00Z" } },
      { RetainUntil: "not a time" },
      { Times: "not a list" },
    ]
    for (const input of refused) {
      assert.throws(
        () => toSdkInput(input, "t#Input", shapes),
        (e: unknown) => e instanceof EngineError && e.kind === "invalid",
        JSON.stringify(input),
      )
    }
    assert.throws(() => toSdkInput({ Bucket: "x" }, undefined, shapes), EngineError)
  })
})

describe("output", () => {
  test("drops the SDK's metadata, writes Dates as ISO and bytes as base64", () => {
    const output = fromSdkOutput({
      $metadata: { requestId: "req-1" },
      Buckets: [{ Name: "demo", CreationDate: new Date("2026-12-04T10:00:00Z") }],
      Body: new Uint8Array([104, 105]),
    })
    assert.deepEqual(output, {
      Buckets: [{ Name: "demo", CreationDate: "2026-12-04T10:00:00.000Z" }],
      Body: "aGk=",
    })
  })
})

describe("operations", () => {
  test("streaming ones are found from the model", async () => {
    const store = new CatalogStore(fileURLToPath(new URL("../catalogs/", import.meta.url)))
    const model = await store.service(store.catalogFor(undefined), "s3")
    const shapesOf = (name: string) => {
      const operation = model.operations.find((o) => o.name === name)
      return [operation?.input, operation?.output]
    }
    // PutObject streams its input body, GetObject its output body, and
    // SelectObjectContent returns an event stream.
    for (const name of ["PutObject", "GetObject", "SelectObjectContent"]) {
      assert.equal(streams(shapesOf(name), model.shapes), true, name)
    }
    assert.equal(streams(shapesOf("ListBuckets"), model.shapes), false)
  })

  test("each has a Command class built from the model; anything else has none", async () => {
    const store = new CatalogStore(fileURLToPath(new URL("../catalogs/", import.meta.url)))
    const release = store.catalogFor(undefined)
    const s3 = sdkServiceFor(await store.document(release, "s3"))
    assert.equal(typeof s3.command("ListBuckets"), "function")
    assert.equal(s3.command("NoSuchOperation"), undefined)
    await assert.rejects(
      store.document(release, "nosuchservice"),
      (e: unknown) => e instanceof EngineError && e.kind === "notFound",
    )
  })

  test("the protocol and signing name come from the model's traits", async () => {
    const store = new CatalogStore(fileURLToPath(new URL("../catalogs/", import.meta.url)))
    const release = store.catalogFor(undefined)
    const document = async (id: string) => store.document(release, id)
    const s3 = sdkServiceFor(await document("s3"))
    assert.equal(s3.protocolTrait, "aws.protocols#restXml")
    assert.equal(s3.signingName, "s3")
    const kvs = sdkServiceFor(await document("cloudfrontkeyvaluestore"))
    assert.equal(kvs.signingName, "cloudfront-keyvaluestore")
    // CloudWatch offers three protocols: JSON 1.0 first, the others on request.
    const cloudwatch = await document("cloudwatch")
    assert.equal(sdkServiceFor(cloudwatch).protocolTrait, "aws.protocols#awsJson1_0")
    const cbor = new SdkService(cloudwatch, "smithy.protocols#rpcv2Cbor")
    assert.equal(cbor.protocolTrait, "smithy.protocols#rpcv2Cbor")
    assert.throws(() => new SdkService(cloudwatch, "aws.protocols#restXml"))
  })

  test("two releases of a service read errors by their own model, signed with its name", async () => {
    // The SDK keeps one error registry per namespace for the whole process,
    // and falls back to it: the first release's errors mustn't shadow the
    // second's. The same error's member is a string in one model and a
    // timestamp in the other.
    const model = (when: string): SmithyDocument => ({
      smithy: "2.0",
      shapes: {
        "test.errors#Thing": {
          type: "service",
          traits: { "aws.protocols#awsJson1_0": {}, "aws.auth#sigv4": { name: "thing" } },
          operations: [{ target: "test.errors#Break" }],
        },
        "test.errors#Break": { type: "operation", errors: [{ target: "test.errors#Broken" }] },
        "test.errors#Broken": {
          type: "structure",
          traits: { "smithy.api#error": "client" },
          members: { When: { target: when } },
        },
      },
    })
    const signedFor: string[] = []
    const server = createServer((request, response) => {
      signedFor.push(String(request.headers.authorization).split("/")[3])
      response.writeHead(400, { "content-type": "application/x-amz-json-1.0" })
      response.end(JSON.stringify({ __type: "test.errors#Broken", When: 1767139200 }))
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
    try {
      const cases: [shape: string, read: unknown][] = [
        ["smithy.api#String", 1767139200],
        ["smithy.api#Timestamp", new Date("2025-12-31T00:00:00Z")],
      ]
      for (const [shape, read] of cases) {
        const client = clientFor(connection, "us-east-1", new SdkService(model(shape)))
        await assert.rejects(client.send("Break", {}), (error: Record<string, unknown>) => {
          assert.equal(error.name, "Broken")
          assert.deepEqual(error.When, read, shape)
          return true
        })
      }
    } finally {
      server.close()
    }
    // SigV4's credential scope names the model's signing name, not the service's.
    assert.deepEqual(signedFor, ["thing", "thing"])
  })
})

describe("errors", () => {
  test("SDK errors get kinds: 501, 404, other answers, no answer, refused input", () => {
    const answered = (status: number, name: string) =>
      Object.assign(new Error(`${name} message`), { name, $metadata: { httpStatusCode: status } })
    const cases: [unknown, string, string | undefined][] = [
      [answered(501, "NotImplemented"), "unsupported", "NotImplemented"],
      [answered(404, "NoSuchBucket"), "notFound", "NoSuchBucket"],
      [answered(409, "BucketAlreadyExists"), "instance", "BucketAlreadyExists"],
      [
        Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9"), { code: "ECONNREFUSED" }),
        "unavailable",
        undefined,
      ],
      [new Error("No value provided for input HTTP label: Bucket."), "invalid", undefined],
    ]
    for (const [error, kind, code] of cases) {
      const converted = toEngineError(error)
      assert.equal(converted.kind, kind, String(error))
      assert.equal(converted.code, code, String(error))
    }
  })
})

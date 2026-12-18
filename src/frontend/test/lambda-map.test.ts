// Lambda's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  lambdaIsSettling,
  lambdaRoleName,
  toLambdaAlias,
  toLambdaEventSourceMapping,
  toLambdaFunction,
  toLambdaInvocation,
  toLambdaVersion,
} from "../src/api/lambda/map.ts"
import type { Jsonified, Lambda } from "../src/api/sdk.ts"

const functionArn = "arn:aws:lambda:us-east-1:000000000000:function:hello"

test("a role's name is the last part of its ARN, after any path", () => {
  const arn = "arn:aws:iam::000000000000:role/service-role/slipwork-lambda-role"
  assert.equal(lambdaRoleName(arn), "slipwork-lambda-role")
})

test("a function's configuration keeps its settings", () => {
  const configuration: Jsonified<Lambda.FunctionConfiguration> = {
    FunctionName: "hello",
    FunctionArn: functionArn,
    Runtime: "python3.12",
    Role: "arn:aws:iam::000000000000:role/slipwork-lambda-role",
    Handler: "index.handler",
    CodeSize: 312,
    Description: "Says hello",
    Timeout: 10,
    MemorySize: 256,
    LastModified: "2026-12-17T09:00:00.000+0000",
    Version: "$LATEST",
    Environment: { Variables: { GREETING: "hi" } },
    State: "Active",
    LastUpdateStatus: "Successful",
    PackageType: "Zip",
    LoggingConfig: { LogFormat: "Text", LogGroup: "/custom/hello" },
  }
  assert.deepEqual(toLambdaFunction(configuration), {
    name: "hello",
    arn: functionArn,
    packageType: "Zip",
    runtime: "python3.12",
    handler: "index.handler",
    role: "arn:aws:iam::000000000000:role/slipwork-lambda-role",
    description: "Says hello",
    memory: 256,
    timeout: 10,
    lastModified: "2026-12-17T09:00:00.000+0000",
    state: "Active",
    stateReason: undefined,
    lastUpdateStatus: "Successful",
    lastUpdateReason: undefined,
    environment: { GREETING: "hi" },
    codeSize: 312,
    logGroup: "/custom/hello",
    version: "$LATEST",
  })
})

test("a function missing its optional members gets Lambda's defaults", () => {
  assert.deepEqual(toLambdaFunction({ FunctionName: "bare" }), {
    name: "bare",
    arn: "",
    packageType: "Zip",
    runtime: "",
    handler: undefined,
    role: "",
    description: "",
    memory: 128,
    timeout: 3,
    lastModified: "",
    state: "",
    stateReason: undefined,
    lastUpdateStatus: "",
    lastUpdateReason: undefined,
    environment: {},
    codeSize: 0,
    logGroup: "/aws/lambda/bare",
    version: "$LATEST",
  })
})

test("a function is settling while Pending or while an update is in progress", () => {
  const active = toLambdaFunction({ State: "Active", LastUpdateStatus: "Successful" })
  assert.equal(lambdaIsSettling(active), false)
  assert.equal(lambdaIsSettling({ ...active, state: "Pending" }), true)
  assert.equal(lambdaIsSettling({ ...active, lastUpdateStatus: "InProgress" }), true)
})

test("an event source mapping keeps its queue, batch size and state", () => {
  const mapping: Jsonified<Lambda.EventSourceMappingConfiguration> = {
    UUID: "a1b2c3d4-5678-90ab-cdef-11111EXAMPLE",
    BatchSize: 10,
    EventSourceArn: "arn:aws:sqs:us-east-1:000000000000:orders",
    FunctionArn: functionArn,
    LastModified: "2026-12-17T09:00:00.000Z",
    LastProcessingResult: "OK",
    State: "Enabled",
  }
  assert.deepEqual(toLambdaEventSourceMapping(mapping), {
    uuid: "a1b2c3d4-5678-90ab-cdef-11111EXAMPLE",
    sourceArn: "arn:aws:sqs:us-east-1:000000000000:orders",
    batchSize: 10,
    state: "Enabled",
    lastProcessingResult: "OK",
    lastModified: "2026-12-17T09:00:00.000Z",
  })
  assert.deepEqual(toLambdaEventSourceMapping({}), {
    uuid: "",
    sourceArn: "",
    batchSize: 0,
    state: "",
    lastProcessingResult: undefined,
    lastModified: undefined,
  })
})

test("an invocation's payload and log tail are decoded from base64", () => {
  const output: Jsonified<Lambda.InvocationResponse> = {
    StatusCode: 200,
    FunctionError: "Unhandled",
    LogResult: Buffer.from("START RequestId: 1\nEND RequestId: 1\n").toString("base64"),
    Payload: Buffer.from('{"errorMessage":"boom"}').toString("base64"),
    ExecutedVersion: "$LATEST",
  }
  assert.deepEqual(toLambdaInvocation(output), {
    statusCode: 200,
    functionError: "Unhandled",
    payload: '{"errorMessage":"boom"}',
    logTail: "START RequestId: 1\nEND RequestId: 1\n",
    executedVersion: "$LATEST",
  })
})

test("an invocation without a payload or log has an empty payload and no tail", () => {
  assert.deepEqual(toLambdaInvocation({}), {
    statusCode: 0,
    functionError: undefined,
    payload: "",
    logTail: undefined,
    executedVersion: undefined,
  })
})

test("a payload that isn't UTF-8 text shows as its base64", () => {
  const invalid = Buffer.from([0xff, 0xfe, 0xfd]).toString("base64")
  const invocation = toLambdaInvocation({ StatusCode: 200, Payload: invalid })
  assert.equal(invocation.payload, `(not UTF-8 text) ${invalid}`)
})

test("a version and an alias keep their names, descriptions and ARNs", () => {
  const version: Jsonified<Lambda.FunctionConfiguration> = {
    FunctionName: "hello",
    FunctionArn: `${functionArn}:3`,
    Version: "3",
    Description: "Third",
    LastModified: "2026-12-17T09:00:00.000+0000",
  }
  assert.deepEqual(toLambdaVersion(version), {
    version: "3",
    description: "Third",
    lastModified: "2026-12-17T09:00:00.000+0000",
    arn: `${functionArn}:3`,
  })
  assert.deepEqual(toLambdaVersion({}), { version: "", description: "", lastModified: "", arn: "" })
  const alias: Jsonified<Lambda.AliasConfiguration> = {
    AliasArn: `${functionArn}:live`,
    Name: "live",
    FunctionVersion: "3",
    Description: "What callers get",
    RevisionId: "594f41fb-b85f-4c20-95c7-6ca5f2a92c93",
  }
  assert.deepEqual(toLambdaAlias(alias), {
    name: "live",
    version: "3",
    description: "What callers get",
    arn: `${functionArn}:live`,
  })
  assert.deepEqual(toLambdaAlias({}), { name: "", version: "", description: "", arn: "" })
})

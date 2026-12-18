// CloudFront Functions' and KeyValueStore's outputs in the shapes the console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  type CfFunctionSummaryJson,
  cfFunctionDetails,
  cfFunctionStoreArns,
  cfFunctionSummaries,
  cfFunctionTestResult,
  cfPrettyJson,
  kvsContents,
  toCfFunctionStage,
  toKvsKey,
  toKvsStore,
} from "../src/api/cloudfront-functions/map.ts"
import type { CloudFront, CloudFrontKeyValueStore, Jsonified } from "../src/api/sdk.ts"

const storeArn =
  "arn:aws:cloudfront::000000000000:key-value-store/3f2a1b4c-0000-4000-8000-000000000001"

/** A function summary in one stage, as ListFunctions or DescribeFunction returns it. */
function summary(
  name: string,
  stage: CloudFront.FunctionStage,
  status: string,
): CfFunctionSummaryJson {
  return {
    Name: name,
    Status: status,
    FunctionConfig: {
      Comment: `${name} comment`,
      Runtime: "cloudfront-js-2.0",
      KeyValueStoreAssociations: { Quantity: 1, Items: [{ KeyValueStoreARN: storeArn }] },
    },
    FunctionMetadata: {
      FunctionARN: `arn:aws:cloudfront::000000000000:function/${name}`,
      Stage: stage,
      CreatedTime: "2026-12-01T10:00:00.000Z",
      LastModifiedTime: `2026-12-0${stage === "LIVE" ? 3 : 2}T10:00:00.000Z`,
    },
  }
}

test("a function's store ARNs come from its configuration", () => {
  assert.deepEqual(cfFunctionStoreArns(summary("rewrite", "DEVELOPMENT", "UNPUBLISHED")), [
    storeArn,
  ])
  assert.deepEqual(cfFunctionStoreArns({ Name: "bare" } as CfFunctionSummaryJson), [])
})

test("the list merges a function's stages into one row, by name", () => {
  const development = [
    summary("rewrite", "DEVELOPMENT", "UNASSOCIATED"),
    summary("auth", "DEVELOPMENT", "UNPUBLISHED"),
  ]
  const live = [summary("rewrite", "LIVE", "ASSOCIATED")]
  assert.deepEqual(cfFunctionSummaries(development, live), [
    {
      name: "auth",
      arn: "arn:aws:cloudfront::000000000000:function/auth",
      runtime: "cloudfront-js-2.0",
      comment: "auth comment",
      status: "UNPUBLISHED",
      stages: ["DEVELOPMENT"],
      lastModified: "2026-12-02T10:00:00.000Z",
      keyValueStoreArns: [storeArn],
    },
    {
      name: "rewrite",
      arn: "arn:aws:cloudfront::000000000000:function/rewrite",
      runtime: "cloudfront-js-2.0",
      comment: "rewrite comment",
      // The LIVE stage's status, once published.
      status: "ASSOCIATED",
      stages: ["DEVELOPMENT", "LIVE"],
      lastModified: "2026-12-02T10:00:00.000Z",
      keyValueStoreArns: [storeArn],
    },
  ])
})

test("a stage's details carry its ETag", () => {
  const described = { ETag: "ETVPDKIKX0DER", FunctionSummary: summary("rewrite", "LIVE", "ok") }
  assert.deepEqual(toCfFunctionStage(described), {
    stage: "LIVE",
    status: "ok",
    etag: "ETVPDKIKX0DER",
    lastModified: "2026-12-03T10:00:00.000Z",
    created: "2026-12-01T10:00:00.000Z",
  })
})

test("a stage missing its metadata counts as DEVELOPMENT", () => {
  const described = { FunctionSummary: { Name: "bare" } as CfFunctionSummaryJson }
  assert.deepEqual(toCfFunctionStage(described), {
    stage: "DEVELOPMENT",
    status: "",
    etag: "",
    lastModified: undefined,
    created: undefined,
  })
})

test("a function's details: configuration from DEVELOPMENT, LIVE only once published", () => {
  const development = { ETag: "E1", FunctionSummary: summary("rewrite", "DEVELOPMENT", "a") }
  const live = { ETag: "E2", FunctionSummary: summary("rewrite", "LIVE", "b") }
  const details = cfFunctionDetails(development, live)
  assert.equal(details.name, "rewrite")
  assert.equal(details.runtime, "cloudfront-js-2.0")
  assert.equal(details.comment, "rewrite comment")
  assert.deepEqual(details.keyValueStoreArns, [storeArn])
  assert.equal(details.development.etag, "E1")
  assert.equal(details.live?.etag, "E2")
  assert.equal(cfFunctionDetails(development, undefined).live, undefined)
})

test("JSON is pretty-printed; other text stays as it is", () => {
  assert.equal(cfPrettyJson('{"a":1}'), '{\n  "a": 1\n}')
  assert.equal(cfPrettyJson("oops"), "oops")
})

test("a test run's output, utilization, logs and error", () => {
  const result: Jsonified<CloudFront.TestResult> = {
    FunctionSummary: summary("rewrite", "DEVELOPMENT", "UNPUBLISHED"),
    ComputeUtilization: "12",
    FunctionExecutionLogs: ["hello"],
    FunctionErrorMessage: "",
    FunctionOutput: '{"request":{"uri":"/index.html"}}',
  }
  assert.deepEqual(cfFunctionTestResult(result), {
    output: '{\n  "request": {\n    "uri": "/index.html"\n  }\n}',
    computeUtilization: "12",
    logs: ["hello"],
    // An empty error message is no error.
    errorMessage: undefined,
  })
})

test("a test run with no result", () => {
  assert.deepEqual(cfFunctionTestResult(undefined), {
    output: "",
    computeUtilization: undefined,
    logs: [],
    errorMessage: undefined,
  })
})

test("a key value store from the control plane", () => {
  const store: Jsonified<CloudFront.KeyValueStore> = {
    Name: "redirects",
    Id: "3f2a1b4c-0000-4000-8000-000000000001",
    Comment: "Redirect table",
    ARN: storeArn,
    Status: "READY",
    LastModifiedTime: "2026-12-01T10:00:00.000Z",
  }
  assert.deepEqual(toKvsStore(store), {
    name: "redirects",
    id: "3f2a1b4c-0000-4000-8000-000000000001",
    arn: storeArn,
    comment: "Redirect table",
    status: "READY",
    lastModified: "2026-12-01T10:00:00.000Z",
  })
  assert.deepEqual(toKvsStore({} as Jsonified<CloudFront.KeyValueStore>), {
    name: "",
    id: "",
    arn: "",
    comment: "",
    status: "",
    lastModified: undefined,
  })
})

test("a store's contents from the data plane", () => {
  const output: Jsonified<CloudFrontKeyValueStore.DescribeKeyValueStoreResponse> = {
    ItemCount: 2,
    TotalSizeInBytes: 48,
    KvsARN: storeArn,
    Created: "2026-12-01T10:00:00.000Z",
    ETag: "KV1",
    LastModified: "2026-12-02T10:00:00.000Z",
    Status: "READY",
  }
  assert.deepEqual(kvsContents(output), {
    itemCount: 2,
    totalSizeInBytes: 48,
    status: "READY",
    failureReason: undefined,
    created: "2026-12-01T10:00:00.000Z",
    lastModified: "2026-12-02T10:00:00.000Z",
  })
  const failed = { Status: "FAILED", FailureReason: "Import failed" }
  assert.deepEqual(
    kvsContents(failed as Jsonified<CloudFrontKeyValueStore.DescribeKeyValueStoreResponse>),
    {
      itemCount: 0,
      totalSizeInBytes: 0,
      status: "FAILED",
      failureReason: "Import failed",
      created: undefined,
      lastModified: undefined,
    },
  )
})

test("a key and its value", () => {
  assert.deepEqual(toKvsKey({ Key: "/old", Value: "/new" }), { key: "/old", value: "/new" })
})

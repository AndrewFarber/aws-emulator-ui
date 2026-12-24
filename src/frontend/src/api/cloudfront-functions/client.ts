// CloudFront Functions and KeyValueStore: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { changesOf } from "@/api/cloudfront-functions/kvs-data"
import type { RegionParams } from "@/api/types"
import { base64ToText, hasCode, sdkCall, textToBase64 } from "../client"
import type { CloudFront, CloudFrontKeyValueStore } from "../sdk"
import {
  type CfFunctionDescribeJson,
  type CfFunctionSummaryJson,
  cfFunctionDetails,
  cfFunctionSummaries,
  cfFunctionTestResult,
  kvsContents,
  toKvsKey,
  toKvsStore,
} from "./map"

/** The runtimes a CloudFront function can use; only 2.0 can read a key value store. */
export const cfFunctionRuntimes = ["cloudfront-js-2.0", "cloudfront-js-1.0"] as const

export type CfFunctionRuntime = (typeof cfFunctionRuntimes)[number]

/** A function's two stages: the code being worked on, and the published code. */
export const cfFunctionStages = ["DEVELOPMENT", "LIVE"] as const

export type CfFunctionStage = (typeof cfFunctionStages)[number]

/** A function as the list shows it, with the stages it has. */
export type CfFunctionSummary = {
  name: string
  arn: string
  runtime: string
  comment: string
  /** UNPUBLISHED, UNASSOCIATED or ASSOCIATED: the LIVE stage's once published. */
  status: string
  stages: CfFunctionStage[]
  lastModified?: string
  keyValueStoreArns: string[]
}

/** One stage of a function, from DescribeFunction. */
export type CfFunctionStageDetails = {
  stage: CfFunctionStage
  status: string
  /** The stage's version, which every change and test must name (IfMatch). */
  etag: string
  lastModified?: string
  created?: string
}

/** A function's configuration and both of its stages (live is unset until published). */
export type CfFunctionDetails = {
  name: string
  arn: string
  runtime: string
  comment: string
  keyValueStoreArns: string[]
  development: CfFunctionStageDetails
  live?: CfFunctionStageDetails
}

/** A new function: its code and configuration. */
export type CfFunctionNew = {
  name: string
  comment: string
  runtime: CfFunctionRuntime
  code: string
  /** The key value store the function reads with cf.kvs(); none when unset. */
  keyValueStoreArn?: string
}

/** What a test run produced. */
export type CfFunctionTestResult = {
  /** The event object the function returned, pretty-printed when it's JSON. */
  output: string
  /** How much of the allowed run time the function used, as a percentage. */
  computeUtilization?: string
  logs: string[]
  errorMessage?: string
}

/** A key value store as the control plane (cloudfront) shows it. */
export type KvsStore = {
  name: string
  id: string
  arn: string
  comment: string
  /** PROVISIONING, READY or FAILED. */
  status: string
  lastModified?: string
}

/** A store's contents, from the data plane's (cloudfrontkeyvaluestore) DescribeKeyValueStore. */
export type KvsContents = {
  itemCount: number
  totalSizeInBytes: number
  status: string
  failureReason?: string
  created?: string
  lastModified?: string
}

/** One key and its value. */
export type KvsKey = { key: string; value: string }

/** The control plane: functions, and creating and deleting key value stores. */
const cfService = "cloudfront"

/** The data plane: the keys inside a key value store. */
const kvsService = "cloudfrontkeyvaluestore"

/** ListKeys' largest page. */
const kvsKeysPerPage = 50

/** How long to wait for a new store to be READY before putting its first keys. */
const kvsReadyTimeoutMs = 30_000

/** Waits until a store is READY; fails when it fails or takes too long. */
async function waitUntilReady(where: RegionParams, name: string): Promise<void> {
  const deadline = Date.now() + kvsReadyTimeoutMs
  while (Date.now() < deadline) {
    const described = await describeKvsStore(where, name)
    if (described.store.Status === "READY") return
    if (described.store.Status !== "PROVISIONING") {
      throw new Error(
        `Key value store ${name} is ${described.store.Status}; its first keys weren't put`,
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  throw new Error(
    `Key value store ${name} wasn't READY after 30 seconds; its first keys weren't put`,
  )
}

/** A function's KeyValueStoreAssociations input: one store, or none. */
function cfFunctionAssociations(storeArns: string[]) {
  if (storeArns.length === 0) return undefined
  return {
    Quantity: storeArns.length,
    Items: storeArns.map((arn) => ({ KeyValueStoreARN: arn })),
  }
}

/** Every function summary in one stage, following the list's pages. */
async function listCfFunctionStage(
  where: RegionParams,
  stage: CfFunctionStage,
): Promise<CfFunctionSummaryJson[]> {
  const summaries: CfFunctionSummaryJson[] = []
  let marker: string | undefined
  do {
    const output = await sdkCall<CloudFront.ListFunctionsRequest, CloudFront.ListFunctionsResult>(
      where,
      cfService,
      "ListFunctions",
      { Stage: stage, ...(marker ? { Marker: marker } : {}) },
    )
    summaries.push(...(output.FunctionList?.Items ?? []))
    marker = output.FunctionList?.NextMarker ?? undefined
  } while (marker)
  return summaries
}

/** DescribeFunction's output for one stage; it throws when the instance has no such stage. */
async function describeCfFunction(
  where: RegionParams,
  name: string,
  stage: CfFunctionStage,
): Promise<CfFunctionDescribeJson> {
  const output = await sdkCall<
    CloudFront.DescribeFunctionRequest,
    CloudFront.DescribeFunctionResult
  >(where, cfService, "DescribeFunction", { Name: name, Stage: stage })
  if (!output.FunctionSummary) {
    throw new Error(`CloudFront returned no function summary for ${name}`)
  }
  return { ETag: output.ETag, FunctionSummary: output.FunctionSummary }
}

/** One stage of a function, or undefined when it has no such stage (LIVE before publishing). */
async function describeCfFunctionStage(
  where: RegionParams,
  name: string,
  stage: CfFunctionStage,
): Promise<CfFunctionDescribeJson | undefined> {
  try {
    return await describeCfFunction(where, name, stage)
  } catch (err) {
    if (stage === "LIVE" && hasCode(err, "NoSuchFunctionExists")) return undefined
    throw err
  }
}

/** A function's current DEVELOPMENT version, which deleting and publishing name. */
async function cfFunctionEtag(where: RegionParams, name: string): Promise<string> {
  const output = await sdkCall<
    CloudFront.DescribeFunctionRequest,
    CloudFront.DescribeFunctionResult
  >(where, cfService, "DescribeFunction", { Name: name, Stage: "DEVELOPMENT" })
  return output.ETag ?? ""
}

/** A store, by name, from the control plane, with the version deleting it must name. */
async function describeKvsStore(where: RegionParams, name: string) {
  const output = await sdkCall<
    CloudFront.DescribeKeyValueStoreRequest,
    CloudFront.DescribeKeyValueStoreResult
  >(where, cfService, "DescribeKeyValueStore", { Name: name })
  if (!output.KeyValueStore) {
    throw new Error(`CloudFront returned no key value store for ${name}`)
  }
  return { etag: output.ETag, store: output.KeyValueStore }
}

/** A store's contents and version, from the data plane. */
function describeKvsContents(where: RegionParams, arn: string) {
  return sdkCall<
    CloudFrontKeyValueStore.DescribeKeyValueStoreRequest,
    CloudFrontKeyValueStore.DescribeKeyValueStoreResponse
  >(where, kvsService, "DescribeKeyValueStore", { KvsARN: arn })
}

/** A store's current data-plane version, which every write to its keys must name. */
async function kvsEtag(where: RegionParams, arn: string): Promise<string | undefined> {
  const output = await describeKvsContents(where, arn)
  return output.ETag
}

export const cfFunctions = {
  /** Every function, with both of its stages merged into one row, sorted by name. */
  list: async (where: RegionParams): Promise<CfFunctionSummary[]> => {
    const development = await listCfFunctionStage(where, "DEVELOPMENT")
    const live = await listCfFunctionStage(where, "LIVE")
    return cfFunctionSummaries(development, live)
  },

  /** A function's configuration (from DEVELOPMENT) and both stages' versions. */
  describe: async (where: RegionParams, name: string): Promise<CfFunctionDetails> => {
    const development = await describeCfFunctionStage(where, name, "DEVELOPMENT")
    if (!development) throw new Error(`No function ${name}`)
    const live = await describeCfFunctionStage(where, name, "LIVE")
    return cfFunctionDetails(development, live)
  },

  /** A stage's code as text (the engine returns it as base64). */
  getCode: async (where: RegionParams, name: string, stage: CfFunctionStage): Promise<string> => {
    const output = await sdkCall<CloudFront.GetFunctionRequest, CloudFront.GetFunctionResult>(
      where,
      cfService,
      "GetFunction",
      { Name: name, Stage: stage },
    )
    return base64ToText(output.FunctionCode ?? "") ?? ""
  },

  /** Creates a function in the DEVELOPMENT stage. */
  create: (where: RegionParams, fn: CfFunctionNew) =>
    sdkCall<CloudFront.CreateFunctionRequest, CloudFront.CreateFunctionResult>(
      where,
      cfService,
      "CreateFunction",
      {
        Name: fn.name,
        FunctionConfig: {
          Comment: fn.comment,
          Runtime: fn.runtime,
          KeyValueStoreAssociations: cfFunctionAssociations(
            fn.keyValueStoreArn ? [fn.keyValueStoreArn] : [],
          ),
        },
        FunctionCode: textToBase64(fn.code),
      },
    ),

  /**
   * Replaces the DEVELOPMENT stage's code and store association, keeping the
   * comment and runtime, at the DEVELOPMENT version fn was read at.
   */
  update: (
    where: RegionParams,
    fn: CfFunctionDetails,
    change: { code: string; keyValueStoreArn?: string },
  ) =>
    sdkCall<CloudFront.UpdateFunctionRequest, CloudFront.UpdateFunctionResult>(
      where,
      cfService,
      "UpdateFunction",
      {
        Name: fn.name,
        IfMatch: fn.development.etag,
        FunctionConfig: {
          Comment: fn.comment,
          Runtime: fn.runtime as CloudFront.FunctionRuntime,
          KeyValueStoreAssociations: cfFunctionAssociations(
            change.keyValueStoreArn ? [change.keyValueStoreArn] : [],
          ),
        },
        FunctionCode: textToBase64(change.code),
      },
    ),

  /** Copies the DEVELOPMENT stage at version etag to LIVE. */
  publish: (where: RegionParams, name: string, etag: string) =>
    sdkCall<CloudFront.PublishFunctionRequest, CloudFront.PublishFunctionResult>(
      where,
      cfService,
      "PublishFunction",
      { Name: name, IfMatch: etag },
    ),

  /** Deletes a function at its current version; AWS refuses while a distribution uses it. */
  delete: async (where: RegionParams, name: string) => {
    const etag = await cfFunctionEtag(where, name)
    await sdkCall<CloudFront.DeleteFunctionRequest, object>(where, cfService, "DeleteFunction", {
      Name: name,
      IfMatch: etag,
    })
  },

  /** Runs a stage's code over a test event (JSON text) and returns what it produced. */
  test: async (
    where: RegionParams,
    name: string,
    stage: CfFunctionStage,
    event: string,
  ): Promise<CfFunctionTestResult> => {
    const described = await describeCfFunctionStage(where, name, stage)
    if (!described) throw new Error(`Function ${name} has no ${stage} stage; publish it first`)
    const output = await sdkCall<CloudFront.TestFunctionRequest, CloudFront.TestFunctionResult>(
      where,
      cfService,
      "TestFunction",
      { Name: name, Stage: stage, IfMatch: described.ETag, EventObject: textToBase64(event) },
    )
    return cfFunctionTestResult(output.TestResult)
  },
}

export const keyValueStores = {
  /** Every key value store, sorted by name. */
  list: async (where: RegionParams): Promise<KvsStore[]> => {
    const stores: KvsStore[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        CloudFront.ListKeyValueStoresRequest,
        CloudFront.ListKeyValueStoresResult
      >(where, cfService, "ListKeyValueStores", { ...(marker ? { Marker: marker } : {}) })
      for (const store of output.KeyValueStoreList?.Items ?? []) stores.push(toKvsStore(store))
      marker = output.KeyValueStoreList?.NextMarker ?? undefined
    } while (marker)
    return stores.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One store, by name, from the control plane. */
  describe: async (where: RegionParams, name: string): Promise<KvsStore> => {
    const described = await describeKvsStore(where, name)
    return toKvsStore(described.store)
  },

  /**
   * Creates a store; it is PROVISIONING until it's READY. With first keys, waits
   * for READY, then puts them, since the release can't import from S3.
   */
  create: async (where: RegionParams, store: { name: string; comment: string; keys: KvsKey[] }) => {
    const output = await sdkCall<
      CloudFront.CreateKeyValueStoreRequest,
      CloudFront.CreateKeyValueStoreResult
    >(where, cfService, "CreateKeyValueStore", {
      Name: store.name,
      ...(store.comment ? { Comment: store.comment } : {}),
    })
    if (store.keys.length === 0) return
    const arn = output.KeyValueStore?.ARN ?? ""
    await waitUntilReady(where, store.name)
    await keyValueStores.updateKeys(where, arn, store.keys, [])
  },

  /** Changes a store's comment, at its current control-plane version. */
  updateComment: async (where: RegionParams, name: string, comment: string) => {
    const described = await describeKvsStore(where, name)
    await sdkCall<CloudFront.UpdateKeyValueStoreRequest, CloudFront.UpdateKeyValueStoreResult>(
      where,
      cfService,
      "UpdateKeyValueStore",
      { Name: name, Comment: comment, IfMatch: described.etag },
    )
  },

  /** Deletes a store at its current control-plane version. */
  delete: async (where: RegionParams, name: string) => {
    const described = await describeKvsStore(where, name)
    await sdkCall<CloudFront.DeleteKeyValueStoreRequest, object>(
      where,
      cfService,
      "DeleteKeyValueStore",
      { Name: name, IfMatch: described.etag },
    )
  },

  /** How many keys a store holds and how big they are, from the data plane. */
  contents: async (where: RegionParams, arn: string): Promise<KvsContents> => {
    const output = await describeKvsContents(where, arn)
    return kvsContents(output)
  },

  /** Every key in a store with its value, following the list's pages. */
  listKeys: async (where: RegionParams, arn: string): Promise<KvsKey[]> => {
    const keys: KvsKey[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        CloudFrontKeyValueStore.ListKeysRequest,
        CloudFrontKeyValueStore.ListKeysResponse
      >(where, kvsService, "ListKeys", {
        KvsARN: arn,
        // The most a page may hold; the release answers an empty page above it.
        MaxResults: kvsKeysPerPage,
        ...(token ? { NextToken: token } : {}),
      })
      for (const item of output.Items ?? []) keys.push(toKvsKey(item))
      token = output.NextToken ?? undefined
    } while (token)
    return keys
  },

  /** Adds a key or replaces its value, at the store's current version. */
  putKey: async (where: RegionParams, arn: string, entry: KvsKey) => {
    const etag = await kvsEtag(where, arn)
    await sdkCall<CloudFrontKeyValueStore.PutKeyRequest, CloudFrontKeyValueStore.PutKeyResponse>(
      where,
      kvsService,
      "PutKey",
      { KvsARN: arn, IfMatch: etag, Key: entry.key, Value: entry.value },
    )
  },

  /** Deletes a key, at the store's current version. */
  deleteKey: async (where: RegionParams, arn: string, key: string) => {
    const etag = await kvsEtag(where, arn)
    await sdkCall<
      CloudFrontKeyValueStore.DeleteKeyRequest,
      CloudFrontKeyValueStore.DeleteKeyResponse
    >(where, kvsService, "DeleteKey", { KvsARN: arn, IfMatch: etag, Key: key })
  },

  /**
   * Puts and deletes keys in changes of at most 50 (AWS's quota), each at the
   * store's current version. Each change is all or nothing; the whole isn't.
   */
  updateKeys: async (where: RegionParams, arn: string, puts: KvsKey[], deletes: string[]) => {
    for (const change of changesOf(puts, deletes)) {
      const etag = await kvsEtag(where, arn)
      await sdkCall<
        CloudFrontKeyValueStore.UpdateKeysRequest,
        CloudFrontKeyValueStore.UpdateKeysResponse
      >(where, kvsService, "UpdateKeys", {
        KvsARN: arn,
        IfMatch: etag,
        Puts: change.puts.map((entry) => ({ Key: entry.key, Value: entry.value })),
        Deletes: change.deletes.map((key) => ({ Key: key })),
      })
    }
  },
}

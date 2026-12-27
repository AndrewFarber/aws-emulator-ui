// CloudFront Functions and KeyValueStore: their outputs, as they cross in a call,
// in the shapes the console works with. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import type { CloudFront, CloudFrontKeyValueStore, Jsonified } from "../sdk"
import type {
  CfFunctionDetails,
  CfFunctionStageDetails,
  CfFunctionSummary,
  CfFunctionTestResult,
  KvsContents,
  KvsKey,
  KvsStore,
} from "./client"

/** A function summary, as it crosses in a call. */
export type CfFunctionSummaryJson = Jsonified<CloudFront.FunctionSummary>

/** DescribeFunction's output, with the function summary it always returns. */
export type CfFunctionDescribeJson = { ETag?: string; FunctionSummary: CfFunctionSummaryJson }

/** The store ARNs a function's configuration associates. */
export function cfFunctionStoreArns(summary: CfFunctionSummaryJson): string[] {
  const items = summary.FunctionConfig?.KeyValueStoreAssociations?.Items ?? []
  return items.map((item) => item.KeyValueStoreARN ?? "")
}

/**
 * Every function, from ListFunctions' DEVELOPMENT and LIVE stages, with both
 * stages merged into one row, sorted by name.
 */
export function cfFunctionSummaries(
  development: CfFunctionSummaryJson[],
  live: CfFunctionSummaryJson[],
): CfFunctionSummary[] {
  const liveByName = new Map(live.map((summary) => [summary.Name, summary]))
  const rows = development.map((summary): CfFunctionSummary => {
    const published = liveByName.get(summary.Name)
    return {
      name: summary.Name ?? "",
      arn: summary.FunctionMetadata?.FunctionARN ?? "",
      runtime: summary.FunctionConfig?.Runtime ?? "",
      comment: summary.FunctionConfig?.Comment ?? "",
      status: (published ?? summary).Status ?? "",
      stages: published ? ["DEVELOPMENT", "LIVE"] : ["DEVELOPMENT"],
      lastModified: summary.FunctionMetadata?.LastModifiedTime ?? undefined,
      keyValueStoreArns: cfFunctionStoreArns(summary),
    }
  })
  return rows.sort((a, b) => a.name.localeCompare(b.name))
}

/** One stage's details, from DescribeFunction's output. */
export function toCfFunctionStage(output: CfFunctionDescribeJson): CfFunctionStageDetails {
  const metadata = output.FunctionSummary.FunctionMetadata
  return {
    stage: metadata?.Stage ?? "DEVELOPMENT",
    status: output.FunctionSummary.Status ?? "",
    etag: output.ETag ?? "",
    lastModified: metadata?.LastModifiedTime ?? undefined,
    created: metadata?.CreatedTime ?? undefined,
  }
}

/** A function's configuration (from DEVELOPMENT) and both stages' versions. */
export function cfFunctionDetails(
  development: CfFunctionDescribeJson,
  live: CfFunctionDescribeJson | undefined,
): CfFunctionDetails {
  const summary = development.FunctionSummary
  return {
    name: summary.Name ?? "",
    arn: summary.FunctionMetadata?.FunctionARN ?? "",
    runtime: summary.FunctionConfig?.Runtime ?? "",
    comment: summary.FunctionConfig?.Comment ?? "",
    keyValueStoreArns: cfFunctionStoreArns(summary),
    development: toCfFunctionStage(development),
    live: live ? toCfFunctionStage(live) : undefined,
  }
}

/** Text pretty-printed when it's JSON, as it is otherwise. */
export function cfPrettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** What a test run produced, from TestFunction's TestResult. */
export function cfFunctionTestResult(
  result: Jsonified<CloudFront.TestResult> | undefined,
): CfFunctionTestResult {
  return {
    output: cfPrettyJson(result?.FunctionOutput ?? ""),
    computeUtilization: result?.ComputeUtilization ?? undefined,
    logs: result?.FunctionExecutionLogs ?? [],
    errorMessage: result?.FunctionErrorMessage || undefined,
  }
}

/** A key value store, from the control plane (cloudfront). */
export function toKvsStore(store: Jsonified<CloudFront.KeyValueStore>): KvsStore {
  return {
    name: store.Name ?? "",
    id: store.Id ?? "",
    arn: store.ARN ?? "",
    comment: store.Comment ?? "",
    status: store.Status ?? "",
    lastModified: store.LastModifiedTime ?? undefined,
  }
}

/** A store's contents, from the data plane's (cloudfrontkeyvaluestore) DescribeKeyValueStore. */
export function kvsContents(
  output: Jsonified<CloudFrontKeyValueStore.DescribeKeyValueStoreResponse>,
): KvsContents {
  return {
    itemCount: output.ItemCount ?? 0,
    totalSizeInBytes: output.TotalSizeInBytes ?? 0,
    status: output.Status ?? "",
    failureReason: output.FailureReason ?? undefined,
    created: output.Created ?? undefined,
    lastModified: output.LastModified ?? undefined,
  }
}

/** One key and its value, from ListKeys. */
export function toKvsKey(
  item: Jsonified<CloudFrontKeyValueStore.ListKeysResponseListItem>,
): KvsKey {
  return { key: item.Key ?? "", value: item.Value ?? "" }
}

// Lambda: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import { base64ToText } from "../client.ts"
import type { Jsonified, Lambda } from "../sdk"
import type {
  LambdaAlias,
  LambdaEventSourceMapping,
  LambdaFunction,
  LambdaInvocation,
  LambdaVersion,
} from "./client"

// Lambda's function configurations and event source mappings, as they cross in a call.
type LambdaFunctionJson = Jsonified<Lambda.FunctionConfiguration>
type LambdaEventSourceMappingJson = Jsonified<Lambda.EventSourceMappingConfiguration>

/**
 * A Lambda function's name from its ARN (arn:aws:lambda:…:function:name, with
 * or without a version or alias after it), or undefined for anything else.
 */
export function lambdaFunctionName(arn: string): string | undefined {
  const parts = arn.split(":")
  if (parts[0] !== "arn" || parts[2] !== "lambda" || parts[5] !== "function") return undefined
  return parts[6] || undefined
}

/** A function's configuration, with Lambda's defaults for what it leaves out. */
export function toLambdaFunction(f: LambdaFunctionJson): LambdaFunction {
  const name = f.FunctionName ?? ""
  return {
    name: name,
    arn: f.FunctionArn ?? "",
    packageType: f.PackageType || "Zip",
    runtime: f.Runtime ?? "",
    handler: f.Handler ?? undefined,
    role: f.Role ?? "",
    description: f.Description ?? "",
    memory: f.MemorySize ?? 128,
    timeout: f.Timeout ?? 3,
    lastModified: f.LastModified ?? "",
    state: f.State ?? "",
    stateReason: f.StateReason ?? undefined,
    lastUpdateStatus: f.LastUpdateStatus ?? "",
    lastUpdateReason: f.LastUpdateStatusReason ?? undefined,
    environment: f.Environment?.Variables ?? {},
    codeSize: f.CodeSize ?? 0,
    logGroup: f.LoggingConfig?.LogGroup ?? `/aws/lambda/${name}`,
  }
}

/** One event source mapping of ListEventSourceMappings. */
export function toLambdaEventSourceMapping(
  m: LambdaEventSourceMappingJson,
): LambdaEventSourceMapping {
  return {
    uuid: m.UUID ?? "",
    sourceArn: m.EventSourceArn ?? "",
    batchSize: m.BatchSize ?? 0,
    state: m.State ?? "",
    lastProcessingResult: m.LastProcessingResult ?? undefined,
    lastModified: m.LastModified ?? undefined,
  }
}

/** Whether a function is still being created or updated, so it can't be invoked or changed yet. */
export function lambdaIsSettling(f: LambdaFunction): boolean {
  return f.state === "Pending" || f.lastUpdateStatus === "InProgress"
}

/** Invoke's answer, its payload and log tail decoded from base64. */
export function toLambdaInvocation(output: Jsonified<Lambda.InvocationResponse>): LambdaInvocation {
  const payload = output.Payload ? base64ToText(output.Payload) : ""
  return {
    // Lambda always answers a synchronous invocation with its status code.
    statusCode: output.StatusCode ?? 0,
    functionError: output.FunctionError ?? undefined,
    payload: payload ?? `(not UTF-8 text) ${output.Payload}`,
    logTail: output.LogResult ? base64ToText(output.LogResult) : undefined,
    executedVersion: output.ExecutedVersion ?? undefined,
  }
}

/** One version of ListVersionsByFunction. */
export function toLambdaVersion(v: LambdaFunctionJson): LambdaVersion {
  return {
    version: v.Version ?? "",
    description: v.Description ?? "",
    lastModified: v.LastModified ?? "",
    arn: v.FunctionArn ?? "",
  }
}

/** One alias of ListAliases. */
export function toLambdaAlias(a: Jsonified<Lambda.AliasConfiguration>): LambdaAlias {
  return {
    name: a.Name ?? "",
    version: a.FunctionVersion ?? "",
    description: a.Description ?? "",
    arn: a.AliasArn ?? "",
  }
}

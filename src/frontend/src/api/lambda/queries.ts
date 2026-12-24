// Lambda: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { arnName } from "../../lib/arn.ts"
import { iam } from "../iam/client"
import { iamKeys } from "../iam/queries"
import { useChange } from "../queries"
import {
  type LambdaCode,
  type LambdaConfigurationChange,
  type LambdaNewFunction,
  type LambdaSqsMappingRequest,
  lambda,
  lambdaBasicRole,
  lambdaIsSettling,
  lambdaSqsExecutionPolicy,
} from "./client"

const lambdaKeys = {
  all: (where: RegionParams) => ["lambda", where] as const,
  functions: (where: RegionParams) => ["lambda", where, "functions"] as const,
  function: (where: RegionParams, name: string) => ["lambda", where, "function", name] as const,
  versions: (where: RegionParams, name: string) =>
    ["lambda", where, "function", name, "versions"] as const,
  aliases: (where: RegionParams, name: string) =>
    ["lambda", where, "function", name, "aliases"] as const,
  mappings: (where: RegionParams, name: string) =>
    ["lambda", where, "function", name, "mappings"] as const,
}

/** How often to look again while a function or mapping is changing state. */
const lambdaSettlingPollMs = 2_000

/** Event source mapping states that last only until Lambda finishes a change. */
const lambdaMappingTransitions = ["Creating", "Enabling", "Disabling", "Updating", "Deleting"]

/** Every Lambda function on an instance, by name. */
export function useFunctions(where: RegionParams) {
  return useQuery({
    queryKey: lambdaKeys.functions(where),
    queryFn: () => lambda.listFunctions(where),
  })
}

/** One function and its code; polled while it's being created or updated. */
export function useLambdaFunction(where: RegionParams, name: string) {
  return useQuery({
    queryKey: lambdaKeys.function(where, name),
    queryFn: () => lambda.getFunction(where, name),
    refetchInterval: (q) =>
      q.state.data && lambdaIsSettling(q.state.data) ? lambdaSettlingPollMs : false,
  })
}

/** Creates a function and waits until it can be invoked. */
export function useCreateFunction(where: RegionParams) {
  return useChange(
    (fn: LambdaNewFunction) => lambda.createFunction(where, fn),
    lambdaKeys.all(where),
  )
}

export function useDeleteFunction(where: RegionParams) {
  return useChange((name: string) => lambda.deleteFunction(where, name), lambdaKeys.all(where))
}

/** Changes a function's settings and waits until the update is done. */
export function useUpdateFunctionConfiguration(where: RegionParams, name: string) {
  return useChange(
    (change: LambdaConfigurationChange) => lambda.updateConfiguration(where, name, change),
    lambdaKeys.all(where),
  )
}

/** Replaces a function's code and waits until the update is done. */
export function useUpdateFunctionCode(where: RegionParams, name: string) {
  return useChange(
    (code: LambdaCode) => lambda.updateCode(where, name, code),
    lambdaKeys.all(where),
  )
}

/** Invokes a function with an event; nothing to refresh, since invoking changes no setting. */
export function useInvokeFunction(where: RegionParams, name: string) {
  return useMutation({
    mutationFn: ({ event, qualifier }: { event: string; qualifier?: string }) =>
      lambda.invoke(where, name, event, qualifier),
  })
}

export function useFunctionVersions(where: RegionParams, name: string) {
  return useQuery({
    queryKey: lambdaKeys.versions(where, name),
    queryFn: () => lambda.listVersions(where, name),
  })
}

export function usePublishFunctionVersion(where: RegionParams, name: string) {
  return useChange(
    (description: string) => lambda.publishVersion(where, name, description),
    lambdaKeys.all(where),
  )
}

export function useFunctionAliases(where: RegionParams, name: string) {
  return useQuery({
    queryKey: lambdaKeys.aliases(where, name),
    queryFn: () => lambda.listAliases(where, name),
  })
}

export function useCreateFunctionAlias(where: RegionParams, name: string) {
  return useChange(
    (alias: { name: string; version: string; description: string }) =>
      lambda.createAlias(where, name, alias),
    lambdaKeys.all(where),
  )
}

export function useDeleteFunctionAlias(where: RegionParams, name: string) {
  return useChange((alias: string) => lambda.deleteAlias(where, name, alias), lambdaKeys.all(where))
}

/** A function's event source mappings; polled while one is changing state. */
export function useEventSourceMappings(where: RegionParams, name: string) {
  return useQuery({
    queryKey: lambdaKeys.mappings(where, name),
    queryFn: () => lambda.listEventSourceMappings(where, name),
    refetchInterval: (q) =>
      q.state.data?.some((m) => lambdaMappingTransitions.includes(m.state))
        ? lambdaSettlingPollMs
        : false,
  })
}

export function useCreateSqsMapping(where: RegionParams, name: string) {
  return useChange(
    ({ queueUrl, batchSize }: LambdaSqsMappingRequest) =>
      lambda.createSqsMapping(where, name, queueUrl, batchSize),
    lambdaKeys.all(where),
  )
}

export function useSetMappingEnabled(where: RegionParams) {
  return useChange(
    ({ uuid, enabled }: { uuid: string; enabled: boolean }) =>
      lambda.setMappingEnabled(where, uuid, enabled),
    lambdaKeys.all(where),
  )
}

export function useDeleteMapping(where: RegionParams) {
  return useChange((uuid: string) => lambda.deleteMapping(where, uuid), lambdaKeys.all(where))
}

/** Creates the basic Lambda execution role; IAM's views are refreshed too. */
export function useCreateLambdaBasicRole(where: RegionParams) {
  return useChange(() => iam.createServiceRole(where, lambdaBasicRole), iamKeys.all(where))
}

/** Lets a function's role read SQS queues; IAM's views are refreshed too. */
export function useGrantLambdaSqsAccess(where: RegionParams) {
  return useChange(
    (roleArn: string) =>
      iam.attachPolicy(where, { type: "role", name: arnName(roleArn) }, lambdaSqsExecutionPolicy),
    iamKeys.all(where),
  )
}

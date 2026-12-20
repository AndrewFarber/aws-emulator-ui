// Lambda: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery } from "@tanstack/react-query"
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
import { lambdaRoleName } from "./map"

const lambdaKeys = {
  all: (instance: string) => ["lambda", instance] as const,
  functions: (instance: string) => ["lambda", instance, "functions"] as const,
  function: (instance: string, name: string) => ["lambda", instance, "function", name] as const,
  versions: (instance: string, name: string) =>
    ["lambda", instance, "function", name, "versions"] as const,
  aliases: (instance: string, name: string) =>
    ["lambda", instance, "function", name, "aliases"] as const,
  mappings: (instance: string, name: string) =>
    ["lambda", instance, "function", name, "mappings"] as const,
}

/** How often to look again while a function or mapping is changing state. */
const lambdaSettlingPollMs = 2_000

/** Event source mapping states that last only until Lambda finishes a change. */
const lambdaMappingTransitions = ["Creating", "Enabling", "Disabling", "Updating", "Deleting"]

/** Every Lambda function on an instance, by name. */
export function useFunctions(instance: string) {
  return useQuery({
    queryKey: lambdaKeys.functions(instance),
    queryFn: () => lambda.listFunctions(instance),
  })
}

/** One function and its code; polled while it's being created or updated. */
export function useLambdaFunction(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.function(instance, name),
    queryFn: () => lambda.getFunction(instance, name),
    refetchInterval: (q) =>
      q.state.data && lambdaIsSettling(q.state.data) ? lambdaSettlingPollMs : false,
  })
}

/** Creates a function and waits until it can be invoked. */
export function useCreateFunction(instance: string) {
  return useChange(
    (fn: LambdaNewFunction) => lambda.createFunction(instance, fn),
    lambdaKeys.all(instance),
  )
}

export function useDeleteFunction(instance: string) {
  return useChange(
    (name: string) => lambda.deleteFunction(instance, name),
    lambdaKeys.all(instance),
  )
}

/** Changes a function's settings and waits until the update is done. */
export function useUpdateFunctionConfiguration(instance: string, name: string) {
  return useChange(
    (change: LambdaConfigurationChange) => lambda.updateConfiguration(instance, name, change),
    lambdaKeys.all(instance),
  )
}

/** Replaces a function's code and waits until the update is done. */
export function useUpdateFunctionCode(instance: string, name: string) {
  return useChange(
    (code: LambdaCode) => lambda.updateCode(instance, name, code),
    lambdaKeys.all(instance),
  )
}

/** Invokes a function with an event; nothing to refresh, since invoking changes no setting. */
export function useInvokeFunction(instance: string, name: string) {
  return useMutation({
    mutationFn: ({ event, qualifier }: { event: string; qualifier?: string }) =>
      lambda.invoke(instance, name, event, qualifier),
  })
}

export function useFunctionVersions(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.versions(instance, name),
    queryFn: () => lambda.listVersions(instance, name),
  })
}

export function usePublishFunctionVersion(instance: string, name: string) {
  return useChange(
    (description: string) => lambda.publishVersion(instance, name, description),
    lambdaKeys.all(instance),
  )
}

export function useFunctionAliases(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.aliases(instance, name),
    queryFn: () => lambda.listAliases(instance, name),
  })
}

export function useCreateFunctionAlias(instance: string, name: string) {
  return useChange(
    (alias: { name: string; version: string; description: string }) =>
      lambda.createAlias(instance, name, alias),
    lambdaKeys.all(instance),
  )
}

export function useDeleteFunctionAlias(instance: string, name: string) {
  return useChange(
    (alias: string) => lambda.deleteAlias(instance, name, alias),
    lambdaKeys.all(instance),
  )
}

/** A function's event source mappings; polled while one is changing state. */
export function useEventSourceMappings(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.mappings(instance, name),
    queryFn: () => lambda.listEventSourceMappings(instance, name),
    refetchInterval: (q) =>
      q.state.data?.some((m) => lambdaMappingTransitions.includes(m.state))
        ? lambdaSettlingPollMs
        : false,
  })
}

export function useCreateSqsMapping(instance: string, name: string) {
  return useChange(
    ({ queueUrl, batchSize }: LambdaSqsMappingRequest) =>
      lambda.createSqsMapping(instance, name, queueUrl, batchSize),
    lambdaKeys.all(instance),
  )
}

export function useSetMappingEnabled(instance: string) {
  return useChange(
    ({ uuid, enabled }: { uuid: string; enabled: boolean }) =>
      lambda.setMappingEnabled(instance, uuid, enabled),
    lambdaKeys.all(instance),
  )
}

export function useDeleteMapping(instance: string) {
  return useChange((uuid: string) => lambda.deleteMapping(instance, uuid), lambdaKeys.all(instance))
}

/** Creates the basic Lambda execution role; IAM's views are refreshed too. */
export function useCreateLambdaBasicRole(instance: string) {
  return useChange(() => iam.createServiceRole(instance, lambdaBasicRole), iamKeys.all(instance))
}

/** Lets a function's role read SQS queues; IAM's views are refreshed too. */
export function useGrantLambdaSqsAccess(instance: string) {
  return useChange(
    (roleArn: string) =>
      iam.attachPolicy(
        instance,
        { type: "role", name: lambdaRoleName(roleArn) },
        lambdaSqsExecutionPolicy,
      ),
    iamKeys.all(instance),
  )
}

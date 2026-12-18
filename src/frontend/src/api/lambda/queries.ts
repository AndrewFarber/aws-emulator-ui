// Lambda: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type LambdaCode,
  type LambdaConfigurationChange,
  type LambdaNewFunction,
  type LambdaSqsMappingRequest,
  lambda,
  lambdaIsSettling,
} from "./client"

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

/** Any change to a function refreshes every Lambda view of the instance. */
function useLambdaMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: lambdaKeys.all(instance) }),
  })
}

/** Creates a function and waits until it can be invoked. */
export function useCreateFunction(instance: string) {
  return useLambdaMutation(instance, (fn: LambdaNewFunction) => lambda.createFunction(instance, fn))
}

export function useDeleteFunction(instance: string) {
  return useLambdaMutation(instance, (name: string) => lambda.deleteFunction(instance, name))
}

/** Changes a function's settings and waits until the update is done. */
export function useUpdateFunctionConfiguration(instance: string, name: string) {
  return useLambdaMutation(instance, (change: LambdaConfigurationChange) =>
    lambda.updateConfiguration(instance, name, change),
  )
}

/** Replaces a function's code and waits until the update is done. */
export function useUpdateFunctionCode(instance: string, name: string) {
  return useLambdaMutation(instance, (code: LambdaCode) => lambda.updateCode(instance, name, code))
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
  return useLambdaMutation(instance, (description: string) =>
    lambda.publishVersion(instance, name, description),
  )
}

export function useFunctionAliases(instance: string, name: string) {
  return useQuery({
    queryKey: lambdaKeys.aliases(instance, name),
    queryFn: () => lambda.listAliases(instance, name),
  })
}

export function useCreateFunctionAlias(instance: string, name: string) {
  return useLambdaMutation(
    instance,
    (alias: { name: string; version: string; description: string }) =>
      lambda.createAlias(instance, name, alias),
  )
}

export function useDeleteFunctionAlias(instance: string, name: string) {
  return useLambdaMutation(instance, (alias: string) => lambda.deleteAlias(instance, name, alias))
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
  return useLambdaMutation(instance, ({ queueUrl, batchSize }: LambdaSqsMappingRequest) =>
    lambda.createSqsMapping(instance, name, queueUrl, batchSize),
  )
}

export function useSetMappingEnabled(instance: string) {
  return useLambdaMutation(instance, ({ uuid, enabled }: { uuid: string; enabled: boolean }) =>
    lambda.setMappingEnabled(instance, uuid, enabled),
  )
}

export function useDeleteMapping(instance: string) {
  return useLambdaMutation(instance, (uuid: string) => lambda.deleteMapping(instance, uuid))
}

/** Creates the basic Lambda execution role; IAM's views are refreshed too. */
export function useCreateLambdaBasicRole(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => lambda.createBasicRole(instance),
    onSettled: () => qc.invalidateQueries({ queryKey: ["iam", instance] }),
  })
}

/** Lets a function's role read SQS queues; IAM's views are refreshed too. */
export function useGrantLambdaSqsAccess(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (roleArn: string) => lambda.grantSqsAccess(instance, roleArn),
    onSettled: () => qc.invalidateQueries({ queryKey: ["iam", instance] }),
  })
}

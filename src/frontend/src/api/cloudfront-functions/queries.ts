// CloudFront Functions and KeyValueStore: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type CfFunctionDetails,
  type CfFunctionNew,
  type CfFunctionStage,
  cfFunctions,
  type KvsKey,
  type KvsStore,
  keyValueStores,
} from "./client"

const cfFunctionKeys = {
  all: (instance: string) => ["cloudfront", instance, "functions"] as const,
  list: (instance: string) => ["cloudfront", instance, "functions", "list"] as const,
  function: (instance: string, name: string) =>
    ["cloudfront", instance, "functions", "function", name] as const,
  code: (instance: string, name: string, stage: CfFunctionStage) =>
    ["cloudfront", instance, "functions", "function", name, "code", stage] as const,
}

const kvsKeys = {
  all: (instance: string) => ["cloudfrontkeyvaluestore", instance] as const,
  stores: (instance: string) => ["cloudfrontkeyvaluestore", instance, "stores"] as const,
  store: (instance: string, name: string) =>
    ["cloudfrontkeyvaluestore", instance, "store", name] as const,
  contents: (instance: string, arn: string) =>
    ["cloudfrontkeyvaluestore", instance, "contents", arn] as const,
  keys: (instance: string, arn: string) =>
    ["cloudfrontkeyvaluestore", instance, "keys", arn] as const,
}

/** How often to look again while a key value store is being provisioned. */
const kvsProvisioningPollMs = 2_000

/** Whether a store is still being provisioned, so its status will change on its own. */
function kvsIsProvisioning(store: KvsStore): boolean {
  return store.status === "PROVISIONING"
}

/** Every CloudFront function on an instance, with both stages in one row. */
export function useCfFunctions(instance: string) {
  return useQuery({
    queryKey: cfFunctionKeys.list(instance),
    queryFn: () => cfFunctions.list(instance),
  })
}

/** One function's configuration and both stages' versions. */
export function useCfFunction(instance: string, name: string) {
  return useQuery({
    queryKey: cfFunctionKeys.function(instance, name),
    queryFn: () => cfFunctions.describe(instance, name),
  })
}

/** A stage's code as text. */
export function useCfFunctionCode(instance: string, name: string, stage: CfFunctionStage) {
  return useQuery({
    queryKey: cfFunctionKeys.code(instance, name, stage),
    queryFn: () => cfFunctions.getCode(instance, name, stage),
  })
}

/**
 * Any change to a function refreshes every CloudFront Functions query of the
 * instance, and the distributions', whose function picker lists LIVE stages.
 */
function useCfFunctionMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: cfFunctionKeys.all(instance) })
      void qc.invalidateQueries({ queryKey: ["cloudfront", instance, "distributions"] })
    },
  })
}

export function useCreateCfFunction(instance: string) {
  return useCfFunctionMutation(instance, (fn: CfFunctionNew) => cfFunctions.create(instance, fn))
}

/** Saves new code (and store association) to the DEVELOPMENT stage. */
export function useUpdateCfFunction(instance: string) {
  return useCfFunctionMutation(
    instance,
    ({
      fn,
      code,
      keyValueStoreArn,
    }: {
      fn: CfFunctionDetails
      code: string
      keyValueStoreArn?: string
    }) => cfFunctions.update(instance, fn, { code, keyValueStoreArn }),
  )
}

export function usePublishCfFunction(instance: string) {
  return useCfFunctionMutation(instance, ({ name, etag }: { name: string; etag: string }) =>
    cfFunctions.publish(instance, name, etag),
  )
}

export function useDeleteCfFunction(instance: string) {
  return useCfFunctionMutation(instance, (name: string) => cfFunctions.delete(instance, name))
}

/** Runs a function over a test event; nothing to refresh, since a test changes nothing. */
export function useTestCfFunction(instance: string, name: string) {
  return useMutation({
    mutationFn: ({ stage, event }: { stage: CfFunctionStage; event: string }) =>
      cfFunctions.test(instance, name, stage, event),
  })
}

/** Every key value store; polled while one is being provisioned. */
export function useKeyValueStores(instance: string) {
  return useQuery({
    queryKey: kvsKeys.stores(instance),
    queryFn: () => keyValueStores.list(instance),
    refetchInterval: (q) => (q.state.data?.some(kvsIsProvisioning) ? kvsProvisioningPollMs : false),
  })
}

/** One store, by name; polled while it's being provisioned. */
export function useKeyValueStore(instance: string, name: string) {
  return useQuery({
    queryKey: kvsKeys.store(instance, name),
    queryFn: () => keyValueStores.describe(instance, name),
    refetchInterval: (q) =>
      q.state.data && kvsIsProvisioning(q.state.data) ? kvsProvisioningPollMs : false,
  })
}

/** A store's item count and size, from the data plane; only once it's READY. */
export function useKeyValueStoreContents(instance: string, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: kvsKeys.contents(instance, arn),
    queryFn: () => keyValueStores.contents(instance, arn),
    enabled,
  })
}

/** Every key in a store with its value; only once it's READY. */
export function useKvsKeys(instance: string, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: kvsKeys.keys(instance, arn),
    queryFn: () => keyValueStores.listKeys(instance, arn),
    enabled,
  })
}

/** Any change to a store or its keys refreshes every key value store view of the instance. */
function useKvsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: kvsKeys.all(instance) }),
  })
}

export function useCreateKeyValueStore(instance: string) {
  return useKvsMutation(instance, (store: { name: string; comment: string; keys: KvsKey[] }) =>
    keyValueStores.create(instance, store),
  )
}

export function useUpdateKvsComment(instance: string, name: string) {
  return useKvsMutation(instance, (comment: string) =>
    keyValueStores.updateComment(instance, name, comment),
  )
}

export function useDeleteKeyValueStore(instance: string) {
  return useKvsMutation(instance, (name: string) => keyValueStores.delete(instance, name))
}

export function usePutKvsKey(instance: string, arn: string) {
  return useKvsMutation(instance, (entry: KvsKey) => keyValueStores.putKey(instance, arn, entry))
}

export function useDeleteKvsKey(instance: string, arn: string) {
  return useKvsMutation(instance, (key: string) => keyValueStores.deleteKey(instance, arn, key))
}

export function useUpdateKvsKeys(instance: string, arn: string) {
  return useKvsMutation(instance, ({ puts, deletes }: { puts: KvsKey[]; deletes: string[] }) =>
    keyValueStores.updateKeys(instance, arn, puts, deletes),
  )
}

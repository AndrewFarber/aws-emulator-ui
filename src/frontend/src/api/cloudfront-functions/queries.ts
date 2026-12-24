// CloudFront Functions and KeyValueStore: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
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
  all: (where: RegionParams) => ["cloudfront", where, "functions"] as const,
  list: (where: RegionParams) => ["cloudfront", where, "functions", "list"] as const,
  function: (where: RegionParams, name: string) =>
    ["cloudfront", where, "functions", "function", name] as const,
  code: (where: RegionParams, name: string, stage: CfFunctionStage) =>
    ["cloudfront", where, "functions", "function", name, "code", stage] as const,
}

const kvsKeys = {
  all: (where: RegionParams) => ["cloudfrontkeyvaluestore", where] as const,
  stores: (where: RegionParams) => ["cloudfrontkeyvaluestore", where, "stores"] as const,
  store: (where: RegionParams, name: string) =>
    ["cloudfrontkeyvaluestore", where, "store", name] as const,
  contents: (where: RegionParams, arn: string) =>
    ["cloudfrontkeyvaluestore", where, "contents", arn] as const,
  keys: (where: RegionParams, arn: string) =>
    ["cloudfrontkeyvaluestore", where, "keys", arn] as const,
}

/** How often to look again while a key value store is being provisioned. */
const kvsProvisioningPollMs = 2_000

/** Whether a store is still being provisioned, so its status will change on its own. */
function kvsIsProvisioning(store: KvsStore): boolean {
  return store.status === "PROVISIONING"
}

/** Every CloudFront function on an instance, with both stages in one row. */
export function useCfFunctions(where: RegionParams) {
  return useQuery({
    queryKey: cfFunctionKeys.list(where),
    queryFn: () => cfFunctions.list(where),
  })
}

/** One function's configuration and both stages' versions. */
export function useCfFunction(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cfFunctionKeys.function(where, name),
    queryFn: () => cfFunctions.describe(where, name),
  })
}

/** A stage's code as text. */
export function useCfFunctionCode(where: RegionParams, name: string, stage: CfFunctionStage) {
  return useQuery({
    queryKey: cfFunctionKeys.code(where, name, stage),
    queryFn: () => cfFunctions.getCode(where, name, stage),
  })
}

/**
 * Any change to a function refreshes every CloudFront Functions query of the
 * instance, and the distributions', whose function picker lists LIVE stages.
 */
function useCfFunctionMutation<T, R>(
  where: RegionParams,
  mutationFn: (variables: T) => Promise<R>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: cfFunctionKeys.all(where) })
      void qc.invalidateQueries({ queryKey: ["cloudfront", where, "distributions"] })
    },
  })
}

export function useCreateCfFunction(where: RegionParams) {
  return useCfFunctionMutation(where, (fn: CfFunctionNew) => cfFunctions.create(where, fn))
}

/** Saves new code (and store association) to the DEVELOPMENT stage. */
export function useUpdateCfFunction(where: RegionParams) {
  return useCfFunctionMutation(
    where,
    ({
      fn,
      code,
      keyValueStoreArn,
    }: {
      fn: CfFunctionDetails
      code: string
      keyValueStoreArn?: string
    }) => cfFunctions.update(where, fn, { code, keyValueStoreArn }),
  )
}

export function usePublishCfFunction(where: RegionParams) {
  return useCfFunctionMutation(where, ({ name, etag }: { name: string; etag: string }) =>
    cfFunctions.publish(where, name, etag),
  )
}

export function useDeleteCfFunction(where: RegionParams) {
  return useCfFunctionMutation(where, (name: string) => cfFunctions.delete(where, name))
}

/** Runs a function over a test event; nothing to refresh, since a test changes nothing. */
export function useTestCfFunction(where: RegionParams, name: string) {
  return useMutation({
    mutationFn: ({ stage, event }: { stage: CfFunctionStage; event: string }) =>
      cfFunctions.test(where, name, stage, event),
  })
}

/** Every key value store; polled while one is being provisioned. */
export function useKeyValueStores(where: RegionParams) {
  return useQuery({
    queryKey: kvsKeys.stores(where),
    queryFn: () => keyValueStores.list(where),
    refetchInterval: (q) => (q.state.data?.some(kvsIsProvisioning) ? kvsProvisioningPollMs : false),
  })
}

/** One store, by name; polled while it's being provisioned. */
export function useKeyValueStore(where: RegionParams, name: string) {
  return useQuery({
    queryKey: kvsKeys.store(where, name),
    queryFn: () => keyValueStores.describe(where, name),
    refetchInterval: (q) =>
      q.state.data && kvsIsProvisioning(q.state.data) ? kvsProvisioningPollMs : false,
  })
}

/** A store's item count and size, from the data plane; only once it's READY. */
export function useKeyValueStoreContents(where: RegionParams, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: kvsKeys.contents(where, arn),
    queryFn: () => keyValueStores.contents(where, arn),
    enabled,
  })
}

/** Every key in a store with its value; only once it's READY. */
export function useKvsKeys(where: RegionParams, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: kvsKeys.keys(where, arn),
    queryFn: () => keyValueStores.listKeys(where, arn),
    enabled,
  })
}

export function useCreateKeyValueStore(where: RegionParams) {
  return useChange(
    (store: { name: string; comment: string; keys: KvsKey[] }) =>
      keyValueStores.create(where, store),
    kvsKeys.all(where),
  )
}

export function useUpdateKvsComment(where: RegionParams, name: string) {
  return useChange(
    (comment: string) => keyValueStores.updateComment(where, name, comment),
    kvsKeys.all(where),
  )
}

export function useDeleteKeyValueStore(where: RegionParams) {
  return useChange((name: string) => keyValueStores.delete(where, name), kvsKeys.all(where))
}

export function usePutKvsKey(where: RegionParams, arn: string) {
  return useChange((entry: KvsKey) => keyValueStores.putKey(where, arn, entry), kvsKeys.all(where))
}

export function useDeleteKvsKey(where: RegionParams, arn: string) {
  return useChange((key: string) => keyValueStores.deleteKey(where, arn, key), kvsKeys.all(where))
}

export function useUpdateKvsKeys(where: RegionParams, arn: string) {
  return useChange(
    ({ puts, deletes }: { puts: KvsKey[]; deletes: string[] }) =>
      keyValueStores.updateKeys(where, arn, puts, deletes),
    kvsKeys.all(where),
  )
}

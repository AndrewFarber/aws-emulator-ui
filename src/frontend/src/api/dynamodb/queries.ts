// DynamoDB: TanStack Query hooks for its console, and their query keys.

import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { Pair } from "../../components/pairs"
import type { Item } from "./attribute-values"
import { dynamodb, type NewTable } from "./client"
import { tableChanging } from "./map"
import type { SearchInput } from "./search"

const dynamodbKeys = {
  all: (instance: string) => ["dynamodb", instance] as const,
  tables: (instance: string) => ["dynamodb", instance, "tables"] as const,
  table: (instance: string, name: string) => ["dynamodb", instance, "table", name] as const,
  items: (instance: string, name: string) => ["dynamodb", instance, "items", name] as const,
  search: (instance: string, name: string, mode: string, input: SearchInput) =>
    ["dynamodb", instance, "items", name, mode, input] as const,
  count: (instance: string, name: string) =>
    ["dynamodb", instance, "items", name, "count"] as const,
  ttl: (instance: string, name: string) => ["dynamodb", instance, "ttl", name] as const,
  pitr: (instance: string, name: string) => ["dynamodb", instance, "pitr", name] as const,
  tags: (instance: string, arn: string) => ["dynamodb", instance, "tags", arn] as const,
  statement: (instance: string, run: { statement: string; id: number } | undefined) =>
    ["dynamodb", instance, "statement", run?.id, run?.statement] as const,
}

/** How often a changing table (creating, updating, an index building) is read again. */
const changingPollMs = 1_000

export function useTableNames(instance: string) {
  return useQuery({
    queryKey: dynamodbKeys.tables(instance),
    queryFn: () => dynamodb.listTables(instance),
  })
}

/** A table, read again every second while it's changing. */
export function useTable(instance: string, name: string) {
  return useQuery({
    queryKey: dynamodbKeys.table(instance, name),
    queryFn: () => dynamodb.describeTable(instance, name),
    refetchInterval: (q) => (q.state.data && tableChanging(q.state.data) ? changingPollMs : false),
  })
}

/** Each listed table, one DescribeTable each, read again while it's changing. */
export function useTables(instance: string, names: string[]) {
  return useQueries({
    queries: names.map((name) => ({
      queryKey: dynamodbKeys.table(instance, name),
      queryFn: () => dynamodb.describeTable(instance, name),
      refetchInterval: (q: { state: { data?: Parameters<typeof tableChanging>[0] } }) =>
        q.state.data && tableChanging(q.state.data) ? changingPollMs : (false as const),
    })),
  })
}

export function useCreateTable(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (t: NewTable) => dynamodb.createTable(instance, t),
    onSettled: () => qc.invalidateQueries({ queryKey: dynamodbKeys.tables(instance) }),
  })
}

export function useDeleteTable(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => dynamodb.deleteTable(instance, name),
    onSettled: (_data, _err, name) => {
      qc.removeQueries({ queryKey: dynamodbKeys.table(instance, name) })
      return qc.invalidateQueries({ queryKey: dynamodbKeys.tables(instance) })
    },
  })
}

/**
 * A query or a scan, a page of 50 at a time: Load more reads the next. Not
 * polled: a scan reads the whole table, so it runs when asked, and again after
 * a write from this console.
 */
export function useSearch(
  instance: string,
  table: string,
  mode: "scan" | "query",
  input: SearchInput | undefined,
) {
  return useInfiniteQuery({
    queryKey: dynamodbKeys.search(instance, table, mode, input ?? {}),
    queryFn: ({ pageParam }) => dynamodb.search(instance, table, mode, input ?? {}, pageParam),
    initialPageParam: undefined as Item | undefined,
    getNextPageParam: (last) => last.lastKey,
    enabled: input !== undefined,
  })
}

/** The table's items counted by a scan, when asked: DescribeTable's count lags. */
export function useItemCount(instance: string, table: string, asked: boolean) {
  return useQuery({
    queryKey: dynamodbKeys.count(instance, table),
    queryFn: () => dynamodb.countItems(instance, table),
    enabled: asked,
  })
}

/** What a write to a table's items makes stale: its searches and its count. */
function useItemsChanged(instance: string, table: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: dynamodbKeys.items(instance, table) })
}

/** One item, whole, by its key: what the item editor edits, never a partial index copy. */
export function useItem(instance: string, table: string, key: Item | undefined) {
  return useQuery({
    queryKey: [...dynamodbKeys.items(instance, table), "item", key] as const,
    queryFn: async () => (await dynamodb.getItem(instance, table, key ?? {})) ?? null,
    enabled: key !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  })
}

export function usePutItem(instance: string, table: string) {
  const changed = useItemsChanged(instance, table)
  return useMutation({
    mutationFn: ({ item, onlyNew }: { item: Item; onlyNew?: { partitionKey: string } }) =>
      dynamodb.putItem(instance, table, item, onlyNew),
    onSuccess: changed,
  })
}

export function useDeleteItem(instance: string, table: string) {
  const changed = useItemsChanged(instance, table)
  return useMutation({
    mutationFn: (key: Item) => dynamodb.deleteItem(instance, table, key),
    onSuccess: changed,
  })
}

/** Deletes every item, or those a filter keeps; the table stays. */
export function useDeleteMatching(instance: string, table: string) {
  const changed = useItemsChanged(instance, table)
  return useMutation({
    mutationFn: ({
      keyNames,
      filter,
    }: {
      keyNames: string[]
      filter?: Parameters<typeof dynamodb.deleteMatching>[3]
    }) => dynamodb.deleteMatching(instance, table, keyNames, filter),
    onSettled: changed,
  })
}

export function useTimeToLive(instance: string, table: string) {
  return useQuery({
    queryKey: dynamodbKeys.ttl(instance, table),
    queryFn: () => dynamodb.timeToLive(instance, table),
    // ENABLING and DISABLING last a while on AWS; read again until they settle.
    refetchInterval: (q) =>
      q.state.data?.status.endsWith("ING") ? changingPollMs * 2 : (false as const),
  })
}

export function useUpdateTimeToLive(instance: string, table: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ attribute, enabled }: { attribute: string; enabled: boolean }) =>
      dynamodb.updateTimeToLive(instance, table, attribute, enabled),
    onSettled: () => qc.invalidateQueries({ queryKey: dynamodbKeys.ttl(instance, table) }),
  })
}

export function usePointInTimeRecovery(instance: string, table: string) {
  return useQuery({
    queryKey: dynamodbKeys.pitr(instance, table),
    queryFn: () => dynamodb.pointInTimeRecovery(instance, table),
  })
}

export function useUpdatePointInTimeRecovery(instance: string, table: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => dynamodb.updatePointInTimeRecovery(instance, table, enabled),
    onSettled: () => qc.invalidateQueries({ queryKey: dynamodbKeys.pitr(instance, table) }),
  })
}

/** What changing a table's own settings makes stale: the table. */
function useTableChanged(instance: string, table: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: dynamodbKeys.table(instance, table) })
}

export function useUpdateDeletionProtection(instance: string, table: string) {
  const changed = useTableChanged(instance, table)
  return useMutation({
    mutationFn: (enabled: boolean) => dynamodb.updateDeletionProtection(instance, table, enabled),
    onSettled: changed,
  })
}

export function useUpdateStream(instance: string, table: string) {
  const changed = useTableChanged(instance, table)
  return useMutation({
    mutationFn: (enabled: boolean) => dynamodb.updateStream(instance, table, enabled),
    onSettled: changed,
  })
}

export function useTableTags(instance: string, arn: string) {
  return useQuery({
    queryKey: dynamodbKeys.tags(instance, arn),
    queryFn: () => dynamodb.tags(instance, arn),
  })
}

export function useSaveTableTags(instance: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      dynamodb.saveTags(instance, arn, saved, next),
    onSettled: () => qc.invalidateQueries({ queryKey: dynamodbKeys.tags(instance, arn) }),
  })
}

/**
 * A PartiQL statement, a page at a time. Run only when asked (a statement
 * can write), and once: a write must not run again on a refetch.
 */
export function useStatement(instance: string, run: { statement: string; id: number } | undefined) {
  const qc = useQueryClient()
  return useInfiniteQuery({
    queryKey: dynamodbKeys.statement(instance, run),
    queryFn: async ({ pageParam }) => {
      const page = await dynamodb.executeStatement(instance, run?.statement ?? "", pageParam)
      // A statement can change items, so every search shown may be stale.
      await qc.invalidateQueries({ queryKey: [...dynamodbKeys.all(instance), "items"] })
      return page
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
    enabled: run !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

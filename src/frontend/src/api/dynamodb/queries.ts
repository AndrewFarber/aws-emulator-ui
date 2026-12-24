// DynamoDB: TanStack Query hooks for its console, and their query keys.

import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import type { Pair } from "../../components/pairs"
import { useChange } from "../queries"
import type { Item } from "./attribute-values"
import { dynamodb, type NewTable } from "./client"
import { tableChanging } from "./map"
import type { SearchInput } from "./search"

const dynamodbKeys = {
  all: (where: RegionParams) => ["dynamodb", where] as const,
  tables: (where: RegionParams) => ["dynamodb", where, "tables"] as const,
  table: (where: RegionParams, name: string) => ["dynamodb", where, "table", name] as const,
  items: (where: RegionParams, name: string) => ["dynamodb", where, "items", name] as const,
  search: (where: RegionParams, name: string, mode: string, input: SearchInput) =>
    ["dynamodb", where, "items", name, mode, input] as const,
  count: (where: RegionParams, name: string) =>
    ["dynamodb", where, "items", name, "count"] as const,
  ttl: (where: RegionParams, name: string) => ["dynamodb", where, "ttl", name] as const,
  pitr: (where: RegionParams, name: string) => ["dynamodb", where, "pitr", name] as const,
  tags: (where: RegionParams, arn: string) => ["dynamodb", where, "tags", arn] as const,
  statement: (where: RegionParams, run: { statement: string; id: number } | undefined) =>
    ["dynamodb", where, "statement", run?.id, run?.statement] as const,
}

/** How often a changing table (creating, updating, an index building) is read again. */
const changingPollMs = 1_000

export function useTableNames(where: RegionParams) {
  return useQuery({
    queryKey: dynamodbKeys.tables(where),
    queryFn: () => dynamodb.listTables(where),
  })
}

/** A table, read again every second while it's changing. */
export function useTable(where: RegionParams, name: string) {
  return useQuery({
    queryKey: dynamodbKeys.table(where, name),
    queryFn: () => dynamodb.describeTable(where, name),
    refetchInterval: (q) => (q.state.data && tableChanging(q.state.data) ? changingPollMs : false),
  })
}

/** Each listed table, one DescribeTable each, read again while it's changing. */
export function useTables(where: RegionParams, names: string[]) {
  return useQueries({
    queries: names.map((name) => ({
      queryKey: dynamodbKeys.table(where, name),
      queryFn: () => dynamodb.describeTable(where, name),
      refetchInterval: (q: { state: { data?: Parameters<typeof tableChanging>[0] } }) =>
        q.state.data && tableChanging(q.state.data) ? changingPollMs : (false as const),
    })),
  })
}

export function useCreateTable(where: RegionParams) {
  return useChange((t: NewTable) => dynamodb.createTable(where, t), dynamodbKeys.tables(where))
}

export function useDeleteTable(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => dynamodb.deleteTable(where, name),
    onSettled: (_data, _err, name) => {
      qc.removeQueries({ queryKey: dynamodbKeys.table(where, name) })
      return qc.invalidateQueries({ queryKey: dynamodbKeys.tables(where) })
    },
  })
}

/**
 * A query or a scan, a page of 50 at a time: Load more reads the next. Not
 * polled: a scan reads the whole table, so it runs when asked, and again after
 * a write from this console.
 */
export function useSearch(
  where: RegionParams,
  table: string,
  mode: "scan" | "query",
  input: SearchInput | undefined,
) {
  return useInfiniteQuery({
    queryKey: dynamodbKeys.search(where, table, mode, input ?? {}),
    queryFn: ({ pageParam }) => dynamodb.search(where, table, mode, input ?? {}, pageParam),
    initialPageParam: undefined as Item | undefined,
    getNextPageParam: (last) => last.lastKey,
    enabled: input !== undefined,
  })
}

/** The table's items counted by a scan, when asked: DescribeTable's count lags. */
export function useItemCount(where: RegionParams, table: string, asked: boolean) {
  return useQuery({
    queryKey: dynamodbKeys.count(where, table),
    queryFn: () => dynamodb.countItems(where, table),
    enabled: asked,
  })
}

/** What a write to a table's items makes stale: its searches and its count. */
function useItemsChanged(where: RegionParams, table: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: dynamodbKeys.items(where, table) })
}

/** One item, whole, by its key: what the item editor edits, never a partial index copy. */
export function useItem(where: RegionParams, table: string, key: Item | undefined) {
  return useQuery({
    queryKey: [...dynamodbKeys.items(where, table), "item", key] as const,
    queryFn: async () => (await dynamodb.getItem(where, table, key ?? {})) ?? null,
    enabled: key !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  })
}

export function usePutItem(where: RegionParams, table: string) {
  const changed = useItemsChanged(where, table)
  return useMutation({
    mutationFn: ({ item, onlyNew }: { item: Item; onlyNew?: { partitionKey: string } }) =>
      dynamodb.putItem(where, table, item, onlyNew),
    onSuccess: changed,
  })
}

export function useDeleteItem(where: RegionParams, table: string) {
  const changed = useItemsChanged(where, table)
  return useMutation({
    mutationFn: (key: Item) => dynamodb.deleteItem(where, table, key),
    onSuccess: changed,
  })
}

/** Deletes every item, or those a filter keeps; the table stays. */
export function useDeleteMatching(where: RegionParams, table: string) {
  const changed = useItemsChanged(where, table)
  return useMutation({
    mutationFn: ({
      keyNames,
      filter,
    }: {
      keyNames: string[]
      filter?: Parameters<typeof dynamodb.deleteMatching>[3]
    }) => dynamodb.deleteMatching(where, table, keyNames, filter),
    onSettled: changed,
  })
}

export function useTimeToLive(where: RegionParams, table: string) {
  return useQuery({
    queryKey: dynamodbKeys.ttl(where, table),
    queryFn: () => dynamodb.timeToLive(where, table),
    // ENABLING and DISABLING last a while on AWS; read again until they settle.
    refetchInterval: (q) =>
      q.state.data?.status.endsWith("ING") ? changingPollMs * 2 : (false as const),
  })
}

export function useUpdateTimeToLive(where: RegionParams, table: string) {
  return useChange(
    ({ attribute, enabled }: { attribute: string; enabled: boolean }) =>
      dynamodb.updateTimeToLive(where, table, attribute, enabled),
    dynamodbKeys.ttl(where, table),
  )
}

export function usePointInTimeRecovery(where: RegionParams, table: string) {
  return useQuery({
    queryKey: dynamodbKeys.pitr(where, table),
    queryFn: () => dynamodb.pointInTimeRecovery(where, table),
  })
}

export function useUpdatePointInTimeRecovery(where: RegionParams, table: string) {
  return useChange(
    (enabled: boolean) => dynamodb.updatePointInTimeRecovery(where, table, enabled),
    dynamodbKeys.pitr(where, table),
  )
}

/** What changing a table's own settings makes stale: the table. */
function useTableChanged(where: RegionParams, table: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: dynamodbKeys.table(where, table) })
}

export function useUpdateDeletionProtection(where: RegionParams, table: string) {
  const changed = useTableChanged(where, table)
  return useMutation({
    mutationFn: (enabled: boolean) => dynamodb.updateDeletionProtection(where, table, enabled),
    onSettled: changed,
  })
}

export function useUpdateStream(where: RegionParams, table: string) {
  const changed = useTableChanged(where, table)
  return useMutation({
    mutationFn: (enabled: boolean) => dynamodb.updateStream(where, table, enabled),
    onSettled: changed,
  })
}

export function useTableTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: dynamodbKeys.tags(where, arn),
    queryFn: () => dynamodb.tags(where, arn),
  })
}

export function useSaveTableTags(where: RegionParams, arn: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      dynamodb.saveTags(where, arn, saved, next),
    dynamodbKeys.tags(where, arn),
  )
}

/**
 * A PartiQL statement, a page at a time. Run only when asked (a statement
 * can write), and once: a write must not run again on a refetch.
 */
export function useStatement(
  where: RegionParams,
  run: { statement: string; id: number } | undefined,
) {
  const qc = useQueryClient()
  return useInfiniteQuery({
    queryKey: dynamodbKeys.statement(where, run),
    queryFn: async ({ pageParam }) => {
      const page = await dynamodb.executeStatement(where, run?.statement ?? "", pageParam)
      // A statement can change items, so every search shown may be stale.
      await qc.invalidateQueries({ queryKey: [...dynamodbKeys.all(where), "items"] })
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

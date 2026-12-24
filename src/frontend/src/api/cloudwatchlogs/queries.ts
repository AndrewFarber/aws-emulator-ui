// CloudWatch Logs: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { useChange } from "../queries"
import { logs } from "./client"

const logsKeys = {
  all: (where: RegionParams) => ["cloudwatchlogs", where] as const,
  groups: (where: RegionParams) => ["cloudwatchlogs", where, "groups"] as const,
  list: (where: RegionParams, contains: string) =>
    ["cloudwatchlogs", where, "groups", contains] as const,
  group: (where: RegionParams, name: string) => ["cloudwatchlogs", where, "group", name] as const,
  streams: (where: RegionParams, group: string) =>
    ["cloudwatchlogs", where, "group", group, "streams"] as const,
  search: (where: RegionParams, group: string, search: { pattern: string; startTime?: number }) =>
    ["cloudwatchlogs", where, "group", group, "search", search] as const,
}

/** Log groups whose names contain text, any case; the last list stays shown while the next loads. */
export function useLogGroups(where: RegionParams, contains: string) {
  return useQuery({
    queryKey: logsKeys.list(where, contains),
    queryFn: () => logs.listLogGroups(where, contains, true),
    placeholderData: (previous) => previous,
  })
}

export function useLogGroup(where: RegionParams, name: string) {
  return useQuery({
    queryKey: logsKeys.group(where, name),
    queryFn: () => logs.getLogGroup(where, name),
  })
}

/** A group's streams, newest event first; polled, since streams come and go. */
export function useLogStreams(where: RegionParams, group: string) {
  return useQuery({
    queryKey: logsKeys.streams(where, group),
    queryFn: () => logs.listLogStreams(where, group),
    refetchInterval: 10_000,
  })
}

/**
 * The events across a group's streams that match a search, a page at a time.
 * Nothing is searched until search is set.
 */
export function useLogSearch(
  where: RegionParams,
  group: string,
  search: { pattern: string; startTime?: number } | undefined,
) {
  return useInfiniteQuery({
    queryKey: logsKeys.search(where, group, search ?? { pattern: "" }),
    queryFn: ({ pageParam }) =>
      logs.filterLogEvents(where, group, search ?? { pattern: "" }, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
    enabled: search !== undefined,
  })
}

export function useCreateLogGroup(where: RegionParams) {
  return useChange(
    ({ name, retention }: { name: string; retention?: number }) =>
      logs.createLogGroup(where, name, retention),
    logsKeys.all(where),
  )
}

/**
 * Deletes a log group. Only the lists are refetched: the deleted group's own
 * page closes, and refetching its queries would only fail.
 */
export function useDeleteLogGroup(where: RegionParams) {
  return useChange((name: string) => logs.deleteLogGroup(where, name), logsKeys.groups(where))
}

/** Sets a group's retention in days; undefined keeps its events forever. */
export function useSetRetention(where: RegionParams, group: string) {
  return useChange(
    (days: number | undefined) => logs.setRetention(where, group, days),
    logsKeys.all(where),
  )
}

export function useDeleteLogStream(where: RegionParams, group: string) {
  return useChange(
    (stream: string) => logs.deleteLogStream(where, group, stream),
    logsKeys.all(where),
  )
}

export function useWriteLogEvent(where: RegionParams, group: string) {
  return useChange(
    (event: { stream: string; newStream: boolean; message: string }) =>
      logs.writeLogEvent(where, group, event),
    logsKeys.all(where),
  )
}

/** The fields a group's events have, for the Insights query. */
export function useLogGroupFields(where: RegionParams, group: string) {
  return useQuery({
    queryKey: [...logsKeys.group(where, group), "fields"],
    queryFn: () => logs.groupFields(where, group),
  })
}

/** Starts a Logs Insights query over one group and a time range (ms); resolves to its ID. */
export function useStartInsightsQuery(where: RegionParams, group: string) {
  return useMutation({
    mutationFn: ({ range, query }: { range: { start: number; end: number }; query: string }) =>
      logs.startQuery(where, [group], range, query),
  })
}

/** One event's every field, from a query row's @ptr; changes nothing. */
export function useLogRecord(where: RegionParams) {
  return useMutation({
    mutationFn: (pointer: string) => logs.logRecord(where, pointer),
  })
}

/** A Logs Insights query's results; polled while it's Scheduled or Running. */
export function useInsightsResults(where: RegionParams, queryId: string | undefined) {
  return useQuery({
    queryKey: [...logsKeys.all(where), "query", queryId ?? ""],
    queryFn: () => logs.queryResults(where, queryId ?? ""),
    enabled: queryId !== undefined,
    refetchInterval: (q) =>
      q.state.data && ["Scheduled", "Running"].includes(q.state.data.status) ? 1_000 : false,
  })
}

export function useLogGroupTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: [...logsKeys.all(where), "tags", arn],
    queryFn: () => logs.tags(where, arn),
  })
}

export function useSaveLogGroupTags(where: RegionParams, arn: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) => logs.saveTags(where, arn, saved, next),
    logsKeys.all(where),
  )
}

export function useSetDeletionProtection(where: RegionParams, group: string) {
  return useChange(
    (enabled: boolean) => logs.setDeletionProtection(where, group, enabled),
    logsKeys.all(where),
  )
}

export function useMetricFilters(where: RegionParams, group: string) {
  return useQuery({
    queryKey: [...logsKeys.group(where, group), "metric-filters"],
    queryFn: () => logs.metricFilters(where, group),
  })
}

/** Tests a filter pattern against sample lines; changes nothing. */
export function useTestPattern(where: RegionParams) {
  return useMutation({
    mutationFn: ({ pattern, lines }: { pattern: string; lines: string[] }) =>
      logs.testPattern(where, pattern, lines),
  })
}

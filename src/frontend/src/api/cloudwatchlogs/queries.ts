// CloudWatch Logs: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Pair } from "@/components/pairs"
import { logs } from "./client"

const logsKeys = {
  all: (instance: string) => ["cloudwatchlogs", instance] as const,
  groups: (instance: string) => ["cloudwatchlogs", instance, "groups"] as const,
  list: (instance: string, contains: string) =>
    ["cloudwatchlogs", instance, "groups", contains] as const,
  group: (instance: string, name: string) => ["cloudwatchlogs", instance, "group", name] as const,
  streams: (instance: string, group: string) =>
    ["cloudwatchlogs", instance, "group", group, "streams"] as const,
  search: (instance: string, group: string, search: { pattern: string; startTime?: number }) =>
    ["cloudwatchlogs", instance, "group", group, "search", search] as const,
}

/** Log groups whose names contain text, any case; the last list stays shown while the next loads. */
export function useLogGroups(instance: string, contains: string) {
  return useQuery({
    queryKey: logsKeys.list(instance, contains),
    queryFn: () => logs.listLogGroups(instance, contains, true),
    placeholderData: (previous) => previous,
  })
}

export function useLogGroup(instance: string, name: string) {
  return useQuery({
    queryKey: logsKeys.group(instance, name),
    queryFn: () => logs.getLogGroup(instance, name),
  })
}

/** A group's streams, newest event first; polled, since streams come and go. */
export function useLogStreams(instance: string, group: string) {
  return useQuery({
    queryKey: logsKeys.streams(instance, group),
    queryFn: () => logs.listLogStreams(instance, group),
    refetchInterval: 10_000,
  })
}

/**
 * The events across a group's streams that match a search, a page at a time.
 * Nothing is searched until search is set.
 */
export function useLogSearch(
  instance: string,
  group: string,
  search: { pattern: string; startTime?: number } | undefined,
) {
  return useInfiniteQuery({
    queryKey: logsKeys.search(instance, group, search ?? { pattern: "" }),
    queryFn: ({ pageParam }) =>
      logs.filterLogEvents(instance, group, search ?? { pattern: "" }, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
    enabled: search !== undefined,
  })
}

/** Any change in CloudWatch Logs refreshes every CloudWatch Logs query of the instance. */
function useLogsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: logsKeys.all(instance) }),
  })
}

export function useCreateLogGroup(instance: string) {
  return useLogsMutation(instance, ({ name, retention }: { name: string; retention?: number }) =>
    logs.createLogGroup(instance, name, retention),
  )
}

/**
 * Deletes a log group. Only the lists are refetched: the deleted group's own
 * page closes, and refetching its queries would only fail.
 */
export function useDeleteLogGroup(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => logs.deleteLogGroup(instance, name),
    onSettled: () => qc.invalidateQueries({ queryKey: logsKeys.groups(instance) }),
  })
}

/** Sets a group's retention in days; undefined keeps its events forever. */
export function useSetRetention(instance: string, group: string) {
  return useLogsMutation(instance, (days: number | undefined) =>
    logs.setRetention(instance, group, days),
  )
}

export function useDeleteLogStream(instance: string, group: string) {
  return useLogsMutation(instance, (stream: string) =>
    logs.deleteLogStream(instance, group, stream),
  )
}

export function useWriteLogEvent(instance: string, group: string) {
  return useLogsMutation(
    instance,
    (event: { stream: string; newStream: boolean; message: string }) =>
      logs.writeLogEvent(instance, group, event),
  )
}

/** The fields a group's events have, for the Insights query. */
export function useLogGroupFields(instance: string, group: string) {
  return useQuery({
    queryKey: [...logsKeys.group(instance, group), "fields"],
    queryFn: () => logs.groupFields(instance, group),
  })
}

/** Starts a Logs Insights query over one group and a time range (ms); resolves to its ID. */
export function useStartInsightsQuery(instance: string, group: string) {
  return useMutation({
    mutationFn: ({ range, query }: { range: { start: number; end: number }; query: string }) =>
      logs.startQuery(instance, [group], range, query),
  })
}

/** One event's every field, from a query row's @ptr; changes nothing. */
export function useLogRecord(instance: string) {
  return useMutation({
    mutationFn: (pointer: string) => logs.logRecord(instance, pointer),
  })
}

/** A Logs Insights query's results; polled while it's Scheduled or Running. */
export function useInsightsResults(instance: string, queryId: string | undefined) {
  return useQuery({
    queryKey: [...logsKeys.all(instance), "query", queryId ?? ""],
    queryFn: () => logs.queryResults(instance, queryId ?? ""),
    enabled: queryId !== undefined,
    refetchInterval: (q) =>
      q.state.data && ["Scheduled", "Running"].includes(q.state.data.status) ? 1_000 : false,
  })
}

export function useLogGroupTags(instance: string, arn: string) {
  return useQuery({
    queryKey: [...logsKeys.all(instance), "tags", arn],
    queryFn: () => logs.tags(instance, arn),
  })
}

export function useSaveLogGroupTags(instance: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
      logs.saveTags(instance, arn, saved, next),
    onSettled: () => qc.invalidateQueries({ queryKey: logsKeys.all(instance) }),
  })
}

export function useSetDeletionProtection(instance: string, group: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => logs.setDeletionProtection(instance, group, enabled),
    onSettled: () => qc.invalidateQueries({ queryKey: logsKeys.all(instance) }),
  })
}

export function useMetricFilters(instance: string, group: string) {
  return useQuery({
    queryKey: [...logsKeys.group(instance, group), "metric-filters"],
    queryFn: () => logs.metricFilters(instance, group),
  })
}

/** Tests a filter pattern against sample lines; changes nothing. */
export function useTestPattern(instance: string) {
  return useMutation({
    mutationFn: ({ pattern, lines }: { pattern: string; lines: string[] }) =>
      logs.testPattern(instance, pattern, lines),
  })
}

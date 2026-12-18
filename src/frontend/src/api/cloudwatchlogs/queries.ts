// CloudWatch Logs: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { logs } from "./client"

const logsKeys = {
  all: (instance: string) => ["cloudwatchlogs", instance] as const,
  groups: (instance: string) => ["cloudwatchlogs", instance, "groups"] as const,
  list: (instance: string, prefix: string) =>
    ["cloudwatchlogs", instance, "groups", prefix] as const,
  group: (instance: string, name: string) => ["cloudwatchlogs", instance, "group", name] as const,
  streams: (instance: string, group: string) =>
    ["cloudwatchlogs", instance, "group", group, "streams"] as const,
  search: (instance: string, group: string, search: { pattern: string; startTime?: number }) =>
    ["cloudwatchlogs", instance, "group", group, "search", search] as const,
}

/** Log groups whose names begin with prefix; the last list stays shown while the next loads. */
export function useLogGroups(instance: string, prefix: string) {
  return useQuery({
    queryKey: logsKeys.list(instance, prefix),
    queryFn: () => logs.listLogGroups(instance, prefix),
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

/** Any change in CloudWatch Logs refreshes every view of it for the instance. */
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
 * views close, and refetching them would only fail.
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

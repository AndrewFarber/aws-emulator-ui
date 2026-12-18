// CloudTrail: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { mergeEvents } from "@/features/cloudtrail/events"
import type { CloudTrail, Jsonified } from "../sdk"
import {
  type CloudTrailEvent,
  type CloudTrailLookup,
  type CloudTrailPageParam,
  cloudTrail,
  type NewTrail,
  type Trail,
  type TrailTag,
} from "./client"

const cloudTrailKeys = {
  all: (instance: string) => ["cloudtrail", instance] as const,
  events: (instance: string, lookup: CloudTrailLookup) =>
    ["cloudtrail", instance, "events", lookup] as const,
  follow: (instance: string, attribute: CloudTrailLookup["attribute"], since: string) =>
    ["cloudtrail", instance, "follow", attribute, since] as const,
  event: (instance: string, id: string) => ["cloudtrail", instance, "event", id] as const,
  trails: (instance: string) => ["cloudtrail", instance, "trails"] as const,
  trail: (instance: string, name: string) => ["cloudtrail", instance, "trail", name] as const,
  status: (instance: string, name: string) => ["cloudtrail", instance, "status", name] as const,
  selectors: (instance: string, name: string) =>
    ["cloudtrail", instance, "selectors", name] as const,
  insights: (instance: string, name: string) => ["cloudtrail", instance, "insights", name] as const,
  tags: (instance: string, arn: string) => ["cloudtrail", instance, "tags", arn] as const,
  logFileDays: (instance: string, name: string) =>
    ["cloudtrail", instance, "log-file-days", name] as const,
  logFiles: (instance: string, bucket: string, folders: string[]) =>
    ["cloudtrail", instance, "log-files", bucket, folders] as const,
  logFile: (instance: string, bucket: string, key: string) =>
    ["cloudtrail", instance, "log-file", bucket, key] as const,
}

/** How often a following event history reads its first page again. */
const followInterval = 3_000

/** How often a trail's status and newest log files are read again: they change in minutes. */
const trailInterval = 30_000

/**
 * The event history that matches lookup, a page at a time. A relative range
 * is refreshed every 5 seconds while only its first page is loaded; after
 * "Load more", refreshing would read every loaded page again, so it stops.
 */
export function useCloudTrailEvents(instance: string, lookup: CloudTrailLookup) {
  return useInfiniteQuery({
    queryKey: cloudTrailKeys.events(instance, lookup),
    queryFn: ({ pageParam }) => cloudTrail.lookupEvents(instance, lookup, pageParam),
    initialPageParam: {} as CloudTrailPageParam,
    getNextPageParam: (last) => last.next,
    placeholderData: (previous) => previous,
    refetchInterval: (query) => {
      const pages = query.state.data?.pages.length ?? 0
      return lookup.range.kind === "relative" && pages <= 1 ? 5_000 : false
    },
  })
}

/**
 * Every event since a moment, as they arrive: each read takes the first page
 * only and merges it with the events already seen, by ID. Read every 3 seconds
 * unless paused, and only while the window is visible (TanStack's default).
 */
export function useFollowedEvents(
  instance: string,
  attribute: CloudTrailLookup["attribute"],
  since: string,
  paused: boolean,
) {
  const qc = useQueryClient()
  const queryKey = cloudTrailKeys.follow(instance, attribute, since)
  return useQuery({
    queryKey,
    queryFn: async () => {
      // The page's start time fixes the range at since, with no end.
      const lookup: CloudTrailLookup = { attribute, range: { kind: "relative", ms: 0 } }
      const page = await cloudTrail.lookupEvents(instance, lookup, { startTime: since })
      const seen = qc.getQueryData<CloudTrailEvent[]>(queryKey) ?? []
      return mergeEvents(seen, page.events)
    },
    refetchInterval: paused ? false : followInterval,
  })
}

/** One event by its ID, for the panel when the event isn't among those loaded. */
export function useCloudTrailEvent(instance: string, id: string, enabled: boolean) {
  return useQuery({
    queryKey: cloudTrailKeys.event(instance, id),
    queryFn: () => cloudTrail.lookupEvent(instance, id),
    enabled,
  })
}

export function useTrails(instance: string) {
  return useQuery({
    queryKey: cloudTrailKeys.trails(instance),
    queryFn: () => cloudTrail.listTrails(instance),
  })
}

export function useTrail(instance: string, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.trail(instance, name),
    queryFn: () => cloudTrail.getTrail(instance, name),
  })
}

/** A trail's logging and deliveries; read again every 30 seconds. */
export function useTrailStatus(instance: string, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.status(instance, name),
    queryFn: () => cloudTrail.trailStatus(instance, name),
    refetchInterval: trailInterval,
  })
}

export function useEventSelectors(instance: string, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.selectors(instance, name),
    queryFn: () => cloudTrail.eventSelectors(instance, name),
  })
}

export function useInsightTypes(instance: string, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.insights(instance, name),
    queryFn: () => cloudTrail.insightTypes(instance, name),
  })
}

export function useTrailTags(instance: string, arn: string) {
  return useQuery({
    queryKey: cloudTrailKeys.tags(instance, arn),
    queryFn: () => cloudTrail.tags(instance, arn),
  })
}

/** The days a trail wrote log files on; read again every 30 seconds while it's logging. */
export function useLogFileDays(instance: string, trail: Trail, logging: boolean) {
  return useQuery({
    queryKey: cloudTrailKeys.logFileDays(instance, trail.name),
    queryFn: () => cloudTrail.logFileDays(instance, trail),
    refetchInterval: logging ? trailInterval : false,
  })
}

/** One day's log files, newest first; read again every 30 seconds while the trail is logging. */
export function useLogFiles(instance: string, bucket: string, folders: string[], logging: boolean) {
  return useQuery({
    queryKey: cloudTrailKeys.logFiles(instance, bucket, folders),
    queryFn: () => cloudTrail.logFiles(instance, bucket, folders),
    enabled: folders.length > 0,
    refetchInterval: logging ? trailInterval : false,
  })
}

/** A log file's records; a log file never changes once written. */
export function useLogFile(instance: string, bucket: string, key: string) {
  return useQuery({
    queryKey: cloudTrailKeys.logFile(instance, bucket, key),
    queryFn: () => cloudTrail.readLogFile(instance, bucket, key),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** Any change in CloudTrail refreshes every view of it for the instance. */
function useCloudTrailMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: cloudTrailKeys.all(instance) }),
  })
}

/** Creates a trail; with allowDelivery it also changes the bucket's policy. */
export function useCreateTrail(instance: string) {
  return useCloudTrailMutation(instance, (trail: NewTrail) =>
    cloudTrail.createTrail(instance, trail),
  )
}

/** Changes a trail's settings; with allowDelivery it also changes the new bucket's policy. */
export function useUpdateTrail(instance: string) {
  return useCloudTrailMutation(
    instance,
    ({
      input,
      allowDelivery,
    }: {
      input: Jsonified<CloudTrail.UpdateTrailRequest>
      allowDelivery?: { bucket: string; keyPrefix: string }
    }) => cloudTrail.updateTrail(instance, input, allowDelivery),
  )
}

export function useSetTrailLogging(instance: string) {
  return useCloudTrailMutation(instance, ({ name, logging }: { name: string; logging: boolean }) =>
    cloudTrail.setLogging(instance, name, logging),
  )
}

export function useDeleteTrail(instance: string) {
  return useCloudTrailMutation(instance, (name: string) => cloudTrail.deleteTrail(instance, name))
}

export function usePutEventSelectors(instance: string, name: string) {
  return useCloudTrailMutation(
    instance,
    (
      selectors:
        | { basic: Jsonified<CloudTrail.EventSelector>[] }
        | { advanced: Jsonified<CloudTrail.AdvancedEventSelector>[] },
    ) => cloudTrail.putEventSelectors(instance, name, selectors),
  )
}

export function useAddTrailTag(instance: string, arn: string) {
  return useCloudTrailMutation(instance, (tag: TrailTag) => cloudTrail.addTag(instance, arn, tag))
}

export function useRemoveTrailTag(instance: string, arn: string) {
  return useCloudTrailMutation(instance, (key: string) => cloudTrail.removeTag(instance, arn, key))
}

// CloudTrail: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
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
import { mergeEvents } from "./events"

const cloudTrailKeys = {
  all: (where: RegionParams) => ["cloudtrail", where] as const,
  events: (where: RegionParams, lookup: CloudTrailLookup) =>
    ["cloudtrail", where, "events", lookup] as const,
  follow: (where: RegionParams, attribute: CloudTrailLookup["attribute"], since: string) =>
    ["cloudtrail", where, "follow", attribute, since] as const,
  event: (where: RegionParams, id: string) => ["cloudtrail", where, "event", id] as const,
  trails: (where: RegionParams) => ["cloudtrail", where, "trails"] as const,
  trail: (where: RegionParams, name: string) => ["cloudtrail", where, "trail", name] as const,
  status: (where: RegionParams, name: string) => ["cloudtrail", where, "status", name] as const,
  selectors: (where: RegionParams, name: string) =>
    ["cloudtrail", where, "selectors", name] as const,
  insights: (where: RegionParams, name: string) => ["cloudtrail", where, "insights", name] as const,
  tags: (where: RegionParams, arn: string) => ["cloudtrail", where, "tags", arn] as const,
  logFileDays: (where: RegionParams, name: string) =>
    ["cloudtrail", where, "log-file-days", name] as const,
  logFiles: (where: RegionParams, bucket: string, folders: string[]) =>
    ["cloudtrail", where, "log-files", bucket, folders] as const,
  logFile: (where: RegionParams, bucket: string, key: string) =>
    ["cloudtrail", where, "log-file", bucket, key] as const,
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
export function useCloudTrailEvents(where: RegionParams, lookup: CloudTrailLookup) {
  return useInfiniteQuery({
    queryKey: cloudTrailKeys.events(where, lookup),
    queryFn: ({ pageParam }) => cloudTrail.lookupEvents(where, lookup, pageParam),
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
  where: RegionParams,
  attribute: CloudTrailLookup["attribute"],
  since: string,
  paused: boolean,
) {
  const qc = useQueryClient()
  const queryKey = cloudTrailKeys.follow(where, attribute, since)
  return useQuery({
    queryKey,
    queryFn: async () => {
      // The page's start time fixes the range at since, with no end.
      const lookup: CloudTrailLookup = { attribute, range: { kind: "relative", ms: 0 } }
      const page = await cloudTrail.lookupEvents(where, lookup, { startTime: since })
      const seen = qc.getQueryData<CloudTrailEvent[]>(queryKey) ?? []
      return mergeEvents(seen, page.events)
    },
    refetchInterval: paused ? false : followInterval,
  })
}

/** One event by its ID, for the panel when the event isn't among those loaded. */
export function useCloudTrailEvent(where: RegionParams, id: string, enabled: boolean) {
  return useQuery({
    queryKey: cloudTrailKeys.event(where, id),
    queryFn: () => cloudTrail.lookupEvent(where, id),
    enabled,
  })
}

export function useTrails(where: RegionParams) {
  return useQuery({
    queryKey: cloudTrailKeys.trails(where),
    queryFn: () => cloudTrail.listTrails(where),
  })
}

export function useTrail(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.trail(where, name),
    queryFn: () => cloudTrail.getTrail(where, name),
  })
}

/** A trail's logging and deliveries; read again every 30 seconds. */
export function useTrailStatus(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.status(where, name),
    queryFn: () => cloudTrail.trailStatus(where, name),
    refetchInterval: trailInterval,
  })
}

export function useEventSelectors(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.selectors(where, name),
    queryFn: () => cloudTrail.eventSelectors(where, name),
  })
}

export function useInsightTypes(where: RegionParams, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.insights(where, name),
    queryFn: () => cloudTrail.insightTypes(where, name),
  })
}

export function useTrailTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: cloudTrailKeys.tags(where, arn),
    queryFn: () => cloudTrail.tags(where, arn),
  })
}

/** The days a trail wrote log files on; read again every 30 seconds while it's logging. */
export function useLogFileDays(where: RegionParams, trail: Trail, logging: boolean) {
  return useQuery({
    queryKey: cloudTrailKeys.logFileDays(where, trail.name),
    queryFn: () => cloudTrail.logFileDays(where, trail),
    refetchInterval: logging ? trailInterval : false,
  })
}

/** One day's log files, newest first; read again every 30 seconds while the trail is logging. */
export function useLogFiles(
  where: RegionParams,
  bucket: string,
  folders: string[],
  logging: boolean,
) {
  return useQuery({
    queryKey: cloudTrailKeys.logFiles(where, bucket, folders),
    queryFn: () => cloudTrail.logFiles(where, bucket, folders),
    enabled: folders.length > 0,
    refetchInterval: logging ? trailInterval : false,
  })
}

/** A log file's records; a log file never changes once written. */
export function useLogFile(where: RegionParams, bucket: string, key: string) {
  return useQuery({
    queryKey: cloudTrailKeys.logFile(where, bucket, key),
    queryFn: () => cloudTrail.readLogFile(where, bucket, key),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/** Creates a trail; with allowDelivery it also changes the bucket's policy. */
export function useCreateTrail(where: RegionParams) {
  return useChange(
    (trail: NewTrail) => cloudTrail.createTrail(where, trail),
    cloudTrailKeys.all(where),
  )
}

/** Changes a trail's settings; with allowDelivery it also changes the new bucket's policy. */
export function useUpdateTrail(where: RegionParams) {
  return useChange(
    ({
      input,
      allowDelivery,
    }: {
      input: Jsonified<CloudTrail.UpdateTrailRequest>
      allowDelivery?: { bucket: string; keyPrefix: string }
    }) => cloudTrail.updateTrail(where, input, allowDelivery),
    cloudTrailKeys.all(where),
  )
}

export function useSetTrailLogging(where: RegionParams) {
  return useChange(
    ({ name, logging }: { name: string; logging: boolean }) =>
      cloudTrail.setLogging(where, name, logging),
    cloudTrailKeys.all(where),
  )
}

export function useDeleteTrail(where: RegionParams) {
  return useChange((name: string) => cloudTrail.deleteTrail(where, name), cloudTrailKeys.all(where))
}

export function usePutEventSelectors(where: RegionParams, name: string) {
  return useChange(
    (
      selectors:
        | { basic: Jsonified<CloudTrail.EventSelector>[] }
        | { advanced: Jsonified<CloudTrail.AdvancedEventSelector>[] },
    ) => cloudTrail.putEventSelectors(where, name, selectors),
    cloudTrailKeys.all(where),
  )
}

export function useAddTrailTag(where: RegionParams, arn: string) {
  return useChange((tag: TrailTag) => cloudTrail.addTag(where, arn, tag), cloudTrailKeys.all(where))
}

export function useRemoveTrailTag(where: RegionParams, arn: string) {
  return useChange(
    (key: string) => cloudTrail.removeTag(where, arn, key),
    cloudTrailKeys.all(where),
  )
}

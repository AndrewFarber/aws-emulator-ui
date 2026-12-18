// CloudTrail: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  type CloudTrailLookup,
  type CloudTrailPageParam,
  cloudTrail,
  type NewTrail,
  type Trail,
} from "./client"

const cloudTrailKeys = {
  all: (instance: string) => ["cloudtrail", instance] as const,
  events: (instance: string, lookup: CloudTrailLookup) =>
    ["cloudtrail", instance, "events", lookup] as const,
  trails: (instance: string) => ["cloudtrail", instance, "trails"] as const,
  status: (instance: string, name: string) => ["cloudtrail", instance, "status", name] as const,
  logFile: (instance: string, name: string) => ["cloudtrail", instance, "log-file", name] as const,
}

/**
 * The event history that matches lookup, a page at a time; polled, since
 * events keep arriving. The last list stays shown while the next loads.
 */
export function useCloudTrailEvents(instance: string, lookup: CloudTrailLookup) {
  return useInfiniteQuery({
    queryKey: cloudTrailKeys.events(instance, lookup),
    queryFn: ({ pageParam }) => cloudTrail.lookupEvents(instance, lookup, pageParam),
    initialPageParam: {} as CloudTrailPageParam,
    getNextPageParam: (last) => last.next,
    placeholderData: (previous) => previous,
    refetchInterval: 5_000,
  })
}

export function useTrails(instance: string) {
  return useQuery({
    queryKey: cloudTrailKeys.trails(instance),
    queryFn: () => cloudTrail.listTrails(instance),
  })
}

/** A trail's logging and latest delivery; polled, since deliveries keep happening. */
export function useTrailStatus(instance: string, name: string) {
  return useQuery({
    queryKey: cloudTrailKeys.status(instance, name),
    queryFn: () => cloudTrail.trailStatus(instance, name),
    refetchInterval: 5_000,
  })
}

/** The key of the newest log file a trail wrote to its bucket; polled like its status. */
export function useTrailLatestLogFile(instance: string, trail: Trail) {
  return useQuery({
    queryKey: cloudTrailKeys.logFile(instance, trail.name),
    queryFn: () => cloudTrail.latestLogFile(instance, trail),
    refetchInterval: 5_000,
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

export function useSetTrailLogging(instance: string) {
  return useCloudTrailMutation(instance, ({ name, logging }: { name: string; logging: boolean }) =>
    cloudTrail.setLogging(instance, name, logging),
  )
}

export function useDeleteTrail(instance: string) {
  return useCloudTrailMutation(instance, (name: string) => cloudTrail.deleteTrail(instance, name))
}

// X-Ray: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Jsonified, XRay } from "../sdk"
import {
  type GroupInput,
  type Pair,
  type TraceDestinationName,
  type TraceQuery,
  xray,
} from "./client"

const xrayKeys = {
  all: (instance: string) => ["xray", instance] as const,
  traces: (instance: string, query: TraceQuery) => ["xray", instance, "traces", query] as const,
  trace: (instance: string, id: string) => ["xray", instance, "trace", id] as const,
  graph: (instance: string, id: string) => ["xray", instance, "graph", id] as const,
  serviceGraph: (instance: string, query: Omit<TraceQuery, "filter">, group?: string) =>
    ["xray", instance, "service-graph", query, group ?? ""] as const,
  destination: (instance: string) => ["xray", instance, "destination"] as const,
  groups: (instance: string) => ["xray", instance, "groups"] as const,
  rules: (instance: string) => ["xray", instance, "sampling-rules"] as const,
  statistics: (instance: string) => ["xray", instance, "sampling-statistics"] as const,
  tags: (instance: string, arn: string) => ["xray", instance, "tags", arn] as const,
}

/**
 * The traces a query covers; polled, since traces keep arriving, unless
 * paused. The last list stays shown while the next loads.
 */
export function useTraceSummaries(instance: string, query: TraceQuery, paused = false) {
  return useQuery({
    queryKey: xrayKeys.traces(instance, query),
    queryFn: () => xray.listTraceSummaries(instance, query),
    placeholderData: (previous) => previous,
    refetchInterval: paused ? false : 5_000,
  })
}

export function useTrace(instance: string, id: string) {
  return useQuery({
    queryKey: xrayKeys.trace(instance, id),
    queryFn: () => xray.getTrace(instance, id),
  })
}

export function useTraceGraph(instance: string, id: string) {
  return useQuery({
    queryKey: xrayKeys.graph(instance, id),
    queryFn: () => xray.getTraceGraph(instance, id),
  })
}

/**
 * Every service across a time range's traces (a group's, when group names
 * one); read only while enabled, then polled with the list unless paused.
 */
export function useServiceGraph(
  instance: string,
  query: Omit<TraceQuery, "filter">,
  group: string | undefined,
  options: { enabled: boolean; paused: boolean },
) {
  return useQuery({
    queryKey: xrayKeys.serviceGraph(instance, query, group),
    queryFn: () => xray.getServiceGraph(instance, query, group),
    placeholderData: (previous) => previous,
    enabled: options.enabled,
    refetchInterval: options.paused ? false : 5_000,
  })
}

/** Where segments go; polled while a change is still PENDING. */
export function useTraceDestination(instance: string) {
  return useQuery({
    queryKey: xrayKeys.destination(instance),
    queryFn: () => xray.getDestination(instance),
    refetchInterval: (q) => (q.state.data?.status === "PENDING" ? 2_000 : false),
  })
}

export function useUpdateTraceDestination(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (destination: TraceDestinationName) =>
      xray.updateDestination(instance, destination),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.destination(instance) }),
  })
}

/** Sends segment documents; every X-Ray view of the instance refreshes after. */
export function usePutTraceSegments(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (documents: string[]) => xray.putTraceSegments(instance, documents),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.all(instance) }),
  })
}

/** Sends segment documents and returns the rejected ones, without throwing for them. */
export function usePutTraceDocuments(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (documents: string[]) => xray.putTraceDocuments(instance, documents),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.all(instance) }),
  })
}

/**
 * How many traces of the last rangeMs milliseconds a filter expression
 * matches: "Try it" before saving a group. Reads only; nothing to refresh.
 */
export function useCountMatching(instance: string) {
  return useMutation({
    mutationFn: async ({ filter, rangeMs }: { filter: string; rangeMs: number }) => {
      const traces = await xray.listTraceSummaries(instance, { filter, rangeMs })
      return traces.length
    },
  })
}

export function useXRayGroups(instance: string) {
  return useQuery({
    queryKey: xrayKeys.groups(instance),
    queryFn: () => xray.listGroups(instance),
  })
}

export function useCreateXRayGroup(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { name: string; input: GroupInput; tags: Pair[] }) =>
      xray.createGroup(instance, v.name, v.input, v.tags),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.groups(instance) }),
  })
}

/** Saves a group's filter expression and insights, then its changed tags. */
export function useUpdateXRayGroup(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { arn: string; input: GroupInput; set: Pair[]; remove: string[] }) => {
      await xray.updateGroup(instance, v.arn, v.input)
      await xray.changeTags(instance, v.arn, v.set, v.remove)
    },
    onSettled: (_data, _error, v) => {
      qc.invalidateQueries({ queryKey: xrayKeys.groups(instance) })
      qc.invalidateQueries({ queryKey: xrayKeys.tags(instance, v.arn) })
    },
  })
}

export function useDeleteXRayGroup(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => xray.deleteGroup(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.groups(instance) }),
  })
}

export function useSamplingRules(instance: string) {
  return useQuery({
    queryKey: xrayKeys.rules(instance),
    queryFn: () => xray.listSamplingRules(instance),
  })
}

/** What each rule matched and sampled; polled, since SDKs report every 10 seconds. */
export function useSamplingStatistics(instance: string) {
  return useQuery({
    queryKey: xrayKeys.statistics(instance),
    queryFn: () => xray.getSamplingStatistics(instance),
    refetchInterval: 10_000,
  })
}

export function useCreateSamplingRule(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { rule: Jsonified<XRay.SamplingRule>; tags: Pair[] }) =>
      xray.createSamplingRule(instance, v.rule, v.tags),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.rules(instance) }),
  })
}

/** Saves a rule's fields, then its changed tags. */
export function useUpdateSamplingRule(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: {
      arn: string
      update: Jsonified<XRay.SamplingRuleUpdate>
      set: Pair[]
      remove: string[]
    }) => {
      await xray.updateSamplingRule(instance, v.update)
      await xray.changeTags(instance, v.arn, v.set, v.remove)
    },
    onSettled: (_data, _error, v) => {
      qc.invalidateQueries({ queryKey: xrayKeys.rules(instance) })
      qc.invalidateQueries({ queryKey: xrayKeys.tags(instance, v.arn) })
    },
  })
}

export function useDeleteSamplingRule(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arn: string) => xray.deleteSamplingRule(instance, arn),
    onSettled: () => qc.invalidateQueries({ queryKey: xrayKeys.rules(instance) }),
  })
}

/** A group's or a sampling rule's tags; read only while enabled (its dialog is open). */
export function useXRayTags(instance: string, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: xrayKeys.tags(instance, arn),
    queryFn: () => xray.listTags(instance, arn),
    enabled,
  })
}

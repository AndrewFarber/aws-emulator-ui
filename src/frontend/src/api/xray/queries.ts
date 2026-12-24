// X-Ray: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import type { Jsonified, XRay } from "../sdk"
import {
  type GroupInput,
  type Pair,
  type TraceDestinationName,
  type TraceQuery,
  xray,
} from "./client"

const xrayKeys = {
  all: (where: RegionParams) => ["xray", where] as const,
  traces: (where: RegionParams, query: TraceQuery) => ["xray", where, "traces", query] as const,
  trace: (where: RegionParams, id: string) => ["xray", where, "trace", id] as const,
  graph: (where: RegionParams, id: string) => ["xray", where, "graph", id] as const,
  serviceGraph: (where: RegionParams, query: Omit<TraceQuery, "filter">, group?: string) =>
    ["xray", where, "service-graph", query, group ?? ""] as const,
  destination: (where: RegionParams) => ["xray", where, "destination"] as const,
  groups: (where: RegionParams) => ["xray", where, "groups"] as const,
  rules: (where: RegionParams) => ["xray", where, "sampling-rules"] as const,
  statistics: (where: RegionParams) => ["xray", where, "sampling-statistics"] as const,
  tags: (where: RegionParams, arn: string) => ["xray", where, "tags", arn] as const,
}

/**
 * The traces a query covers; polled, since traces keep arriving, unless
 * paused. The last list stays shown while the next loads.
 */
export function useTraceSummaries(where: RegionParams, query: TraceQuery, paused = false) {
  return useQuery({
    queryKey: xrayKeys.traces(where, query),
    queryFn: () => xray.listTraceSummaries(where, query),
    placeholderData: (previous) => previous,
    refetchInterval: paused ? false : 5_000,
  })
}

export function useTrace(where: RegionParams, id: string) {
  return useQuery({
    queryKey: xrayKeys.trace(where, id),
    queryFn: () => xray.getTrace(where, id),
  })
}

export function useTraceGraph(where: RegionParams, id: string) {
  return useQuery({
    queryKey: xrayKeys.graph(where, id),
    queryFn: () => xray.getTraceGraph(where, id),
  })
}

/**
 * Every service across a time range's traces (a group's, when group names
 * one); read only while enabled, then polled with the list unless paused.
 */
export function useServiceGraph(
  where: RegionParams,
  query: Omit<TraceQuery, "filter">,
  group: string | undefined,
  options: { enabled: boolean; paused: boolean },
) {
  return useQuery({
    queryKey: xrayKeys.serviceGraph(where, query, group),
    queryFn: () => xray.getServiceGraph(where, query, group),
    placeholderData: (previous) => previous,
    enabled: options.enabled,
    refetchInterval: options.paused ? false : 5_000,
  })
}

/** Where segments go; polled while a change is still PENDING. */
export function useTraceDestination(where: RegionParams) {
  return useQuery({
    queryKey: xrayKeys.destination(where),
    queryFn: () => xray.getDestination(where),
    refetchInterval: (q) => (q.state.data?.status === "PENDING" ? 2_000 : false),
  })
}

export function useUpdateTraceDestination(where: RegionParams) {
  return useChange(
    (destination: TraceDestinationName) => xray.updateDestination(where, destination),
    xrayKeys.destination(where),
  )
}

/** Sends segment documents; every X-Ray page of the instance refreshes after. */
export function usePutTraceSegments(where: RegionParams) {
  return useChange(
    (documents: string[]) => xray.putTraceSegments(where, documents),
    xrayKeys.all(where),
  )
}

/** Sends segment documents and returns the rejected ones, without throwing for them. */
export function usePutTraceDocuments(where: RegionParams) {
  return useChange(
    (documents: string[]) => xray.putTraceDocuments(where, documents),
    xrayKeys.all(where),
  )
}

/**
 * How many traces of the last rangeMs milliseconds a filter expression
 * matches: "Try it" before saving a group. Reads only; nothing to refresh.
 */
export function useCountMatching(where: RegionParams) {
  return useMutation({
    mutationFn: async ({ filter, rangeMs }: { filter: string; rangeMs: number }) => {
      const traces = await xray.listTraceSummaries(where, { filter, rangeMs })
      return traces.length
    },
  })
}

export function useXRayGroups(where: RegionParams) {
  return useQuery({
    queryKey: xrayKeys.groups(where),
    queryFn: () => xray.listGroups(where),
  })
}

export function useCreateXRayGroup(where: RegionParams) {
  return useChange(
    (v: { name: string; input: GroupInput; tags: Pair[] }) =>
      xray.createGroup(where, v.name, v.input, v.tags),
    xrayKeys.groups(where),
  )
}

/** Saves a group's filter expression and insights, then its changed tags. */
export function useUpdateXRayGroup(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { arn: string; input: GroupInput; set: Pair[]; remove: string[] }) => {
      await xray.updateGroup(where, v.arn, v.input)
      await xray.changeTags(where, v.arn, v.set, v.remove)
    },
    onSettled: (_data, _error, v) => {
      qc.invalidateQueries({ queryKey: xrayKeys.groups(where) })
      qc.invalidateQueries({ queryKey: xrayKeys.tags(where, v.arn) })
    },
  })
}

export function useDeleteXRayGroup(where: RegionParams) {
  return useChange((arn: string) => xray.deleteGroup(where, arn), xrayKeys.groups(where))
}

export function useSamplingRules(where: RegionParams) {
  return useQuery({
    queryKey: xrayKeys.rules(where),
    queryFn: () => xray.listSamplingRules(where),
  })
}

/** What each rule matched and sampled; polled, since SDKs report every 10 seconds. */
export function useSamplingStatistics(where: RegionParams) {
  return useQuery({
    queryKey: xrayKeys.statistics(where),
    queryFn: () => xray.getSamplingStatistics(where),
    refetchInterval: 10_000,
  })
}

export function useCreateSamplingRule(where: RegionParams) {
  return useChange(
    (v: { rule: Jsonified<XRay.SamplingRule>; tags: Pair[] }) =>
      xray.createSamplingRule(where, v.rule, v.tags),
    xrayKeys.rules(where),
  )
}

/** Saves a rule's fields, then its changed tags. */
export function useUpdateSamplingRule(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: {
      arn: string
      update: Jsonified<XRay.SamplingRuleUpdate>
      set: Pair[]
      remove: string[]
    }) => {
      await xray.updateSamplingRule(where, v.update)
      await xray.changeTags(where, v.arn, v.set, v.remove)
    },
    onSettled: (_data, _error, v) => {
      qc.invalidateQueries({ queryKey: xrayKeys.rules(where) })
      qc.invalidateQueries({ queryKey: xrayKeys.tags(where, v.arn) })
    },
  })
}

export function useDeleteSamplingRule(where: RegionParams) {
  return useChange((arn: string) => xray.deleteSamplingRule(where, arn), xrayKeys.rules(where))
}

/** A group's or a sampling rule's tags; read only while enabled (its dialog is open). */
export function useXRayTags(where: RegionParams, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: xrayKeys.tags(where, arn),
    queryFn: () => xray.listTags(where, arn),
    enabled,
  })
}

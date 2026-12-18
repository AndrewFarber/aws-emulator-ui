// X-Ray: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { xray } from "./client"

const xrayKeys = {
  all: (instance: string) => ["xray", instance] as const,
  traces: (instance: string, rangeMs: number, filter: string) =>
    ["xray", instance, "traces", rangeMs, filter] as const,
  trace: (instance: string, id: string) => ["xray", instance, "trace", id] as const,
  graph: (instance: string, id: string) => ["xray", instance, "graph", id] as const,
  destination: (instance: string) => ["xray", instance, "destination"] as const,
}

/**
 * The traces of the last rangeMs milliseconds that match filter; polled, since
 * traces keep arriving. The last list stays shown while the next loads.
 */
export function useTraceSummaries(instance: string, rangeMs: number, filter: string) {
  return useQuery({
    queryKey: xrayKeys.traces(instance, rangeMs, filter),
    queryFn: () => xray.listTraceSummaries(instance, rangeMs, filter),
    placeholderData: (previous) => previous,
    refetchInterval: 5_000,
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

export function useTraceDestination(instance: string) {
  return useQuery({
    queryKey: xrayKeys.destination(instance),
    queryFn: () => xray.getDestination(instance),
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

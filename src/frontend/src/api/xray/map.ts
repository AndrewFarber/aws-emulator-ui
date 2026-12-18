// X-Ray: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, XRay } from "../sdk"
import type { TraceSegment, TraceService, TraceServiceEdge, TraceSummary } from "./client"

/** One entry of GetTraceSummaries; a member X-Ray leaves out stays undefined. */
export function traceSummary(t: Jsonified<XRay.TraceSummary>): TraceSummary {
  return {
    id: t.Id ?? "",
    start: t.StartTime ?? undefined,
    duration: t.Duration ?? undefined,
    responseTime: t.ResponseTime ?? undefined,
    method: t.Http?.HttpMethod ?? undefined,
    url: t.Http?.HttpURL ?? undefined,
    status: t.Http?.HttpStatus ?? undefined,
    hasError: t.HasError ?? false,
    hasFault: t.HasFault ?? false,
    hasThrottle: t.HasThrottle ?? false,
  }
}

/** When a trace started, in milliseconds since the epoch; 0 when unknown. */
export function startMillis(trace: TraceSummary): number {
  return trace.start ? Date.parse(trace.start) : 0
}

/** One segment of BatchGetTraces; a missing document is an empty one. */
export function traceSegment(s: Jsonified<XRay.Segment>): TraceSegment {
  return { id: s.Id ?? "", document: s.Document ?? "{}" }
}

/** One service of GetTraceGraph, with its calls to other services. */
export function traceService(s: Jsonified<XRay.Service>): TraceService {
  return {
    referenceId: s.ReferenceId ?? -1,
    name: s.Name ?? "",
    type: s.Type ?? undefined,
    root: s.Root ?? false,
    requests: s.SummaryStatistics?.TotalCount ?? 0,
    errors: s.SummaryStatistics?.ErrorStatistics?.TotalCount ?? 0,
    faults: s.SummaryStatistics?.FaultStatistics?.TotalCount ?? 0,
    edges: (s.Edges ?? []).map(toTraceServiceEdge),
  }
}

/** A call to another service, with its average response time. */
export function toTraceServiceEdge(edge: Jsonified<XRay.Edge>): TraceServiceEdge {
  const calls = edge.SummaryStatistics?.TotalCount ?? 0
  const totalSeconds = edge.SummaryStatistics?.TotalResponseTime ?? 0
  return {
    to: edge.ReferenceId ?? -1,
    calls,
    averageSeconds: calls > 0 ? totalSeconds / calls : undefined,
  }
}

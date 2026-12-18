// X-Ray: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, XRay } from "../sdk"
import type {
  RejectedSegment,
  SamplingStatistics,
  TraceAnnotation,
  TraceSegment,
  TraceService,
  TraceServiceEdge,
  TraceSummary,
  XRayGroup,
  XRaySamplingRule,
} from "./client"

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
    partial: t.IsPartial ?? false,
    users: (t.Users ?? []).map((u) => u.UserName ?? "").filter((name) => name !== ""),
    services: serviceNames(t.ServiceIds ?? []),
    annotations: traceAnnotations(t.Annotations ?? {}),
  }
}

/** The names of the services a trace passed through, each once, in X-Ray's order. */
function serviceNames(ids: Jsonified<XRay.ServiceId>[]): string[] {
  const names = ids.map((id) => id.Name ?? "").filter((name) => name !== "")
  return [...new Set(names)]
}

/** A trace's annotations, one per key and value, sorted by key. */
function traceAnnotations(
  annotations: Record<string, Jsonified<XRay.ValueWithServiceIds>[]>,
): TraceAnnotation[] {
  const result: TraceAnnotation[] = []
  for (const key of Object.keys(annotations).sort()) {
    for (const entry of annotations[key] ?? []) {
      const value = annotationValue(entry.AnnotationValue)
      if (value !== undefined) result.push({ key, value })
    }
  }
  return result
}

/** An annotation's value: whichever of its number, boolean or string X-Ray set. */
export function annotationValue(
  value: Jsonified<XRay.AnnotationValue> | undefined,
): string | number | boolean | undefined {
  if (!value) return undefined
  if (value.NumberValue !== undefined && value.NumberValue !== null) return value.NumberValue
  if (value.BooleanValue !== undefined && value.BooleanValue !== null) return value.BooleanValue
  if (value.StringValue !== undefined && value.StringValue !== null) return value.StringValue
  return undefined
}

/** When a trace started, in milliseconds since the epoch; 0 when unknown. */
export function startMillis(trace: TraceSummary): number {
  return trace.start ? Date.parse(trace.start) : 0
}

/** One segment of BatchGetTraces; a missing document is an empty one. */
export function traceSegment(s: Jsonified<XRay.Segment>): TraceSegment {
  return { id: s.Id ?? "", document: s.Document ?? "{}" }
}

/** One service of GetTraceGraph or GetServiceGraph, with its calls to other services. */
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

/** A segment PutTraceSegments rejected, with X-Ray's reason. */
export function rejectedSegment(r: Jsonified<XRay.UnprocessedTraceSegment>): RejectedSegment {
  return { id: r.Id ?? "", code: r.ErrorCode ?? "Rejected", message: r.Message ?? "" }
}

/** One group of GetGroups; insights and notifications are off unless X-Ray says on. */
export function xrayGroup(g: Jsonified<XRay.GroupSummary>): XRayGroup {
  return {
    name: g.GroupName ?? "",
    arn: g.GroupARN ?? "",
    filterExpression: g.FilterExpression ?? "",
    insights: g.InsightsConfiguration?.InsightsEnabled ?? false,
    notifications: g.InsightsConfiguration?.NotificationsEnabled ?? false,
  }
}

/** One rule of GetSamplingRules; a missing rule is an empty one. */
export function xraySamplingRule(record: Jsonified<XRay.SamplingRuleRecord>): XRaySamplingRule {
  const rule = record.SamplingRule
  return {
    name: rule?.RuleName ?? "",
    arn: rule?.RuleARN ?? "",
    priority: rule?.Priority ?? 0,
    reservoir: rule?.ReservoirSize ?? 0,
    rate: rule?.FixedRate ?? 0,
    serviceName: rule?.ServiceName ?? "*",
    serviceType: rule?.ServiceType ?? "*",
    host: rule?.Host ?? "*",
    method: rule?.HTTPMethod ?? "*",
    urlPath: rule?.URLPath ?? "*",
    resourceArn: rule?.ResourceARN ?? "*",
    attributes: Object.entries(rule?.Attributes ?? {}).map(([key, value]) => ({
      key,
      value: value ?? "",
    })),
    modified: record.ModifiedAt ?? record.CreatedAt ?? undefined,
  }
}

/** Rules in the order X-Ray evaluates them: ascending priority, then by name. */
export function byPriority(a: XRaySamplingRule, b: XRaySamplingRule): number {
  return a.priority - b.priority || a.name.localeCompare(b.name)
}

/**
 * What each rule matched, sampled and borrowed, by rule name, from
 * GetSamplingStatisticSummaries. A rule listed more than once adds up.
 */
export function samplingStatistics(
  summaries: Jsonified<XRay.SamplingStatisticSummary>[],
): Map<string, SamplingStatistics> {
  const byRule = new Map<string, SamplingStatistics>()
  for (const s of summaries) {
    const name = s.RuleName ?? ""
    const sum = byRule.get(name) ?? { matched: 0, sampled: 0, borrowed: 0 }
    byRule.set(name, {
      matched: sum.matched + (s.RequestCount ?? 0),
      sampled: sum.sampled + (s.SampledCount ?? 0),
      borrowed: sum.borrowed + (s.BorrowCount ?? 0),
    })
  }
  return byRule
}

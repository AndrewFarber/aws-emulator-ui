// X-Ray: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { Pair } from "@/components/pairs"
import { sdkCall } from "../client"
import type { Jsonified, XRay } from "../sdk"
import {
  byPriority,
  rejectedSegment,
  samplingStatistics,
  startMillis,
  traceSegment,
  traceService,
  traceSummary,
  xrayGroup,
  xraySamplingRule,
} from "./map"

/** One annotation of a trace: a key and one of its values. */
export type TraceAnnotation = { key: string; value: string | number | boolean }

/** One trace in a list of traces. Times are ISO strings; durations are in seconds. */
export type TraceSummary = {
  id: string
  start?: string
  duration?: number
  responseTime?: number
  method?: string
  url?: string
  status?: number
  hasError: boolean
  hasFault: boolean
  hasThrottle: boolean
  /** Some of its segments are still in progress, or haven't arrived. */
  partial: boolean
  users: string[]
  /** The names of the services it passed through. */
  services: string[]
  annotations: TraceAnnotation[]
}

/** One segment document of a trace, as X-Ray stores it: JSON text. */
export type TraceSegment = { id: string; document: string }

/** A whole trace: every segment X-Ray has for it. */
export type Trace = { id: string; duration?: number; segments: TraceSegment[] }

/** A call from one service of a service map to another. */
export type TraceServiceEdge = {
  /** The called service's reference ID. */
  to: number
  calls: number
  /** The average response time in seconds; undefined with no calls. */
  averageSeconds?: number
}

/** One service of a service map: one trace's, or every trace's in a time range. */
export type TraceService = {
  referenceId: number
  name: string
  type?: string
  root: boolean
  requests: number
  errors: number
  faults: number
  edges: TraceServiceEdge[]
}

/** The destinations a person can pick for segments. */
export type TraceDestinationName = "XRay" | "CloudWatchLogs"

/** Where X-Ray sends the segments it receives, and whether that's in effect yet. */
export type TraceDestination = { destination: string; status: string }

/** A segment document X-Ray didn't take, with its reason. */
export type RejectedSegment = { id: string; code: string; message: string }

/** Which traces a list covers: how far back, from when at the earliest, and its filter. */
export type TraceQuery = {
  rangeMs: number
  /** Hide traces that started before this, in epoch milliseconds. */
  since?: number
  /** A filter expression; "" for every trace. */
  filter: string
}

/** A group: a name and a filter expression, which X-Ray applies to traces as they arrive. */
export type XRayGroup = {
  name: string
  arn: string
  /** "" for none: the Default group has none. */
  filterExpression: string
  insights: boolean
  notifications: boolean
}

/** A key and its value: one tag (components/pairs.ts). */
export type { Pair }

/** What a new group or a group's edit holds. */
export type GroupInput = {
  filterExpression: string
  insights: boolean
  notifications: boolean
}

/** A sampling rule. Its rate is X-Ray's: a fraction from 0 to 1. */
export type XRaySamplingRule = {
  name: string
  arn: string
  priority: number
  reservoir: number
  rate: number
  serviceName: string
  serviceType: string
  host: string
  method: string
  urlPath: string
  resourceArn: string
  attributes: Pair[]
  /** When it last changed, as an ISO string. */
  modified?: string
}

/** What one sampling rule matched and sampled recently. */
export type SamplingStatistics = { matched: number; sampled: number; borrowed: number }

/** The start and end of a trace query, as ISO strings. */
function timeRange(query: TraceQuery): { StartTime: string; EndTime: string } {
  const now = Date.now()
  const start = Math.max(now - query.rangeMs, query.since ?? 0)
  return { StartTime: new Date(start).toISOString(), EndTime: new Date(now).toISOString() }
}

export const xray = {
  /** Every trace the query covers, newest first. */
  listTraceSummaries: async (instance: string, query: TraceQuery): Promise<TraceSummary[]> => {
    const summaries: TraceSummary[] = []
    const range = timeRange(query)
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.GetTraceSummariesRequest, XRay.GetTraceSummariesResult>(
        instance,
        "xray",
        "GetTraceSummaries",
        {
          ...range,
          ...(query.filter ? { FilterExpression: query.filter } : {}),
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const t of output.TraceSummaries ?? []) {
        summaries.push(traceSummary(t))
      }
      token = output.NextToken ?? undefined
    } while (token)
    // Compare as dates: X-Ray writes fractions of a second only when there are some.
    return summaries.sort((a, b) => startMillis(b) - startMillis(a))
  },

  /** One trace with all its segments, by ID. */
  getTrace: async (instance: string, id: string): Promise<Trace> => {
    const segments: TraceSegment[] = []
    let duration: number | undefined
    let found = false
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.BatchGetTracesRequest, XRay.BatchGetTracesResult>(
        instance,
        "xray",
        "BatchGetTraces",
        {
          TraceIds: [id],
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const t of output.Traces ?? []) {
        found = true
        duration = t.Duration ?? duration
        for (const s of t.Segments ?? []) {
          segments.push(traceSegment(s))
        }
      }
      token = output.NextToken ?? undefined
    } while (token)
    if (!found) {
      throw new Error(`Trace ${id} doesn't exist, or is older than X-Ray keeps traces`)
    }
    return { id, duration, segments }
  },

  /** The services one trace passed through, and the calls between them. */
  getTraceGraph: async (instance: string, id: string): Promise<TraceService[]> => {
    const services: TraceService[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.GetTraceGraphRequest, XRay.GetTraceGraphResult>(
        instance,
        "xray",
        "GetTraceGraph",
        {
          TraceIds: [id],
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const s of output.Services ?? []) {
        services.push(traceService(s))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return services
  },

  /**
   * Every service across the traces of a time range, and the calls between
   * them; only a group's traces when group names one.
   */
  getServiceGraph: async (
    instance: string,
    query: Omit<TraceQuery, "filter">,
    group: string | undefined,
  ): Promise<TraceService[]> => {
    const services: TraceService[] = []
    const range = timeRange({ ...query, filter: "" })
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.GetServiceGraphRequest, XRay.GetServiceGraphResult>(
        instance,
        "xray",
        "GetServiceGraph",
        {
          ...range,
          ...(group ? { GroupName: group } : {}),
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const s of output.Services ?? []) {
        services.push(traceService(s))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return services
  },

  /**
   * Sends segment documents (JSON text) and returns the ones X-Ray rejected:
   * it accepts the call even when it rejects a segment.
   */
  putTraceDocuments: async (instance: string, documents: string[]): Promise<RejectedSegment[]> => {
    const output = await sdkCall<XRay.PutTraceSegmentsRequest, XRay.PutTraceSegmentsResult>(
      instance,
      "xray",
      "PutTraceSegments",
      { TraceSegmentDocuments: documents },
    )
    return (output.UnprocessedTraceSegments ?? []).map(rejectedSegment)
  },

  /** Sends segment documents; a rejected one is thrown as an error. */
  putTraceSegments: async (instance: string, documents: string[]) => {
    const rejected = await xray.putTraceDocuments(instance, documents)
    if (rejected.length > 0) {
      const reasons = rejected.map((r) => `${r.code}: ${r.message}`)
      throw new Error(`X-Ray rejected the segment. ${reasons.join("; ")}`)
    }
  },

  /** Where X-Ray sends the segments it receives. */
  getDestination: async (instance: string): Promise<TraceDestination> => {
    const output = await sdkCall<
      XRay.GetTraceSegmentDestinationRequest,
      XRay.GetTraceSegmentDestinationResult
    >(instance, "xray", "GetTraceSegmentDestination", {})
    return { destination: output.Destination ?? "", status: output.Status ?? "" }
  },

  /** Sends later segments to X-Ray, or to CloudWatch Logs' aws/spans log group. */
  updateDestination: async (
    instance: string,
    destination: TraceDestinationName,
  ): Promise<TraceDestination> => {
    const output = await sdkCall<
      XRay.UpdateTraceSegmentDestinationRequest,
      XRay.UpdateTraceSegmentDestinationResult
    >(instance, "xray", "UpdateTraceSegmentDestination", { Destination: destination })
    return { destination: output.Destination ?? "", status: output.Status ?? "" }
  },

  /** Every group, by name. */
  listGroups: async (instance: string): Promise<XRayGroup[]> => {
    const groups: XRayGroup[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.GetGroupsRequest, XRay.GetGroupsResult>(
        instance,
        "xray",
        "GetGroups",
        token ? { NextToken: token } : {},
      )
      for (const g of output.Groups ?? []) {
        groups.push(xrayGroup(g))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  createGroup: async (instance: string, name: string, input: GroupInput, tags: Pair[]) => {
    await sdkCall<XRay.CreateGroupRequest, XRay.CreateGroupResult>(
      instance,
      "xray",
      "CreateGroup",
      {
        GroupName: name,
        ...(input.filterExpression ? { FilterExpression: input.filterExpression } : {}),
        InsightsConfiguration: {
          InsightsEnabled: input.insights,
          NotificationsEnabled: input.notifications,
        },
        ...(tags.length > 0 ? { Tags: tags.map((t) => ({ Key: t.key, Value: t.value })) } : {}),
      },
    )
  },

  /** Changes a group's filter expression and insights; its name can't change. */
  updateGroup: async (instance: string, arn: string, input: GroupInput) => {
    await sdkCall<XRay.UpdateGroupRequest, XRay.UpdateGroupResult>(
      instance,
      "xray",
      "UpdateGroup",
      {
        GroupARN: arn,
        FilterExpression: input.filterExpression,
        InsightsConfiguration: {
          InsightsEnabled: input.insights,
          NotificationsEnabled: input.notifications,
        },
      },
    )
  },

  deleteGroup: async (instance: string, arn: string) => {
    await sdkCall<XRay.DeleteGroupRequest, XRay.DeleteGroupResult>(
      instance,
      "xray",
      "DeleteGroup",
      { GroupARN: arn },
    )
  },

  /** Every sampling rule, in the order X-Ray evaluates them. */
  listSamplingRules: async (instance: string): Promise<XRaySamplingRule[]> => {
    const rules: XRaySamplingRule[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.GetSamplingRulesRequest, XRay.GetSamplingRulesResult>(
        instance,
        "xray",
        "GetSamplingRules",
        token ? { NextToken: token } : {},
      )
      for (const r of output.SamplingRuleRecords ?? []) {
        rules.push(xraySamplingRule(r))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return rules.sort(byPriority)
  },

  createSamplingRule: async (
    instance: string,
    rule: Jsonified<XRay.SamplingRule>,
    tags: Pair[],
  ) => {
    await sdkCall<XRay.CreateSamplingRuleRequest, XRay.CreateSamplingRuleResult>(
      instance,
      "xray",
      "CreateSamplingRule",
      {
        SamplingRule: rule,
        ...(tags.length > 0 ? { Tags: tags.map((t) => ({ Key: t.key, Value: t.value })) } : {}),
      },
    )
  },

  updateSamplingRule: async (instance: string, update: Jsonified<XRay.SamplingRuleUpdate>) => {
    await sdkCall<XRay.UpdateSamplingRuleRequest, XRay.UpdateSamplingRuleResult>(
      instance,
      "xray",
      "UpdateSamplingRule",
      { SamplingRuleUpdate: update },
    )
  },

  deleteSamplingRule: async (instance: string, arn: string) => {
    await sdkCall<XRay.DeleteSamplingRuleRequest, XRay.DeleteSamplingRuleResult>(
      instance,
      "xray",
      "DeleteSamplingRule",
      { RuleARN: arn },
    )
  },

  /** What each sampling rule matched, sampled and borrowed recently, by rule name. */
  getSamplingStatistics: async (instance: string): Promise<Map<string, SamplingStatistics>> => {
    const summaries: Jsonified<XRay.SamplingStatisticSummary>[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        XRay.GetSamplingStatisticSummariesRequest,
        XRay.GetSamplingStatisticSummariesResult
      >(instance, "xray", "GetSamplingStatisticSummaries", token ? { NextToken: token } : {})
      summaries.push(...(output.SamplingStatisticSummaries ?? []))
      token = output.NextToken ?? undefined
    } while (token)
    return samplingStatistics(summaries)
  },

  /** A group's or a sampling rule's tags, by its ARN. */
  listTags: async (instance: string, arn: string): Promise<Pair[]> => {
    const tags: Pair[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        XRay.ListTagsForResourceRequest,
        XRay.ListTagsForResourceResponse
      >(instance, "xray", "ListTagsForResource", {
        ResourceARN: arn,
        ...(token ? { NextToken: token } : {}),
      })
      for (const t of output.Tags ?? []) {
        tags.push({ key: t.Key ?? "", value: t.Value ?? "" })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return tags
  },

  /** Sets some tags and removes others, on a group or a sampling rule. */
  changeTags: async (instance: string, arn: string, set: Pair[], remove: string[]) => {
    if (remove.length > 0) {
      await sdkCall<XRay.UntagResourceRequest, XRay.UntagResourceResponse>(
        instance,
        "xray",
        "UntagResource",
        { ResourceARN: arn, TagKeys: remove },
      )
    }
    if (set.length > 0) {
      await sdkCall<XRay.TagResourceRequest, XRay.TagResourceResponse>(
        instance,
        "xray",
        "TagResource",
        { ResourceARN: arn, Tags: set.map((t) => ({ Key: t.key, Value: t.value })) },
      )
    }
  },
}

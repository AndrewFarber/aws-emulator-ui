// X-Ray: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { XRay } from "../sdk"
import { startMillis, traceSegment, traceService, traceSummary } from "./map"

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
}

/** One segment document of a trace, as X-Ray stores it: JSON text. */
export type TraceSegment = { id: string; document: string }

/** A whole trace: every segment X-Ray has for it. */
export type Trace = { id: string; duration?: number; segments: TraceSegment[] }

/** A call from one service of a trace's service map to another. */
export type TraceServiceEdge = {
  /** The called service's reference ID. */
  to: number
  calls: number
  /** The average response time in seconds; undefined with no calls. */
  averageSeconds?: number
}

/** One service of a trace's service map. */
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

/** Where X-Ray sends the segments it receives, and whether that's in effect yet. */
export type TraceDestination = { destination: string; status: string }

export const xray = {
  /**
   * Every trace that started in the last rangeMs milliseconds and matches the
   * filter expression ("" for all), newest first.
   */
  listTraceSummaries: async (
    instance: string,
    rangeMs: number,
    filter: string,
  ): Promise<TraceSummary[]> => {
    const now = Date.now()
    const summaries: TraceSummary[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<XRay.GetTraceSummariesRequest, XRay.GetTraceSummariesResult>(
        instance,
        "xray",
        "GetTraceSummaries",
        {
          StartTime: new Date(now - rangeMs).toISOString(),
          EndTime: new Date(now).toISOString(),
          ...(filter ? { FilterExpression: filter } : {}),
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
   * Sends segment documents (JSON text). X-Ray accepts the call even when it
   * rejects a segment, so a rejected one is thrown as an error here.
   */
  putTraceSegments: async (instance: string, documents: string[]) => {
    const output = await sdkCall<XRay.PutTraceSegmentsRequest, XRay.PutTraceSegmentsResult>(
      instance,
      "xray",
      "PutTraceSegments",
      { TraceSegmentDocuments: documents },
    )
    const rejected = output.UnprocessedTraceSegments ?? []
    if (rejected.length > 0) {
      const reasons = rejected.map((r) => `${r.ErrorCode ?? "Rejected"}: ${r.Message ?? ""}`)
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
}

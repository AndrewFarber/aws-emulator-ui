import type { TraceSegment } from "@/api/xray/client"

// Segment documents: building a test one, and reading a trace's into timeline
// rows. The format is X-Ray's:
// https://docs.aws.amazon.com/xray/latest/devguide/xray-api-segmentdocuments.html

/** What the "Send a test trace" dialog asks for. */
export type TestTrace = {
  service: string
  durationMs: number
  method?: string
  url?: string
  status?: number
  error: boolean
  subsegment?: string
}

/** Random lowercase hex digits, two per byte. */
function randomHex(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes))
  return Array.from(values, (b) => b.toString(16).padStart(2, "0")).join("")
}

/** A new trace ID: "1-", the epoch seconds in 8 hex digits, "-", then 24 random hex digits. */
export function newTraceId(nowMs: number): string {
  const seconds = Math.floor(nowMs / 1000)
  return `1-${seconds.toString(16).padStart(8, "0")}-${randomHex(12)}`
}

/** A new segment or subsegment ID: 16 random hex digits. */
function newSegmentId(): string {
  return randomHex(8)
}

/**
 * One segment document for a test trace that ends now. A 5xx status marks it a
 * fault, a 4xx status an error, and 429 a throttle too, as X-Ray's SDKs do.
 */
export function testTraceDocument(
  trace: TestTrace,
  nowMs: number,
): { traceId: string; document: string } {
  const traceId = newTraceId(nowMs)
  const end = nowMs / 1000
  const start = end - trace.durationMs / 1000
  const status = trace.status
  const isClientError = status !== undefined && status >= 400 && status < 500
  const segment: Record<string, unknown> = {
    name: trace.service,
    id: newSegmentId(),
    trace_id: traceId,
    start_time: start,
    end_time: end,
  }
  if (trace.method || trace.url || status !== undefined) {
    segment.http = {
      request: { method: trace.method || undefined, url: trace.url || undefined },
      response: status === undefined ? undefined : { status },
    }
  }
  if (trace.error || isClientError) segment.error = true
  if (status !== undefined && status >= 500) segment.fault = true
  if (status === 429) segment.throttle = true
  if (trace.subsegment) {
    // The subsegment takes the middle of the segment: from 10% to 70% of its time.
    const length = end - start
    segment.subsegments = [
      {
        name: trace.subsegment,
        id: newSegmentId(),
        start_time: start + length * 0.1,
        end_time: start + length * 0.7,
      },
    ]
  }
  return { traceId, document: JSON.stringify(segment) }
}

/** A segment or subsegment as a document writes it: only the fields the timeline reads. */
type SegmentJson = {
  id?: string
  name?: string
  start_time?: number
  end_time?: number
  in_progress?: boolean
  parent_id?: string
  error?: boolean
  fault?: boolean
  throttle?: boolean
  inferred?: boolean
  subsegments?: SegmentJson[]
}

/** One row of a trace's timeline: a segment or subsegment. Times are epoch seconds. */
export type Span = {
  /** Unique within the timeline, since IDs can repeat. */
  key: string
  id: string
  name: string
  /** How deep it sits: 0 for a segment that nothing in the trace called. */
  depth: number
  start?: number
  /** Undefined while it's still in progress. */
  end?: number
  subsegment: boolean
  /** X-Ray made it up for a call to a service that sends no segments of its own. */
  inferred: boolean
  error: boolean
  fault: boolean
  throttle: boolean
  /** Its JSON as the document has it, or the document's text when it isn't JSON. */
  raw: unknown
}

/** A span while the tree is built, before depths are known. */
type SpanNode = Omit<Span, "key" | "depth"> & { parentId?: string; children: SpanNode[] }

function toNode(json: SegmentJson, subsegment: boolean): SpanNode {
  return {
    id: json.id ?? "",
    name: json.name ?? "(no name)",
    start: json.start_time,
    end: json.in_progress ? undefined : json.end_time,
    subsegment,
    inferred: json.inferred ?? false,
    error: json.error ?? false,
    fault: json.fault ?? false,
    throttle: json.throttle ?? false,
    raw: json,
    parentId: json.parent_id,
    children: (json.subsegments ?? []).map((child) => toNode(child, true)),
  }
}

/** A segment's node, or a stand-in when its document isn't JSON. */
function parseSegment(segment: TraceSegment): SpanNode {
  try {
    return toNode(JSON.parse(segment.document) as SegmentJson, false)
  } catch {
    return {
      id: segment.id,
      name: "Unreadable segment document",
      subsegment: false,
      inferred: false,
      error: false,
      fault: false,
      throttle: false,
      raw: segment.document,
      children: [],
    }
  }
}

/** Adds a node and every node under it to byId. */
function index(node: SpanNode, byId: Map<string, SpanNode>) {
  byId.set(node.id, node)
  for (const child of node.children) {
    index(child, byId)
  }
}

function byStart(a: SpanNode, b: SpanNode): number {
  return (a.start ?? 0) - (b.start ?? 0)
}

/**
 * A trace's segments as timeline rows, depth first, earliest first at each
 * depth. A segment whose parent_id names a subsegment elsewhere in the trace
 * (a downstream call) goes under it.
 */
export function traceSpans(segments: TraceSegment[]): Span[] {
  const tops = segments.map(parseSegment)
  const byId = new Map<string, SpanNode>()
  for (const top of tops) {
    index(top, byId)
  }
  const roots: SpanNode[] = []
  for (const top of tops) {
    const parent = top.parentId ? byId.get(top.parentId) : undefined
    if (parent && parent !== top) {
      parent.children.push(top)
    } else {
      roots.push(top)
    }
  }

  const spans: Span[] = []
  const seen = new Set<SpanNode>()
  function visit(node: SpanNode, depth: number) {
    // A parent_id loop would otherwise never end.
    if (seen.has(node)) return
    seen.add(node)
    const { parentId: _parentId, children, ...fields } = node
    spans.push({ ...fields, key: `${spans.length}-${node.id}`, depth })
    for (const child of [...children].sort(byStart)) {
      visit(child, depth + 1)
    }
  }
  for (const root of roots.sort(byStart)) {
    visit(root, 0)
  }
  // Segments whose parent_ids only lead to each other have no root; show them anyway.
  for (const top of tops) {
    visit(top, 0)
  }
  return spans
}

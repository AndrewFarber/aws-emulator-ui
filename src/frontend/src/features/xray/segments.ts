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
  /**
   * A second service the subsegment calls, which sends a segment of its own:
   * an edge between two services on the service map.
   */
  downstream?: string
  /** The user the request was for. */
  user?: string
  /** Annotations on the entry segment, values as typed (see annotationValue). */
  annotations?: { key: string; value: string }[]
  /** An exception to record where the trace is deepest, which marks that span a fault. */
  exception?: string
  /** Leave the entry segment in progress: no end time yet, as a running request sends. */
  inProgress?: boolean
}

/** A preset for the dialog: a trace worth sending to try the console. */
export type TestTracePreset = { value: string; label: string; trace: TestTrace }

/** Traces to start from: one service, two calling each other, a fault, a throttle, one running. */
export const testTracePresets: TestTracePreset[] = [
  {
    value: "one",
    label: "One service",
    trace: {
      service: "checkout",
      durationMs: 250,
      method: "GET",
      url: "https://shop.example/cart",
      status: 200,
      error: false,
      subsegment: "database",
    },
  },
  {
    value: "two",
    label: "Two services, with annotations",
    trace: {
      service: "checkout",
      durationMs: 800,
      method: "POST",
      url: "https://shop.example/cart",
      status: 200,
      error: false,
      subsegment: "payments",
      downstream: "payments",
      user: "alice",
      annotations: [
        { key: "customer", value: "a1" },
        { key: "cart_items", value: "3" },
      ],
    },
  },
  {
    value: "fault",
    label: "A fault with an exception",
    trace: {
      service: "checkout",
      durationMs: 300,
      method: "POST",
      url: "https://shop.example/cart",
      status: 500,
      error: false,
      subsegment: "payments",
      downstream: "payments",
      exception: "Card declined",
    },
  },
  {
    value: "throttle",
    label: "A throttled request (429)",
    trace: {
      service: "checkout",
      durationMs: 100,
      method: "GET",
      url: "https://shop.example/cart",
      status: 429,
      error: false,
    },
  },
  {
    value: "in-progress",
    label: "A request still in progress",
    trace: { service: "worker", durationMs: 500, error: false, inProgress: true },
  },
]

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
 * An annotation's value as typed: true and false are booleans, a number is a
 * number, anything else stays a string. X-Ray keeps the type.
 */
export function annotationValue(text: string): string | number | boolean {
  const trimmed = text.trim()
  if (trimmed === "true") return true
  if (trimmed === "false") return false
  if (trimmed !== "" && Number.isFinite(Number(trimmed))) return Number(trimmed)
  return text
}

/** An exception as X-Ray records it in a segment's cause, with a short stack. */
function cause(message: string) {
  return {
    exceptions: [
      {
        id: newSegmentId(),
        message,
        type: "Error",
        stack: [
          { label: "charge", path: "payments.js", line: 42 },
          { label: "handler", path: "index.js", line: 7 },
        ],
      },
    ],
  }
}

/**
 * The segment documents of a test trace that ends now: the entry segment, and
 * the downstream service's own segment when there is one. A 5xx status marks
 * the entry segment a fault, a 4xx status an error, and 429 a throttle too,
 * as X-Ray's SDKs do.
 */
export function testTraceDocuments(
  trace: TestTrace,
  nowMs: number,
): { traceId: string; documents: string[] } {
  const traceId = newTraceId(nowMs)
  const end = nowMs / 1000
  const start = end - trace.durationMs / 1000
  const length = end - start
  const status = trace.status
  const isClientError = status !== undefined && status >= 400 && status < 500
  const segment: Record<string, unknown> = {
    name: trace.service,
    id: newSegmentId(),
    trace_id: traceId,
    start_time: start,
  }
  if (trace.inProgress) {
    segment.in_progress = true
  } else {
    segment.end_time = end
  }
  if (trace.user) segment.user = trace.user
  if (trace.method || trace.url || status !== undefined) {
    segment.http = {
      request: { method: trace.method || undefined, url: trace.url || undefined },
      response: status === undefined ? undefined : { status },
    }
  }
  if (trace.error || isClientError) segment.error = true
  if (status !== undefined && status >= 500) segment.fault = true
  if (status === 429) segment.throttle = true
  const annotations = (trace.annotations ?? []).filter((a) => a.key.trim() !== "")
  if (annotations.length > 0) {
    segment.annotations = Object.fromEntries(
      annotations.map((a) => [a.key.trim(), annotationValue(a.value)]),
    )
  }

  // The deepest span gets the exception: the downstream segment, else the
  // subsegment, else the entry segment.
  let deepest = segment
  const documents: Record<string, unknown>[] = [segment]
  const subsegmentName = trace.subsegment || trace.downstream
  if (subsegmentName) {
    // The subsegment takes the middle of the segment: from 10% to 70% of its time.
    const subsegment: Record<string, unknown> = {
      name: subsegmentName,
      id: newSegmentId(),
      start_time: start + length * 0.1,
      end_time: start + length * 0.7,
    }
    segment.subsegments = [subsegment]
    deepest = subsegment
    if (trace.downstream) {
      // A call to another service that sends its own segment, inside the subsegment's time.
      subsegment.namespace = "remote"
      const called: Record<string, unknown> = {
        name: trace.downstream,
        id: newSegmentId(),
        trace_id: traceId,
        parent_id: subsegment.id,
        start_time: start + length * 0.15,
        end_time: start + length * 0.65,
      }
      documents.push(called)
      deepest = called
    }
  }
  if (trace.exception) {
    deepest.fault = true
    deepest.cause = cause(trace.exception)
  }
  return { traceId, documents: documents.map((d) => JSON.stringify(d)) }
}

/**
 * Segment documents a person pasted: a JSON array of documents, or one
 * document per line, sent as typed so X-Ray says which it rejects.
 */
export function pastedDocuments(text: string): { documents: string[] } | { problem: string } {
  const trimmed = text.trim()
  if (trimmed === "") return { problem: "Paste at least one segment document." }
  if (trimmed.startsWith("[")) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return { problem: "That looks like a JSON array, but it isn't valid JSON." }
    }
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return { problem: "The array holds no documents." }
    }
    return {
      documents: parsed.map((d) => (typeof d === "string" ? d : JSON.stringify(d))),
    }
  }
  const lines = trimmed.split("\n").map((line) => line.trim())
  return { documents: lines.filter((line) => line !== "") }
}

/**
 * The traces of the documents X-Ray took: each document's trace_id, once,
 * skipping documents that aren't JSON and those whose segment ID it rejected.
 */
export function acceptedTraceIds(documents: string[], rejectedIds: string[]): string[] {
  const rejected = new Set(rejectedIds)
  const ids: string[] = []
  for (const document of documents) {
    let parsed: unknown
    try {
      parsed = JSON.parse(document)
    } catch {
      continue
    }
    if (typeof parsed !== "object" || parsed === null) continue
    const { id, trace_id: traceId } = parsed as { id?: unknown; trace_id?: unknown }
    if (typeof id === "string" && rejected.has(id)) continue
    if (typeof traceId === "string" && !ids.includes(traceId)) ids.push(traceId)
  }
  return ids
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

// Filter expressions: building clauses from what a person clicks, telling a
// trace ID from an expression, and the Traces page's search in the URL. Plain
// functions, no React, so `just test-frontend` tests them under plain Node. The
// syntax is X-Ray's:
// https://docs.aws.amazon.com/xray/latest/devguide/xray-console-filters.html

/** The Traces page's search: its filter, its group, and when the list starts. */
export type TracesSearch = {
  /** The filter expression applied; empty or missing for every trace. */
  filter?: string
  /** A group's name: only traces its filter expression matches. */
  group?: string
  /** Hide traces that started before this, in epoch milliseconds. */
  since?: number
}

/** Reads the Traces page's search from the URL, dropping anything that isn't one. */
export function tracesSearch(search: Record<string, unknown>): TracesSearch {
  const result: TracesSearch = {}
  if (typeof search.filter === "string" && search.filter.trim() !== "") {
    result.filter = search.filter
  }
  if (typeof search.group === "string" && search.group !== "") {
    result.group = search.group
  }
  const since = Number(search.since)
  if (search.since !== undefined && Number.isSafeInteger(since) && since > 0) {
    result.since = since
  }
  return result
}

/** An X-Ray trace ID: "1-", 8 hex digits of epoch seconds, "-", 24 hex digits. */
const xrayTraceId = /^1-[0-9a-f]{8}-[0-9a-f]{24}$/i

/** A W3C trace ID: 32 hex digits, the first 8 of them epoch seconds as X-Ray writes them. */
const w3cTraceId = /^[0-9a-f]{32}$/i

/**
 * The trace ID typed in the filter field, in X-Ray's form, or undefined when
 * the text is a filter expression instead. A W3C ID becomes X-Ray's.
 */
export function traceIdFrom(text: string): string | undefined {
  const trimmed = text.trim()
  if (xrayTraceId.test(trimmed)) return trimmed.toLowerCase()
  if (w3cTraceId.test(trimmed)) {
    const id = trimmed.toLowerCase()
    return `1-${id.slice(0, 8)}-${id.slice(8)}`
  }
  return undefined
}

/** A string literal for a filter expression: in double quotes, with \ and " escaped. */
export function quoted(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

/** A filter clause wrapped in parentheses when it holds OR, so AND can't split it. */
function grouped(clause: string): string {
  return /\bOR\b|\|\|/i.test(clause) ? `(${clause})` : clause
}

/** Two filter expressions that must both match; either may be empty. */
export function bothMatch(first: string, second: string): string {
  const a = first.trim()
  const b = second.trim()
  if (!a) return b
  if (!b) return a
  return `${grouped(a)} AND ${grouped(b)}`
}

/** A clause added to a filter expression, unless the expression already holds it. */
export function withClause(filter: string, clause: string): string {
  if (filter.includes(clause)) return filter.trim()
  return bothMatch(filter, clause)
}

/** Traces that passed through a service. */
export function serviceClause(name: string): string {
  return `service(${quoted(name)})`
}

/** Traces where one service called another. */
export function edgeClause(from: string, to: string): string {
  return `edge(${quoted(from)}, ${quoted(to)})`
}

/** Traces with an annotation of this value; a number or boolean isn't quoted. */
export function annotationClause(key: string, value: string | number | boolean): string {
  const literal = typeof value === "string" ? quoted(value) : String(value)
  return `annotation[${key}] = ${literal}`
}

export function userClause(user: string): string {
  return `user = ${quoted(user)}`
}

export function urlClause(url: string): string {
  return `http.url = ${quoted(url)}`
}

export function statusClause(status: number): string {
  return `http.status = ${status}`
}

/** Filter expressions to start from, with what each finds. */
export const filterExamples: { expression: string; label: string }[] = [
  { expression: "fault", label: "Faults (5xx)" },
  { expression: "error", label: "Errors (4xx)" },
  { expression: "throttle", label: "Throttled (429)" },
  { expression: "partial", label: "Partial traces" },
  { expression: "responsetime > 1", label: "Slower than a second" },
  { expression: "http.status = 500", label: "HTTP status 500" },
  { expression: 'http.url CONTAINS "/cart"', label: "URL containing /cart" },
  { expression: 'service("checkout") { fault }', label: "Faults in a service" },
  { expression: 'edge("checkout", "payments")', label: "One service calling another" },
  { expression: 'annotation[customer] = "a1"', label: "An annotation's value" },
  { expression: 'user = "alice"', label: "One user's traces" },
]

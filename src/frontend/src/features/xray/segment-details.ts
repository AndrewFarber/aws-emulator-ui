// A segment's or subsegment's document read into the segment panel's tabs:
// overview, annotations, metadata, the AWS call, SQL and exceptions. Plain
// functions, no React, so `just test-frontend` tests them under plain Node. The
// fields are X-Ray's:
// https://docs.aws.amazon.com/xray/latest/devguide/xray-api-segmentdocuments.html

import { formatSeconds } from "./format.ts"

/** One row of a tab: a label and its value as text. */
export type DetailField = { label: string; value: string }

/** One annotation, with its value as the document has it. */
export type DetailAnnotation = { key: string; value: string | number | boolean }

/** One exception the segment recorded, with its stack, innermost frame first. */
export type DetailException = {
  message: string
  type?: string
  /** It was raised by a service the segment called, not by the segment's own code. */
  remote: boolean
  stack: string[]
}

/** What the segment panel shows; an empty tab is hidden. */
export type SegmentDetails = {
  overview: DetailField[]
  annotations: DetailAnnotation[]
  /** The metadata as indented JSON, or undefined with none. */
  metadata?: string
  aws: DetailField[]
  sql: DetailField[]
  exceptions: DetailException[]
  /** The SQS queue the AWS call went to, by name: AWS Emulator UI's SQS console can open it. */
  queue?: string
}

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

/** A value as text for a row: strings as they are, anything else as JSON. */
function text(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value)
}

/** A row for every member of an object that's set, labelled by its own name. */
function fieldsOf(object: unknown): DetailField[] {
  if (!isObject(object)) return []
  return Object.entries(object)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([label, value]) => ({ label, value: text(value) }))
}

/** An epoch time in seconds, as an ISO string with milliseconds. */
function epochText(seconds: number): string {
  return new Date(seconds * 1000).toISOString()
}

/** What the segment's flags say happened: Fault, Error, Throttle or OK, as X-Ray marks them. */
function outcome(json: Json): string {
  const marks: string[] = []
  if (json.fault === true) marks.push("Fault")
  if (json.error === true) marks.push("Error")
  if (json.throttle === true) marks.push("Throttle")
  return marks.length > 0 ? marks.join(", ") : "OK"
}

function overview(json: Json): DetailField[] {
  const fields: DetailField[] = []
  const add = (label: string, value: unknown) => {
    if (value !== undefined && value !== null && value !== "") {
      fields.push({ label, value: text(value) })
    }
  }
  const start = asNumber(json.start_time)
  const end = asNumber(json.end_time)
  add("Name", json.name)
  add("ID", json.id)
  add("Parent ID", json.parent_id)
  add("Trace ID", json.trace_id)
  if (start !== undefined) add("Started", epochText(start))
  if (json.in_progress === true) {
    add("Ended", "In progress")
  } else if (end !== undefined) {
    add("Ended", epochText(end))
    if (start !== undefined) add("Duration", formatSeconds(end - start))
  }
  add("Outcome", outcome(json))
  add("Origin", json.origin)
  add("Namespace", json.namespace)
  add("User", json.user)
  const http = isObject(json.http) ? json.http : {}
  const request = isObject(http.request) ? http.request : {}
  const response = isObject(http.response) ? http.response : {}
  add("HTTP method", request.method)
  add("URL", request.url)
  add("Response status", response.status)
  add("Content length", response.content_length)
  add("Client IP", request.client_ip)
  add("User agent", request.user_agent)
  return fields
}

function annotations(json: Json): DetailAnnotation[] {
  if (!isObject(json.annotations)) return []
  return Object.entries(json.annotations)
    .filter(
      (entry): entry is [string, string | number | boolean] =>
        typeof entry[1] === "string" ||
        typeof entry[1] === "number" ||
        typeof entry[1] === "boolean",
    )
    .map(([key, value]) => ({ key, value }))
}

/** A stack frame as one line: "at label (path:line)". */
function frame(entry: unknown): string {
  if (!isObject(entry)) return text(entry)
  const where = [entry.path, entry.line].filter((part) => part !== undefined).join(":")
  const label = typeof entry.label === "string" ? entry.label : "(anonymous)"
  return where ? `at ${label} (${where})` : `at ${label}`
}

/**
 * The exceptions a segment recorded. A cause can also be only an exception's
 * ID, pointing to one recorded elsewhere in the trace; that shows nothing here.
 */
function exceptions(json: Json): DetailException[] {
  const cause = json.cause
  if (!isObject(cause) || !Array.isArray(cause.exceptions)) return []
  return cause.exceptions.filter(isObject).map((e) => ({
    message: typeof e.message === "string" ? e.message : "(no message)",
    type: typeof e.type === "string" ? e.type : undefined,
    remote: e.remote === true,
    stack: Array.isArray(e.stack) ? e.stack.map(frame) : [],
  }))
}

/** A queue's name, from the queue URL an SQS call recorded. */
function queueName(aws: unknown): string | undefined {
  if (!isObject(aws) || typeof aws.queue_url !== "string") return undefined
  const name = aws.queue_url.slice(aws.queue_url.lastIndexOf("/") + 1)
  return name || undefined
}

/** A segment's document, as a span holds it, read into the panel's tabs. */
export function segmentDetails(raw: unknown): SegmentDetails {
  // A document that isn't JSON (or isn't an object) has only its JSON tab.
  const json: Json = isObject(raw) ? raw : {}
  return {
    overview: overview(json),
    annotations: annotations(json),
    metadata: isObject(json.metadata) ? JSON.stringify(json.metadata, null, 2) : undefined,
    aws: fieldsOf(json.aws),
    sql: fieldsOf(json.sql),
    exceptions: exceptions(json),
    queue: queueName(json.aws),
  }
}

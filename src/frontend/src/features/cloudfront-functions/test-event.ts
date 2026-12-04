/** The two events a CloudFront function can run on. */
export const eventTypes = ["viewer-request", "viewer-response"] as const

export type EventType = (typeof eventTypes)[number]

/** The HTTP methods the test form offers. */
export const httpMethods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const

/** What the test form holds, before it becomes a CloudFront event object. */
export type TestEventForm = {
  eventType: EventType
  method: string
  uri: string
  /** One "name: value" per line. */
  headers: string
  /** A query string such as "a=1&b=2", with or without the leading "?". */
  querystring: string
  /** The response's status code, for viewer-response. */
  statusCode: string
}

/** The form a test starts with. */
export const initialTestEventForm: TestEventForm = {
  eventType: "viewer-request",
  method: "GET",
  uri: "/index.html",
  headers: "host: example.com\naccept: text/html",
  querystring: "",
  statusCode: "200",
}

/** One header, query parameter or cookie in a CloudFront event: a value, and any repeats. */
type EventValue = { value: string; multiValue?: { value: string }[] }

/** Adds a value under name, keeping repeats in multiValue as CloudFront does. */
function addValue(values: Record<string, EventValue>, name: string, value: string) {
  const existing = values[name]
  if (!existing) {
    values[name] = { value }
    return
  }
  const repeats = existing.multiValue ?? [{ value: existing.value }]
  existing.multiValue = [...repeats, { value }]
}

/** "name: value" lines as CloudFront event headers, with lowercase names. */
function parseHeaders(text: string): Record<string, EventValue> {
  const headers: Record<string, EventValue> = {}
  for (const line of text.split("\n")) {
    const colon = line.indexOf(":")
    if (colon <= 0) continue
    const name = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    addValue(headers, name, value)
  }
  return headers
}

/** A query string as CloudFront event query parameters. */
function parseQuerystring(text: string): Record<string, EventValue> {
  const parameters: Record<string, EventValue> = {}
  const search = new URLSearchParams(text.trim().replace(/^\?/, ""))
  for (const [name, value] of search) {
    addValue(parameters, name, value)
  }
  return parameters
}

/** The form as a CloudFront function event object, pretty-printed JSON. */
export function buildTestEvent(form: TestEventForm): string {
  const request = {
    method: form.method,
    uri: form.uri,
    querystring: parseQuerystring(form.querystring),
    headers: parseHeaders(form.headers),
    cookies: {},
  }
  const event: Record<string, unknown> = {
    version: "1.0",
    context: { eventType: form.eventType },
    viewer: { ip: "198.51.100.10" },
    request,
  }
  if (form.eventType === "viewer-response") {
    event.response = {
      statusCode: Number(form.statusCode) || 200,
      statusDescription: "",
      headers: { "content-type": { value: "text/html" } },
      cookies: {},
    }
  }
  return JSON.stringify(event, null, 2)
}

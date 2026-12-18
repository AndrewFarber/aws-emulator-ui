// X-Ray's segment documents: test traces, pasted documents, and a segment's panel.

import assert from "node:assert/strict"
import { test } from "node:test"

import { segmentDetails } from "../src/features/xray/segment-details.ts"
import {
  acceptedTraceIds,
  annotationValue,
  pastedDocuments,
  type TestTrace,
  testTraceDocuments,
  testTracePresets,
  traceSpans,
} from "../src/features/xray/segments.ts"

const now = Date.parse("2026-12-18T10:00:00Z")

function parsed(documents: string[]): Record<string, unknown>[] {
  return documents.map((d) => JSON.parse(d) as Record<string, unknown>)
}

const base: TestTrace = { service: "checkout", durationMs: 1000, error: false }

test("a test trace of one service is one segment that ends now", () => {
  const { traceId, documents } = testTraceDocuments(base, now)
  assert.match(traceId, /^1-[0-9a-f]{8}-[0-9a-f]{24}$/)
  const [segment] = parsed(documents)
  assert.equal(documents.length, 1)
  assert.equal(segment?.trace_id, traceId)
  assert.equal(segment?.end_time, now / 1000)
  assert.equal(segment?.start_time, now / 1000 - 1)
})

test("a downstream service sends its own segment, under the subsegment that calls it", () => {
  const { documents } = testTraceDocuments(
    { ...base, subsegment: "payments", downstream: "payments" },
    now,
  )
  const [entry, called] = parsed(documents)
  const subsegment = (entry?.subsegments as Record<string, unknown>[] | undefined)?.[0]
  assert.equal(documents.length, 2)
  assert.equal(subsegment?.namespace, "remote")
  assert.equal(called?.name, "payments")
  assert.equal(called?.parent_id, subsegment?.id)
  assert.equal(called?.trace_id, entry?.trace_id)
})

test("a downstream service with no subsegment name gets a subsegment of its own name", () => {
  const { documents } = testTraceDocuments({ ...base, downstream: "payments" }, now)
  const [entry] = parsed(documents)
  assert.equal((entry?.subsegments as { name: string }[] | undefined)?.[0]?.name, "payments")
})

test("the timeline nests the downstream segment under the call", () => {
  const { documents } = testTraceDocuments({ ...base, downstream: "payments" }, now)
  const spans = traceSpans(documents.map((document, i) => ({ id: String(i), document })))
  assert.deepEqual(
    spans.map((s) => [s.name, s.depth]),
    [
      ["checkout", 0],
      ["payments", 1],
      ["payments", 2],
    ],
  )
})

test("an exception goes where the trace is deepest, and marks it a fault", () => {
  const { documents } = testTraceDocuments(
    { ...base, downstream: "payments", exception: "Card declined" },
    now,
  )
  const [entry, called] = parsed(documents)
  assert.equal(entry?.fault, undefined)
  assert.equal(called?.fault, true)
  const details = segmentDetails(called)
  assert.equal(details.exceptions[0]?.message, "Card declined")
  assert.equal(details.exceptions[0]?.stack[0], "at charge (payments.js:42)")
})

test("annotations and a user go on the entry segment, typed as written", () => {
  const { documents } = testTraceDocuments(
    {
      ...base,
      user: "alice",
      annotations: [
        { key: "customer", value: "a1" },
        { key: " cart_items ", value: "3" },
        { key: "", value: "skipped" },
      ],
    },
    now,
  )
  const [entry] = parsed(documents)
  assert.equal(entry?.user, "alice")
  assert.deepEqual(entry?.annotations, { customer: "a1", cart_items: 3 })
})

test("an annotation typed as a number or boolean keeps that type", () => {
  assert.equal(annotationValue("3.5"), 3.5)
  assert.equal(annotationValue("true"), true)
  assert.equal(annotationValue("false"), false)
  assert.equal(annotationValue("a1"), "a1")
  assert.equal(annotationValue(""), "")
})

test("an in-progress test trace has no end time", () => {
  const { documents } = testTraceDocuments({ ...base, inProgress: true }, now)
  const [entry] = parsed(documents)
  assert.equal(entry?.in_progress, true)
  assert.equal(entry?.end_time, undefined)
})

test("every preset builds documents, and their values differ", () => {
  const values = testTracePresets.map((p) => p.value)
  assert.equal(new Set(values).size, values.length)
  for (const preset of testTracePresets) {
    assert.ok(testTraceDocuments(preset.trace, now).documents.length > 0)
  }
})

test("pasted documents are a JSON array or one per line", () => {
  assert.deepEqual(pastedDocuments('[{"name":"a"}, "{\\"name\\":\\"b\\"}"]'), {
    documents: ['{"name":"a"}', '{"name":"b"}'],
  })
  assert.deepEqual(pastedDocuments('{"name":"a"}\n\n  not json  \n'), {
    documents: ['{"name":"a"}', "not json"],
  })
})

test("pasting nothing, or an array that doesn't parse or is empty, is a problem", () => {
  assert.ok("problem" in pastedDocuments("   "))
  assert.ok("problem" in pastedDocuments("[{"))
  assert.ok("problem" in pastedDocuments("[]"))
})

test("the traces X-Ray took skip rejected segments and documents that aren't JSON", () => {
  const documents = [
    '{"id":"a","trace_id":"1-1"}',
    '{"id":"b","trace_id":"1-2"}',
    '{"id":"c","trace_id":"1-1"}',
    "not json",
  ]
  assert.deepEqual(acceptedTraceIds(documents, ["b", ""]), ["1-1"])
})

test("a segment's overview has its times, outcome and HTTP request", () => {
  const details = segmentDetails({
    name: "checkout",
    id: "70de5b6f19ff9a0a",
    trace_id: "1-1",
    start_time: 1734516000,
    end_time: 1734516000.25,
    fault: true,
    user: "alice",
    http: {
      request: { method: "POST", url: "https://shop.example/cart" },
      response: { status: 500 },
    },
  })
  const field = (label: string) => details.overview.find((f) => f.label === label)?.value
  assert.equal(field("Started"), "2024-12-18T10:00:00.000Z")
  assert.equal(field("Duration"), "250 ms")
  assert.equal(field("Outcome"), "Fault")
  assert.equal(field("User"), "alice")
  assert.equal(field("HTTP method"), "POST")
  assert.equal(field("Response status"), "500")
  assert.equal(field("Parent ID"), undefined)
})

test("an in-progress segment says so instead of an end time", () => {
  const details = segmentDetails({ name: "worker", start_time: 1, in_progress: true })
  const field = (label: string) => details.overview.find((f) => f.label === label)?.value
  assert.equal(field("Ended"), "In progress")
  assert.equal(field("Duration"), undefined)
  assert.equal(field("Outcome"), "OK")
})

test("annotations, metadata, the AWS call and SQL each fill their tab", () => {
  const details = segmentDetails({
    annotations: { customer: "a1", cart_items: 3, nested: { no: true } },
    metadata: { debug: { note: "probe" } },
    aws: {
      operation: "SendMessage",
      queue_url: "http://localhost:4566/000000000000/orders",
      retries: 0,
      region: "",
    },
    sql: { url: "postgres://db/orders", sanitized_query: "SELECT 1" },
  })
  assert.deepEqual(details.annotations, [
    { key: "customer", value: "a1" },
    { key: "cart_items", value: 3 },
  ])
  assert.equal(details.metadata, JSON.stringify({ debug: { note: "probe" } }, null, 2))
  assert.deepEqual(details.aws, [
    { label: "operation", value: "SendMessage" },
    { label: "queue_url", value: "http://localhost:4566/000000000000/orders" },
    { label: "retries", value: "0" },
  ])
  assert.equal(details.queue, "orders")
  assert.deepEqual(details.sql, [
    { label: "url", value: "postgres://db/orders" },
    { label: "sanitized_query", value: "SELECT 1" },
  ])
})

test("a document that isn't an object has empty tabs", () => {
  const details = segmentDetails("not json")
  assert.deepEqual(details.overview, [{ label: "Outcome", value: "OK" }])
  assert.deepEqual(details.annotations, [])
  assert.equal(details.metadata, undefined)
  assert.deepEqual(details.exceptions, [])
  assert.equal(details.queue, undefined)
})

test("a cause that only names an exception elsewhere has no exceptions here", () => {
  assert.deepEqual(segmentDetails({ cause: "4a1b2c3d" }).exceptions, [])
})

test("an exception from a remote service, with frames missing parts", () => {
  const details = segmentDetails({
    cause: {
      exceptions: [{ message: "timeout", remote: true, stack: [{ label: "call" }, {}] }, "x"],
    },
  })
  assert.deepEqual(details.exceptions, [
    { message: "timeout", type: undefined, remote: true, stack: ["at call", "at (anonymous)"] },
  ])
})

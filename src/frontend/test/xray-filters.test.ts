// X-Ray's filter expressions: clauses from clicks, trace IDs, and the Traces page's search.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  annotationClause,
  bothMatch,
  edgeClause,
  filterExamples,
  quoted,
  serviceClause,
  statusClause,
  traceIdFrom,
  tracesSearch,
  urlClause,
  userClause,
  withClause,
} from "../src/features/xray/filters.ts"

test("an X-Ray trace ID typed in the filter is a trace ID, lowercased", () => {
  assert.equal(
    traceIdFrom("  1-6762A1F0-8C3E5D41A9B0C2E7F1D3A6B8 "),
    "1-6762a1f0-8c3e5d41a9b0c2e7f1d3a6b8",
  )
})

test("a W3C trace ID becomes X-Ray's: its first 8 digits are the time", () => {
  assert.equal(
    traceIdFrom("6762a1f08c3e5d41a9b0c2e7f1d3a6b8"),
    "1-6762a1f0-8c3e5d41a9b0c2e7f1d3a6b8",
  )
})

test("a filter expression isn't a trace ID", () => {
  assert.equal(traceIdFrom("fault"), undefined)
  assert.equal(traceIdFrom('service("1-6762a1f0-8c3e5d41a9b0c2e7f1d3a6b8")'), undefined)
  assert.equal(traceIdFrom("1-6762a1f0-8c3e"), undefined)
  assert.equal(traceIdFrom(""), undefined)
})

test("string literals escape backslashes and quotes", () => {
  assert.equal(quoted('say "hi" \\ bye'), '"say \\"hi\\" \\\\ bye"')
})

test("clauses quote strings and leave numbers and booleans bare", () => {
  assert.equal(serviceClause("checkout"), 'service("checkout")')
  assert.equal(edgeClause("checkout", "payments"), 'edge("checkout", "payments")')
  assert.equal(annotationClause("customer", "a1"), 'annotation[customer] = "a1"')
  assert.equal(annotationClause("cart_items", 3), "annotation[cart_items] = 3")
  assert.equal(annotationClause("vip", false), "annotation[vip] = false")
  assert.equal(userClause("alice"), 'user = "alice"')
  assert.equal(urlClause("https://shop.example/cart"), 'http.url = "https://shop.example/cart"')
  assert.equal(statusClause(500), "http.status = 500")
})

test("two expressions join with AND; one holding OR is wrapped first", () => {
  assert.equal(bothMatch("", "fault"), "fault")
  assert.equal(bothMatch("fault ", ""), "fault")
  assert.equal(bothMatch("fault", "responsetime > 1"), "fault AND responsetime > 1")
  assert.equal(bothMatch("fault OR error", "throttle"), "(fault OR error) AND throttle")
  assert.equal(bothMatch("fault || error", "throttle"), "(fault || error) AND throttle")
})

test("adding a clause the filter already holds leaves it as it is", () => {
  assert.equal(withClause("", 'service("a")'), 'service("a")')
  assert.equal(withClause('service("a")', 'service("a")'), 'service("a")')
  assert.equal(withClause("fault", 'service("a")'), 'fault AND service("a")')
})

test("the Traces page's search keeps its filter, group and start, and drops the rest", () => {
  assert.deepEqual(tracesSearch({ filter: "fault", group: "faults", since: "1734500000000" }), {
    filter: "fault",
    group: "faults",
    since: 1734500000000,
  })
  assert.deepEqual(tracesSearch({ filter: "  ", group: "", since: "soon", other: 1 }), {})
  assert.deepEqual(tracesSearch({ since: -5 }), {})
  assert.deepEqual(tracesSearch({ since: 1.5 }), {})
})

test("every example is labelled and no two are the same", () => {
  const expressions = filterExamples.map((e) => e.expression)
  assert.equal(new Set(expressions).size, expressions.length)
  for (const example of filterExamples) {
    assert.notEqual(example.label, "")
  }
})

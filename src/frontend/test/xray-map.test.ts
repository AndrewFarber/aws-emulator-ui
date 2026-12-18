// X-Ray's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, XRay } from "../src/api/sdk.ts"
import {
  startMillis,
  toTraceServiceEdge,
  traceSegment,
  traceService,
  traceSummary,
} from "../src/api/xray/map.ts"

test("a trace summary carries its HTTP request and its error flags", () => {
  const summary: Jsonified<XRay.TraceSummary> = {
    Id: "1-6762f0a0-5e2f6c1b9a8d4e3f2a1b0c9d",
    StartTime: "2026-12-17T10:15:00.250Z",
    Duration: 0.125,
    ResponseTime: 0.12,
    HasError: true,
    HasFault: false,
    HasThrottle: false,
    Http: {
      HttpURL: "https://api.example.com/orders",
      HttpStatus: 404,
      HttpMethod: "GET",
    },
  }
  assert.deepEqual(traceSummary(summary), {
    id: "1-6762f0a0-5e2f6c1b9a8d4e3f2a1b0c9d",
    start: "2026-12-17T10:15:00.250Z",
    duration: 0.125,
    responseTime: 0.12,
    method: "GET",
    url: "https://api.example.com/orders",
    status: 404,
    hasError: true,
    hasFault: false,
    hasThrottle: false,
  })
})

test("a trace summary missing its members leaves them undefined and its flags false", () => {
  assert.deepEqual(traceSummary({}), {
    id: "",
    start: undefined,
    duration: undefined,
    responseTime: undefined,
    method: undefined,
    url: undefined,
    status: undefined,
    hasError: false,
    hasFault: false,
    hasThrottle: false,
  })
})

test("a trace starts at its time as a date, with or without fractions of a second", () => {
  const whole = traceSummary({ StartTime: "2026-12-17T10:15:00Z" })
  const fraction = traceSummary({ StartTime: "2026-12-17T10:15:00.500Z" })
  assert.equal(startMillis(fraction) - startMillis(whole), 500)
  assert.equal(startMillis(traceSummary({})), 0)
})

test("a segment keeps its document; a missing one is an empty object", () => {
  const segment: Jsonified<XRay.Segment> = {
    Id: "70de5b6f19ff9a0a",
    Document: '{"name":"orders","id":"70de5b6f19ff9a0a"}',
  }
  assert.deepEqual(traceSegment(segment), {
    id: "70de5b6f19ff9a0a",
    document: '{"name":"orders","id":"70de5b6f19ff9a0a"}',
  })
  assert.deepEqual(traceSegment({}), { id: "", document: "{}" })
})

test("a service counts its requests, errors and faults, and averages its calls", () => {
  const service: Jsonified<XRay.Service> = {
    ReferenceId: 0,
    Name: "orders",
    Type: "AWS::Lambda::Function",
    Root: true,
    SummaryStatistics: {
      TotalCount: 10,
      OkCount: 7,
      ErrorStatistics: { TotalCount: 2 },
      FaultStatistics: { TotalCount: 1 },
    },
    Edges: [
      {
        ReferenceId: 1,
        SummaryStatistics: { TotalCount: 4, TotalResponseTime: 1 },
      },
    ],
  }
  assert.deepEqual(traceService(service), {
    referenceId: 0,
    name: "orders",
    type: "AWS::Lambda::Function",
    root: true,
    requests: 10,
    errors: 2,
    faults: 1,
    edges: [{ to: 1, calls: 4, averageSeconds: 0.25 }],
  })
})

test("a service missing its members has no ID, no calls and no edges", () => {
  assert.deepEqual(traceService({}), {
    referenceId: -1,
    name: "",
    type: undefined,
    root: false,
    requests: 0,
    errors: 0,
    faults: 0,
    edges: [],
  })
})

test("an edge without calls has no average", () => {
  assert.deepEqual(toTraceServiceEdge({ ReferenceId: 2 }), {
    to: 2,
    calls: 0,
    averageSeconds: undefined,
  })
})

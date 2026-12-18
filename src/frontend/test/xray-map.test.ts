// X-Ray's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, XRay } from "../src/api/sdk.ts"
import {
  annotationValue,
  byPriority,
  rejectedSegment,
  samplingStatistics,
  startMillis,
  toTraceServiceEdge,
  traceSegment,
  traceService,
  traceSummary,
  xrayGroup,
  xraySamplingRule,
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
    partial: false,
    users: [],
    services: [],
    annotations: [],
  })
})

test("a trace summary carries its users, its services once each, and its annotations", () => {
  const summary: Jsonified<XRay.TraceSummary> = {
    Id: "1-6762f0a0-5e2f6c1b9a8d4e3f2a1b0c9d",
    IsPartial: true,
    Users: [{ UserName: "alice" }, { UserName: "" }],
    ServiceIds: [{ Name: "checkout" }, { Name: "payments" }, { Name: "checkout" }, {}],
    Annotations: {
      zone: [{ AnnotationValue: { StringValue: "eu" } }],
      cart_items: [{ AnnotationValue: { NumberValue: 3 } }, { AnnotationValue: {} }],
      vip: [{ AnnotationValue: { BooleanValue: false } }],
    },
  }
  const mapped = traceSummary(summary)
  assert.equal(mapped.partial, true)
  assert.deepEqual(mapped.users, ["alice"])
  assert.deepEqual(mapped.services, ["checkout", "payments"])
  assert.deepEqual(mapped.annotations, [
    { key: "cart_items", value: 3 },
    { key: "vip", value: false },
    { key: "zone", value: "eu" },
  ])
})

test("an annotation's value is whichever member X-Ray set", () => {
  assert.equal(annotationValue({ NumberValue: 0 }), 0)
  assert.equal(annotationValue({ BooleanValue: true }), true)
  assert.equal(annotationValue({ StringValue: "" }), "")
  assert.equal(annotationValue(undefined), undefined)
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
    partial: false,
    users: [],
    services: [],
    annotations: [],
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

test("a rejected segment keeps X-Ray's code and message", () => {
  assert.deepEqual(rejectedSegment({ Id: "a1", ErrorCode: "InvalidSegment", Message: "bad" }), {
    id: "a1",
    code: "InvalidSegment",
    message: "bad",
  })
  assert.deepEqual(rejectedSegment({}), { id: "", code: "Rejected", message: "" })
})

test("a group carries its filter expression and insights; missing ones are off", () => {
  assert.deepEqual(
    xrayGroup({
      GroupName: "faults",
      GroupARN: "arn:aws:xray:us-east-1:000000000000:group/faults/ABC",
      FilterExpression: "fault",
      InsightsConfiguration: { InsightsEnabled: true },
    }),
    {
      name: "faults",
      arn: "arn:aws:xray:us-east-1:000000000000:group/faults/ABC",
      filterExpression: "fault",
      insights: true,
      notifications: false,
    },
  )
  assert.deepEqual(xrayGroup({ GroupName: "Default" }), {
    name: "Default",
    arn: "",
    filterExpression: "",
    insights: false,
    notifications: false,
  })
})

test("a sampling rule carries its fields, attributes as pairs, and when it changed", () => {
  const record: Jsonified<XRay.SamplingRuleRecord> = {
    SamplingRule: {
      RuleName: "checkout",
      RuleARN: "arn:aws:xray:us-east-1:000000000000:sampling-rule/checkout",
      ResourceARN: "*",
      Priority: 100,
      FixedRate: 0.25,
      ReservoirSize: 2,
      ServiceName: "checkout",
      ServiceType: "*",
      Host: "*",
      HTTPMethod: "POST",
      URLPath: "/cart",
      Version: 1,
      Attributes: { tier: "gold" },
    },
    CreatedAt: "2026-12-17T10:00:00Z",
    ModifiedAt: "2026-12-17T11:00:00Z",
  }
  assert.deepEqual(xraySamplingRule(record), {
    name: "checkout",
    arn: "arn:aws:xray:us-east-1:000000000000:sampling-rule/checkout",
    priority: 100,
    reservoir: 2,
    rate: 0.25,
    serviceName: "checkout",
    serviceType: "*",
    host: "*",
    method: "POST",
    urlPath: "/cart",
    resourceArn: "*",
    attributes: [{ key: "tier", value: "gold" }],
    modified: "2026-12-17T11:00:00Z",
  })
})

test("rules sort by priority, then by name", () => {
  const rule = (name: string, priority: number) =>
    xraySamplingRule({
      SamplingRule: {
        RuleName: name,
        ResourceARN: "*",
        Priority: priority,
        FixedRate: 0.05,
        ReservoirSize: 1,
        ServiceName: "*",
        ServiceType: "*",
        Host: "*",
        HTTPMethod: "*",
        URLPath: "*",
        Version: 1,
      },
    })
  const sorted = [rule("b", 10), rule("Default", 10000), rule("a", 10), rule("c", 1)].sort(
    byPriority,
  )
  assert.deepEqual(
    sorted.map((r) => r.name),
    ["c", "a", "b", "Default"],
  )
})

test("sampling statistics add up by rule", () => {
  const stats = samplingStatistics([
    { RuleName: "Default", RequestCount: 10, SampledCount: 1, BorrowCount: 0 },
    { RuleName: "Default", RequestCount: 5, SampledCount: 2, BorrowCount: 1 },
    { RuleName: "checkout", RequestCount: 3 },
  ])
  assert.deepEqual(stats.get("Default"), { matched: 15, sampled: 3, borrowed: 1 })
  assert.deepEqual(stats.get("checkout"), { matched: 3, sampled: 0, borrowed: 0 })
  assert.equal(stats.get("missing"), undefined)
})

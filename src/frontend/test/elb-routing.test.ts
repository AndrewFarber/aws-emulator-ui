// Elastic Load Balancing v2: which rule a request matches, and outputs in the console's shapes.

import assert from "node:assert/strict"
import { test } from "node:test"

import { action, healthSummary, reasonLabel, rule } from "../src/api/elb/map.ts"
import {
  conditionLabel,
  inCidr,
  type RuleCondition,
  routeRequest,
  type TestableRule,
  type TestRequest,
} from "../src/api/elb/routing.ts"
import { lbSearch } from "../src/features/elb/lb-tabs.ts"

const request: TestRequest = {
  method: "GET",
  host: "Shop.Example.com",
  path: "/api/orders",
  query: "debug=1&tag=a+b",
  headers: { "X-Env": "Test" },
  sourceIp: "10.1.2.3",
}

const rules: TestableRule[] = [
  { priority: "default", conditions: [] },
  { priority: "30", conditions: [{ Field: "path-pattern", Values: ["/old"] }] },
  {
    priority: "20",
    conditions: [
      { Field: "http-header", HttpHeaderConfig: { HttpHeaderName: "x-env", Values: ["test"] } },
    ],
  },
  {
    priority: "10",
    conditions: [{ Field: "path-pattern", PathPatternConfig: { Values: ["/v1/*", "/API/*"] } }],
  },
]

test("rules are checked by priority, the first whose conditions all match wins", () => {
  const { outcomes, winner } = routeRequest(rules, request)
  assert.deepEqual(
    outcomes.map((o) => [o.priority, o.matched]),
    [
      ["10", false],
      ["20", true],
      ["30", false],
      ["default", true],
    ],
  )
  assert.equal(winner, 1)
})

test("paths compare with case, hosts and header values without; wildcards * and ?", () => {
  const match = (conditions: RuleCondition[], r = request) =>
    routeRequest([{ priority: "1", conditions }], r).winner === 0
  assert.equal(match([{ Field: "path-pattern", Values: ["/api/*"] }]), true)
  assert.equal(match([{ Field: "path-pattern", Values: ["/API/*"] }]), false)
  assert.equal(match([{ Field: "path-pattern", Values: ["/api/order?"] }]), true)
  assert.equal(
    match([{ Field: "host-header", HostHeaderConfig: { Values: ["*.example.com"] } }]),
    true,
  )
  assert.equal(
    match([{ Field: "http-request-method", HttpRequestMethodConfig: { Values: ["POST"] } }]),
    false,
  )
  assert.equal(
    match([
      { Field: "query-string", QueryStringConfig: { Values: [{ Key: "tag", Value: "a b" }] } },
    ]),
    true,
  )
  assert.equal(
    match([{ Field: "query-string", QueryStringConfig: { Values: [{ Value: "1" }] } }]),
    true,
  )
  assert.equal(match([{ Field: "source-ip", SourceIpConfig: { Values: ["10.0.0.0/8"] } }]), true)
  // Every condition of a rule must match.
  assert.equal(
    match([
      { Field: "path-pattern", Values: ["/api/*"] },
      { Field: "http-request-method", HttpRequestMethodConfig: { Values: ["POST"] } },
    ]),
    false,
  )
})

test("CIDR blocks hold the addresses they cover", () => {
  assert.equal(inCidr("192.168.1.7", "192.168.1.0/24"), true)
  assert.equal(inCidr("192.168.2.7", "192.168.1.0/24"), false)
  assert.equal(inCidr("8.8.8.8", "0.0.0.0/0"), true)
  assert.equal(inCidr("not an ip", "10.0.0.0/8"), false)
})

test("conditions read in words", () => {
  assert.equal(conditionLabel({ Field: "path-pattern", Values: ["/a", "/b"] }), "path is /a or /b")
  assert.equal(
    conditionLabel({
      Field: "http-header",
      HttpHeaderConfig: { HttpHeaderName: "x-env", Values: ["test"] },
    }),
    "header x-env is test",
  )
})

test("actions read their forward groups, redirect and fixed response", () => {
  assert.deepEqual(action({ Type: "forward", TargetGroupArn: "tg-1" }), {
    kind: "forward",
    groups: [{ arn: "tg-1" }],
  })
  assert.deepEqual(
    action({
      Type: "forward",
      ForwardConfig: {
        TargetGroups: [
          { TargetGroupArn: "a", Weight: 80 },
          { TargetGroupArn: "b", Weight: 20 },
        ],
      },
    }),
    {
      kind: "forward",
      groups: [
        { arn: "a", weight: 80 },
        { arn: "b", weight: 20 },
      ],
    },
  )
  assert.deepEqual(
    action({ Type: "redirect", RedirectConfig: { Path: "/new", StatusCode: "HTTP_301" } }),
    {
      kind: "redirect",
      status: "301",
      to: "#{protocol}://#{host}:#{port}/new",
    },
  )
  assert.deepEqual(
    rule({
      RuleArn: "r",
      Priority: "default",
      IsDefault: true,
      Actions: [
        {
          Type: "fixed-response",
          FixedResponseConfig: { StatusCode: "404", MessageBody: "no route" },
        },
      ],
    }).action,
    { kind: "fixed-response", status: "404", body: "no route" },
  )
})

test("health reads in words and sums up by state", () => {
  assert.equal(reasonLabel("Target.Timeout"), "health check timed out")
  assert.equal(reasonLabel("Something.New"), "Something.New")
  assert.equal(
    healthSummary([
      { id: "a", state: "healthy" },
      { id: "b", state: "unhealthy" },
      { id: "c", state: "unhealthy" },
    ]),
    "1 healthy, 2 unhealthy",
  )
  assert.equal(healthSummary([]), "no targets")
  assert.deepEqual(lbSearch({ tab: "tester" }), { tab: "tester" })
  assert.deepEqual(lbSearch({ tab: "listeners" }), {})
})

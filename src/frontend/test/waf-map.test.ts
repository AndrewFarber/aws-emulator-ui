// WAF's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { Jsonified, WAFV2 } from "../src/api/sdk.ts"
import {
  toWafWebAcl,
  wafIpSet,
  wafKeptMembers,
  wafManagedRuleGroup,
  wafSampledRequests,
  wafWithoutNulls,
} from "../src/api/waf/map.ts"

const aclArn =
  "arn:aws:wafv2:us-east-1:000000000000:regional/webacl/site/a1b2c3d4-5678-90ab-cdef-EXAMPLE11111"

test("null members go, at every depth, and other values stay", () => {
  const read = {
    Name: "block-bad-ips",
    Statement: { IPSetReferenceStatement: { ARN: "arn:x" }, ByteMatchStatement: null },
    Labels: [{ Name: "a", Extra: null }],
    Priority: 0,
  }
  assert.deepEqual(wafWithoutNulls(read), {
    Name: "block-bad-ips",
    Statement: { IPSetReferenceStatement: { ARN: "arn:x" } },
    Labels: [{ Name: "a" }],
    Priority: 0,
  })
})

test("a web ACL's rules come by priority, without their null members", () => {
  // The engine writes members WAF left out as null, so the recorded output has them.
  const ruleB = {
    Name: "rate-limit",
    Priority: 2,
    Action: { Block: {}, Allow: null },
    VisibilityConfig: {
      MetricName: "rate-limit",
      SampledRequestsEnabled: true,
      CloudWatchMetricsEnabled: true,
    },
  } as unknown as Jsonified<WAFV2.Rule>
  const ruleA: Jsonified<WAFV2.Rule> = {
    Name: "common",
    Priority: 1,
    Statement: {
      ManagedRuleGroupStatement: { VendorName: "AWS", Name: "AWSManagedRulesCommonRuleSet" },
    },
    OverrideAction: { None: {} },
    VisibilityConfig: {
      MetricName: "common",
      SampledRequestsEnabled: true,
      CloudWatchMetricsEnabled: true,
    },
  }
  const acl = toWafWebAcl("REGIONAL", {
    WebACL: {
      Name: "site",
      Id: "a1b2c3d4-5678-90ab-cdef-EXAMPLE11111",
      ARN: aclArn,
      Description: "The site's web ACL",
      Capacity: 750,
      DefaultAction: { Block: {} },
      LabelNamespace: "awswaf:000000000000:webacl:site:",
      VisibilityConfig: {
        MetricName: "site",
        SampledRequestsEnabled: true,
        CloudWatchMetricsEnabled: true,
      },
      Rules: [ruleB, ruleA],
    },
    LockToken: "6d3a7c1e-2f7b-4c1d-9b1a-EXAMPLE22222",
  })
  assert.equal(acl.scope, "REGIONAL")
  assert.equal(acl.name, "site")
  assert.equal(acl.arn, aclArn)
  assert.equal(acl.capacity, 750)
  assert.equal(acl.defaultAction, "Block")
  assert.equal(acl.metricName, "site")
  assert.deepEqual(
    acl.rules.map((r) => [r.name, r.priority]),
    [
      ["common", 1],
      ["rate-limit", 2],
    ],
  )
  assert.deepEqual(acl.rules[1].raw.Action, { Block: {} })
})

test("a web ACL missing its optional members allows by default and has no rules", () => {
  const acl = toWafWebAcl("CLOUDFRONT", {
    WebACL: {
      Name: undefined,
      Id: undefined,
      ARN: undefined,
      DefaultAction: undefined,
      VisibilityConfig: undefined,
    },
  })
  assert.deepEqual(acl, {
    scope: "CLOUDFRONT",
    name: "",
    id: "",
    arn: "",
    description: "",
    capacity: 0,
    defaultAction: "Allow",
    labelNamespace: "",
    metricName: "",
    rules: [],
  })
})

test("an update keeps a web ACL's other settings, but not an empty description", () => {
  const kept = wafKeptMembers({
    Name: "site",
    Id: "id",
    ARN: aclArn,
    Description: "",
    TokenDomains: ["example.com"],
    CustomResponseBodies: { blocked: { ContentType: "TEXT_PLAIN", Content: "No." } },
    DefaultAction: { Allow: {} },
    VisibilityConfig: undefined,
  })
  assert.deepEqual(kept, {
    TokenDomains: ["example.com"],
    CustomResponseBodies: { blocked: { ContentType: "TEXT_PLAIN", Content: "No." } },
  })
})

test("a managed rule group keeps its vendor, name and description", () => {
  const group: Jsonified<WAFV2.ManagedRuleGroupSummary> = {
    VendorName: "AWS",
    Name: "AWSManagedRulesCommonRuleSet",
    VersioningSupported: true,
    Description: "Contains rules that are generally applicable to web applications.",
  }
  assert.deepEqual(wafManagedRuleGroup(group), {
    vendor: "AWS",
    name: "AWSManagedRulesCommonRuleSet",
    description: "Contains rules that are generally applicable to web applications.",
  })
  assert.deepEqual(wafManagedRuleGroup({}), { vendor: "", name: "", description: "" })
})

test("sampled requests come newest first, with timestamps as ISO strings", () => {
  const older: Jsonified<WAFV2.SampledHTTPRequest> = {
    Request: {
      ClientIP: "203.0.113.7",
      Country: "US",
      URI: "/login",
      Method: "POST",
      HTTPVersion: "HTTP/1.1",
      Headers: [],
    },
    Weight: 1,
    Timestamp: "2026-12-17T10:00:00.000Z",
    Action: "BLOCK",
    RuleNameWithinRuleGroup: "SizeRestrictions_BODY",
  }
  const newer: Jsonified<WAFV2.SampledHTTPRequest> = {
    Request: { ClientIP: "198.51.100.2", Country: "DE", URI: "/", Method: "GET" },
    Weight: 1,
    Timestamp: "2026-12-17T11:00:00.000Z",
    Action: "ALLOW",
  }
  const samples = wafSampledRequests([older, newer])
  assert.deepEqual(samples, [
    {
      time: "2026-12-17T11:00:00.000Z",
      clientIp: "198.51.100.2",
      country: "DE",
      method: "GET",
      uri: "/",
      action: "ALLOW",
      ruleInGroup: "",
    },
    {
      time: "2026-12-17T10:00:00.000Z",
      clientIp: "203.0.113.7",
      country: "US",
      method: "POST",
      uri: "/login",
      action: "BLOCK",
      ruleInGroup: "SizeRestrictions_BODY",
    },
  ])
})

test("a sampled request missing its request has empty values", () => {
  const samples = wafSampledRequests([{ Request: undefined, Weight: 1 }])
  assert.deepEqual(samples, [
    { time: "", clientIp: "", country: "", method: "", uri: "", action: "", ruleInGroup: "" },
  ])
})

test("an IP set keeps its addresses; one missing its version is IPv4", () => {
  const ipSet: Jsonified<WAFV2.IPSet> = {
    Name: "office",
    Id: "e5f6a7b8-1111-2222-3333-EXAMPLE33333",
    ARN: "arn:aws:wafv2:us-east-1:000000000000:regional/ipset/office/e5f6a7b8",
    Description: "Office addresses",
    IPAddressVersion: "IPV6",
    Addresses: ["2001:db8::/32"],
  }
  assert.deepEqual(wafIpSet("REGIONAL", ipSet), {
    scope: "REGIONAL",
    name: "office",
    id: "e5f6a7b8-1111-2222-3333-EXAMPLE33333",
    arn: "arn:aws:wafv2:us-east-1:000000000000:regional/ipset/office/e5f6a7b8",
    description: "Office addresses",
    version: "IPV6",
    addresses: ["2001:db8::/32"],
  })
  const bare = { Name: "x", Id: "y", ARN: "z" } as Jsonified<WAFV2.IPSet>
  assert.deepEqual(wafIpSet("CLOUDFRONT", bare), {
    scope: "CLOUDFRONT",
    name: "x",
    id: "y",
    arn: "z",
    description: "",
    version: "IPV4",
    addresses: [],
  })
})

// A zone's records as people read, paste and copy them (features/route53/zone-file.ts).

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { ResourceRecord } from "../src/api/route53/client.ts"
import {
  aliasService,
  parseZoneFile,
  recordMatches,
  routingOf,
  zoneFile,
} from "../src/features/route53/zone-file.ts"

const record = (r: Partial<ResourceRecord> & { name: string; type: string }): ResourceRecord => ({
  values: [],
  raw: {},
  ...r,
})

describe("aliases and routing", () => {
  test("an alias's service comes from its target", () => {
    const zone = "ZBHCE419FZEZ0N1"
    assert.equal(
      aliasService({ dnsName: "d1.cloudfront.net.", hostedZoneId: "Z2FDTNDATAQYW2" }, zone),
      "CloudFront",
    )
    assert.equal(
      aliasService({ dnsName: "www.probe.example.com.", hostedZoneId: zone }, zone),
      "This zone",
    )
    assert.equal(
      aliasService(
        { dnsName: "abc.execute-api.us-east-1.amazonaws.com.", hostedZoneId: "Z1" },
        zone,
      ),
      "API Gateway",
    )
    assert.equal(
      aliasService({ dnsName: "web-1.us-east-1.elb.amazonaws.com.", hostedZoneId: "Z2" }, zone),
      "Load balancer",
    )
    assert.equal(
      aliasService({ dnsName: "other.example.org.", hostedZoneId: "Z3" }, zone),
      "Another zone",
    )
  })

  test("routing policies read in words", () => {
    assert.equal(routingOf(record({ name: "w.", type: "A", raw: { Weight: 10 } })), "weight 10")
    assert.equal(
      routingOf(record({ name: "f.", type: "A", raw: { Failover: "PRIMARY" } })),
      "failover primary",
    )
    assert.equal(
      routingOf(record({ name: "m.", type: "A", raw: { MultiValueAnswer: true } })),
      "multivalue",
    )
    assert.equal(routingOf(record({ name: "s.", type: "A" })), undefined)
  })
})

test("the filter matches a name, a value or an alias target, and a type", () => {
  const www = record({ name: "www.probe.example.com.", type: "A", values: ["192.0.2.12"] })
  assert.equal(recordMatches(www, "WWW", ""), true)
  assert.equal(recordMatches(www, "192.0.2", "A"), true)
  assert.equal(recordMatches(www, "192.0.2", "TXT"), false)
  const wildcard = record({
    name: "\\052.dev.probe.example.com.",
    type: "A",
    values: ["192.0.2.20"],
  })
  assert.equal(recordMatches(wildcard, "*.dev", ""), true)
})

describe("BIND lines", () => {
  test("records become lines; an alias becomes a comment", () => {
    const text = zoneFile(
      [
        record({
          name: "www.probe.example.com.",
          type: "A",
          ttl: 300,
          values: ["192.0.2.12", "192.0.2.13"],
        }),
        record({
          name: "cdn.probe.example.com.",
          type: "A",
          alias: {
            dnsName: "d1.cloudfront.net.",
            hostedZoneId: "Z2FDTNDATAQYW2",
            evaluateTargetHealth: false,
          },
        }),
      ],
      "probe.example.com.",
    )
    assert.equal(
      text,
      [
        "$ORIGIN probe.example.com.",
        "www.probe.example.com. 300 IN A 192.0.2.12",
        "www.probe.example.com. 300 IN A 192.0.2.13",
        "; cdn.probe.example.com. A alias to d1.cloudfront.net.",
        "",
      ].join("\n"),
    )
  })

  test("pasted lines: relative names, @, optional TTL and IN, values grouped", () => {
    const parsed = parseZoneFile(
      [
        "$ORIGIN probe.example.com.",
        "www 60 IN A 192.0.2.1 ; first",
        "www A 192.0.2.2",
        '@ TXT "hello world"',
        "mail.other.org. MX 10 mx.other.org.",
      ].join("\n"),
      "probe.example.com.",
    )
    assert.deepEqual(parsed, {
      records: [
        { name: "www.probe.example.com.", type: "A", ttl: 60, values: ["192.0.2.1", "192.0.2.2"] },
        { name: "probe.example.com.", type: "TXT", ttl: 300, values: ['"hello world"'] },
        { name: "mail.other.org.", type: "MX", ttl: 300, values: ["10 mx.other.org."] },
      ],
    })
  })

  test("an unknown type or a missing value is a problem, with its line", () => {
    assert.equal(
      parseZoneFile("www IN NOPE x", "z.").problem,
      'Line 1: "NOPE" isn\'t a type this form adds.',
    )
    assert.equal(parseZoneFile("\nwww A", "z.").problem, "Line 2 has no value.")
  })

  test("what Export writes, Import reads back", () => {
    const records = [record({ name: "www.z.", type: "A", ttl: 300, values: ["192.0.2.1"] })]
    assert.deepEqual(parseZoneFile(zoneFile(records, "z."), "z.").records, [
      { name: "www.z.", type: "A", ttl: 300, values: ["192.0.2.1"] },
    ])
  })
})

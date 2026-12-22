// Route 53's outputs in the shapes its console works with, and its record names.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { ResourceRecord } from "../src/api/route53/client.ts"
import {
  absoluteRecordName,
  bareZoneId,
  decodeDnsName,
  isApexDefault,
  quoteTxtValue,
  toDnsAnswer,
  toHostedZone,
  toResourceRecord,
} from "../src/api/route53/map.ts"
import type { Jsonified, Route53 } from "../src/api/sdk.ts"

test("a zone's ID loses its /hostedzone/ prefix", () => {
  assert.equal(bareZoneId("/hostedzone/Z0123456789ABCDEFGHIJ"), "Z0123456789ABCDEFGHIJ")
  assert.equal(bareZoneId("Z0123456789ABCDEFGHIJ"), "Z0123456789ABCDEFGHIJ")
})

test("an escaped DNS name reads as people write it", () => {
  assert.equal(decodeDnsName("\\052.example.com."), "*.example.com.")
})

test("a typed record name becomes the full name in its zone", () => {
  assert.equal(absoluteRecordName("www", "example.com."), "www.example.com.")
  assert.equal(absoluteRecordName("", "example.com"), "example.com.")
  assert.equal(absoluteRecordName("@", "example.com."), "example.com.")
  assert.equal(absoluteRecordName("api.example.com", "example.com."), "api.example.com.")
})

test("a TXT value is quoted and escaped, unless it already is", () => {
  assert.equal(quoteTxtValue('say "hi"'), '"say \\"hi\\""')
  assert.equal(quoteTxtValue('"v=spf1 -all"'), '"v=spf1 -all"')
})

test("only the apex SOA and NS are the zone's own records", () => {
  const record = (name: string, type: string): ResourceRecord => ({
    name,
    type,
    values: [],
    raw: {},
  })
  assert.equal(isApexDefault(record("example.com.", "SOA"), "example.com"), true)
  assert.equal(isApexDefault(record("example.com.", "NS"), "example.com."), true)
  assert.equal(isApexDefault(record("www.example.com.", "NS"), "example.com."), false)
  assert.equal(isApexDefault(record("example.com.", "A"), "example.com."), false)
})

test("a hosted zone keeps its comment, privacy and record count", () => {
  const zone: Jsonified<Route53.HostedZone> = {
    Id: "/hostedzone/Z0123456789ABCDEFGHIJ",
    Name: "example.com.",
    CallerReference: "4f6c1c1e-6f8a-4b9e-9d3a-0e1f2a3b4c5d",
    Config: { Comment: "Test zone", PrivateZone: true },
    ResourceRecordSetCount: 5,
  }
  assert.deepEqual(toHostedZone(zone), {
    id: "Z0123456789ABCDEFGHIJ",
    name: "example.com.",
    comment: "Test zone",
    private: true,
    recordCount: 5,
  })
})

test("a hosted zone missing its optional members maps to empty values", () => {
  assert.deepEqual(toHostedZone({ Id: "/hostedzone/Z1", Name: "a.com.", CallerReference: "r" }), {
    id: "Z1",
    name: "a.com.",
    comment: "",
    private: false,
    recordCount: 0,
  })
})

test("a record keeps its values, and its raw form without empty members", () => {
  const set: Jsonified<Route53.ResourceRecordSet> = {
    Name: "www.example.com.",
    Type: "A",
    TTL: 300,
    ResourceRecords: [{ Value: "192.0.2.1" }, { Value: "192.0.2.2" }],
    SetIdentifier: "",
  }
  assert.deepEqual(toResourceRecord(set), {
    name: "www.example.com.",
    type: "A",
    ttl: 300,
    values: ["192.0.2.1", "192.0.2.2"],
    alias: undefined,
    setIdentifier: "",
    raw: {
      Name: "www.example.com.",
      Type: "A",
      TTL: 300,
      ResourceRecords: [{ Value: "192.0.2.1" }, { Value: "192.0.2.2" }],
    },
  })
})

test("an alias record has its target and no values", () => {
  const set: Jsonified<Route53.ResourceRecordSet> = {
    Name: "example.com.",
    Type: "A",
    AliasTarget: {
      HostedZoneId: "Z2FDTNDATAQYW2",
      DNSName: "d111111abcdef8.cloudfront.net.",
      EvaluateTargetHealth: false,
    },
  }
  const record = toResourceRecord(set)
  assert.equal(record.ttl, undefined)
  assert.deepEqual(record.values, [])
  assert.deepEqual(record.alias, {
    dnsName: "d111111abcdef8.cloudfront.net.",
    hostedZoneId: "Z2FDTNDATAQYW2",
    evaluateTargetHealth: false,
  })
})

test("a DNS answer keeps what the name server said", () => {
  const output: Jsonified<Route53.TestDNSAnswerResponse> = {
    Nameserver: "ns-1.awsdns-01.org",
    RecordName: "www.example.com",
    RecordType: "A",
    RecordData: ["192.0.2.1"],
    ResponseCode: "NOERROR",
    Protocol: "UDP",
  }
  assert.deepEqual(toDnsAnswer(output), {
    nameserver: "ns-1.awsdns-01.org",
    protocol: "UDP",
    recordData: ["192.0.2.1"],
    responseCode: "NOERROR",
  })
})

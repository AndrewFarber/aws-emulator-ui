// ACM certificates as the console finds, cleans up and links them (features/acm/acm-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import type { AcmCertificate } from "../src/api/acm/client.ts"
import type { HostedZone } from "../src/api/route53/client.ts"
import {
  certificateMatches,
  inUseLink,
  isLeftover,
  zonesToCreate,
} from "../src/features/acm/acm-data.ts"

const certificate = (domain: string, status: string): AcmCertificate => ({
  arn: `arn:aws:acm:us-east-1:000000000000:certificate/${domain}`,
  id: domain,
  domain,
  status,
  type: "AMAZON_ISSUED",
  inUse: false,
})

test("the filter matches a name, ignoring case, and the status chosen", () => {
  const c = certificate("www.Example.com", "ISSUED")
  assert.equal(certificateMatches(c, "example", ""), true)
  assert.equal(certificateMatches(c, "example", "ISSUED"), true)
  assert.equal(certificateMatches(c, "example", "FAILED"), false)
  assert.equal(certificateMatches(c, "other", ""), false)
})

test("failed and timed-out requests are leftovers; the rest aren't", () => {
  assert.equal(isLeftover(certificate("a", "FAILED")), true)
  assert.equal(isLeftover(certificate("a", "VALIDATION_TIMED_OUT")), true)
  assert.equal(isLeftover(certificate("a", "PENDING_VALIDATION")), false)
  assert.equal(isLeftover(certificate("a", "ISSUED")), false)
})

test("a CloudFront distribution in use by links to it; anything else doesn't", () => {
  assert.deepEqual(inUseLink("arn:aws:cloudfront::000000000000:distribution/E2ABC"), {
    kind: "cloudfront",
    distribution: "E2ABC",
  })
  assert.deepEqual(inUseLink("arn:aws:apigateway:us-east-1::/domainnames/api.example.com"), {
    kind: "none",
  })
})

test("zones to create: one per validated domain with no public zone, each once", () => {
  const zone = (name: string, isPrivate = false): HostedZone => ({
    id: name,
    name: `${name}.`,
    comment: "",
    private: isPrivate,
    recordCount: 2,
  })
  const record = (name: string) => ({
    name: `${name}.`,
    type: "CNAME",
    value: "x.acm-validations.aws.",
  })
  const records = [
    { domain: "www.shop.test", record: record("_a.www.shop.test") },
    { domain: "*.api.shop.test", record: record("_b.api.shop.test") },
    { domain: "api.shop.test", record: record("_b.api.shop.test") },
    { domain: "www.example.com", record: record("_c.www.example.com") },
  ]
  assert.deepEqual(zonesToCreate(records, [zone("example.com")]), [
    "www.shop.test",
    "api.shop.test",
  ])
  assert.deepEqual(zonesToCreate(records, [zone("shop.test", true), zone("example.com")]), [
    "www.shop.test",
    "api.shop.test",
  ])
  assert.deepEqual(zonesToCreate(records, [zone("shop.test"), zone("example.com")]), [])
})

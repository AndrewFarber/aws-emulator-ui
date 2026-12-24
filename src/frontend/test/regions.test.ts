// Regions (ontology rule 16): each instance's chosen region, where a global
// service's pages are, WAF's CloudFront scope, and a new bucket's location.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { createBucketInput, regionOfConstraint } from "../src/api/s3/location.ts"
import type { InstanceStatus } from "../src/api/types.ts"
import { scopeWhere } from "../src/api/waf/scope.ts"
import { serviceAt } from "../src/components/nav-paths.ts"
import {
  offeredRegions,
  parseChosenRegions,
  regionOf,
  whereText,
} from "../src/lib/region-choice.ts"

function instance(id: string, region?: string): InstanceStatus {
  return { id, port: Number(id), ownership: "managed", catalog: "1.0.1325", healthy: true, region }
}

describe("an instance's region", () => {
  test("is the one chosen for it, else its run folder's, else us-east-1", () => {
    const chosen = { "9297": "eu-west-1" }
    assert.equal(regionOf(instance("9297", "us-east-1"), chosen), "eu-west-1")
    assert.equal(regionOf(instance("9298", "us-west-2"), chosen), "us-west-2")
    assert.equal(regionOf(instance("9299"), chosen), "us-east-1")
  })

  test("is remembered per instance; storage that can't be read counts as none", () => {
    assert.deepEqual(parseChosenRegions('{"9297":"eu-west-1","9298":"ap-south-1"}'), {
      "9297": "eu-west-1",
      "9298": "ap-south-1",
    })
    assert.deepEqual(parseChosenRegions(null), {})
    assert.deepEqual(parseChosenRegions("{"), {})
    assert.deepEqual(parseChosenRegions("[]"), {})
    assert.deepEqual(parseChosenRegions('"eu-west-1"'), {})
  })

  test("is only ever an offered region: anything else kept is dropped", () => {
    const kept = '{"9297":"eu-west-1","9298":"moon-1","9299":42,"9300":"us-east-1\\nx"}'
    assert.deepEqual(parseChosenRegions(kept), { "9297": "eu-west-1" })
  })

  test("is offered from AWS's regions, with the run folder's added when it isn't one", () => {
    const usual = offeredRegions(instance("9297", "us-east-1"))
    assert.ok(usual.includes("eu-west-1") && usual.includes("us-east-1"))
    const own = offeredRegions(instance("9297", "us-gov-west-1"))
    assert.ok(own.includes("us-gov-west-1"))
    assert.deepEqual([...own].sort(), own)
  })

  test("is named with the instance in copy; a global service's by its home region", () => {
    const where = { instance: "9297", region: "eu-west-1" }
    assert.equal(whereText(where), "9297 (eu-west-1)")
    assert.equal(whereText(where, "sqs"), "9297 (eu-west-1)")
    assert.equal(whereText(where, "route53"), "9297 (us-east-1)")
  })
})

describe("a global service's pages", () => {
  const pages = [
    { path: "/iam/users", service: "iam" },
    { path: "/sqs", service: "sqs" },
  ]

  test("are found from the path: a custom console's, or the catalog's", () => {
    assert.equal(serviceAt("/iam/users", pages), "iam")
    assert.equal(serviceAt("/iam/users/alice", pages), "iam")
    assert.equal(serviceAt("/sqs", pages), "sqs")
    assert.equal(serviceAt("/catalog/route53", pages), "route53")
    assert.equal(serviceAt("/catalog/route53/console", pages), "route53")
    assert.equal(serviceAt("/catalog", pages), undefined)
    assert.equal(serviceAt("/instances", pages), undefined)
    assert.equal(serviceAt("/iam/usersx", pages), undefined)
  })
})

describe("WAF's scopes", () => {
  test("CloudFront's calls go to us-east-1; Regional's to the instance's region", () => {
    const where = { instance: "9297", region: "eu-west-1" }
    assert.deepEqual(scopeWhere(where, "CLOUDFRONT"), { instance: "9297", region: "us-east-1" })
    assert.equal(scopeWhere(where, "REGIONAL"), where)
  })
})

describe("a new bucket", () => {
  test("names its region as its location constraint, except in us-east-1", () => {
    assert.deepEqual(createBucketInput("b", "us-east-1"), { Bucket: "b" })
    assert.deepEqual(createBucketInput("b", "eu-west-1"), {
      Bucket: "b",
      CreateBucketConfiguration: { LocationConstraint: "eu-west-1" },
    })
  })

  test("with no location constraint is in us-east-1", () => {
    assert.equal(regionOfConstraint(undefined), "us-east-1")
    assert.equal(regionOfConstraint(""), "us-east-1")
    assert.equal(regionOfConstraint("eu-west-1"), "eu-west-1")
  })
})

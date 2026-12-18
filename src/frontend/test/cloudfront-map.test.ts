// CloudFront's outputs in the shapes its console works with.

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  distributionCurlExample,
  distributionItems,
  distributionOriginType,
  distributionUrls,
  toDistributionBehavior,
  toDistributionCachePolicy,
  toDistributionDetails,
  toDistributionFunction,
  toDistributionInvalidation,
  toDistributionSummary,
} from "../src/api/cloudfront/map.ts"
import type { CloudFront, Jsonified } from "../src/api/sdk.ts"

const s3Origin: Jsonified<CloudFront.Origin> = {
  Id: "s3-site",
  DomainName: "site.s3.us-east-1.amazonaws.com",
  OriginPath: "",
  OriginAccessControlId: "E2QWRUHAPOMQZL",
  S3OriginConfig: { OriginAccessIdentity: "" },
}

const customOrigin: Jsonified<CloudFront.Origin> = {
  Id: "custom-api.example.com",
  DomainName: "api.example.com",
  OriginPath: "/v1",
  OriginAccessControlId: "",
  CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: "https-only" },
}

test("a CloudFront list's items, or none without any", () => {
  const methods: Jsonified<CloudFront.AllowedMethods> = { Quantity: 2, Items: ["GET", "HEAD"] }
  const noAliases: Jsonified<CloudFront.Aliases> = { Quantity: 0 }
  assert.deepEqual(distributionItems(methods), ["GET", "HEAD"])
  assert.deepEqual(distributionItems(noAliases), [])
  assert.deepEqual(distributionItems(undefined), [])
})

test("an origin's type is which of its configurations is set", () => {
  assert.equal(distributionOriginType(s3Origin), "S3")
  assert.equal(distributionOriginType(customOrigin), "Custom")
  const vpcOrigin: Jsonified<CloudFront.Origin> = {
    Id: "vpc-app",
    DomainName: "app.internal",
    VpcOriginConfig: { VpcOriginId: "vo_0123456789abcdef" },
  }
  assert.equal(distributionOriginType(vpcOrigin), "VPC")
})

test("a list entry names each origin's domain", () => {
  const summary: Jsonified<CloudFront.DistributionSummary> = {
    Id: "E1A2B3C4D5E6F7",
    ARN: "arn:aws:cloudfront::000000000000:distribution/E1A2B3C4D5E6F7",
    Status: "Deployed",
    LastModifiedTime: "2026-12-17T10:15:00Z",
    DomainName: "127.0.0.1:4600",
    Aliases: { Quantity: 0 },
    Origins: { Quantity: 2, Items: [s3Origin, customOrigin] },
    DefaultCacheBehavior: { TargetOriginId: "s3-site", ViewerProtocolPolicy: "allow-all" },
    CacheBehaviors: { Quantity: 0 },
    CustomErrorResponses: { Quantity: 0 },
    Comment: "Site",
    PriceClass: "PriceClass_All",
    Enabled: true,
    ViewerCertificate: { CloudFrontDefaultCertificate: true },
    Restrictions: { GeoRestriction: { RestrictionType: "none", Quantity: 0 } },
    WebACLId: "",
    HttpVersion: "http2",
    IsIPV6Enabled: true,
    Staging: false,
  }
  assert.deepEqual(toDistributionSummary(summary), {
    id: "E1A2B3C4D5E6F7",
    arn: "arn:aws:cloudfront::000000000000:distribution/E1A2B3C4D5E6F7",
    domainName: "127.0.0.1:4600",
    status: "Deployed",
    enabled: true,
    comment: "Site",
    originDomains: ["site.s3.us-east-1.amazonaws.com", "api.example.com"],
  })
})

test("a list entry missing its members is a disabled, empty one", () => {
  const empty: Jsonified<CloudFront.DistributionSummary> = {
    Id: undefined,
    ARN: undefined,
    Status: undefined,
    LastModifiedTime: undefined,
    DomainName: undefined,
    Aliases: undefined,
    Origins: undefined,
    DefaultCacheBehavior: undefined,
    CacheBehaviors: undefined,
    CustomErrorResponses: undefined,
    Comment: undefined,
    PriceClass: undefined,
    Enabled: undefined,
    ViewerCertificate: undefined,
    Restrictions: undefined,
    WebACLId: undefined,
    HttpVersion: undefined,
    IsIPV6Enabled: undefined,
    Staging: undefined,
  }
  assert.deepEqual(toDistributionSummary(empty), {
    id: "",
    arn: "",
    domainName: "",
    status: "",
    enabled: false,
    comment: "",
    originDomains: [],
  })
})

test("the default behavior has no path pattern; an empty cache policy is none", () => {
  const behavior = toDistributionBehavior({
    TargetOriginId: "s3-site",
    ViewerProtocolPolicy: "redirect-to-https",
    CachePolicyId: "",
  })
  assert.deepEqual(behavior, {
    pathPattern: undefined,
    targetOriginId: "s3-site",
    viewerProtocolPolicy: "redirect-to-https",
    cachePolicyId: undefined,
    allowedMethods: [],
    functions: [],
  })
})

test("a path behavior keeps its pattern, methods and functions", () => {
  const behavior: Jsonified<CloudFront.CacheBehavior> = {
    PathPattern: "/api/*",
    TargetOriginId: "custom-api.example.com",
    ViewerProtocolPolicy: "https-only",
    CachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
    AllowedMethods: { Quantity: 2, Items: ["GET", "HEAD"] },
    FunctionAssociations: {
      Quantity: 1,
      Items: [
        {
          EventType: "viewer-request",
          FunctionARN: "arn:aws:cloudfront::000000000000:function/rewrite",
        },
      ],
    },
  }
  assert.deepEqual(toDistributionBehavior(behavior), {
    pathPattern: "/api/*",
    targetOriginId: "custom-api.example.com",
    viewerProtocolPolicy: "https-only",
    cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
    allowedMethods: ["GET", "HEAD"],
    functions: [
      {
        event: "viewer-request",
        functionArn: "arn:aws:cloudfront::000000000000:function/rewrite",
      },
    ],
  })
})

test("a distribution's details list its origins, then the default behavior first", () => {
  const distribution: Jsonified<CloudFront.Distribution> = {
    Id: "E1A2B3C4D5E6F7",
    ARN: "arn:aws:cloudfront::000000000000:distribution/E1A2B3C4D5E6F7",
    Status: "InProgress",
    LastModifiedTime: "2026-12-17T10:15:00Z",
    InProgressInvalidationBatches: 0,
    DomainName: "127.0.0.1:4600",
    DistributionConfig: {
      CallerReference: "slipwork-1",
      Comment: "Site",
      Enabled: true,
      PriceClass: "PriceClass_All",
      DefaultRootObject: "index.html",
      WebACLId: "",
      Aliases: { Quantity: 1, Items: ["www.example.com"] },
      Origins: { Quantity: 2, Items: [s3Origin, customOrigin] },
      DefaultCacheBehavior: { TargetOriginId: "s3-site", ViewerProtocolPolicy: "allow-all" },
      CacheBehaviors: {
        Quantity: 1,
        Items: [
          {
            PathPattern: "/api/*",
            TargetOriginId: "custom-api.example.com",
            ViewerProtocolPolicy: "https-only",
          },
        ],
      },
    },
  }
  const details = toDistributionDetails(distribution)
  assert.equal(details.status, "InProgress")
  assert.equal(details.enabled, true)
  assert.equal(details.priceClass, "PriceClass_All")
  assert.deepEqual(details.aliases, ["www.example.com"])
  assert.equal(details.defaultRootObject, "index.html")
  assert.equal(details.webAclId, "")
  assert.equal(details.lastModified, "2026-12-17T10:15:00Z")
  assert.deepEqual(details.originDomains, ["site.s3.us-east-1.amazonaws.com", "api.example.com"])
  assert.deepEqual(details.origins, [
    {
      id: "s3-site",
      domainName: "site.s3.us-east-1.amazonaws.com",
      type: "S3",
      path: "",
      originAccessControlId: "E2QWRUHAPOMQZL",
    },
    {
      id: "custom-api.example.com",
      domainName: "api.example.com",
      type: "Custom",
      path: "/v1",
      originAccessControlId: undefined,
    },
  ])
  assert.deepEqual(
    details.behaviors.map((b) => b.pathPattern),
    [undefined, "/api/*"],
  )
})

test("a distribution without a configuration is an error", () => {
  assert.throws(
    () =>
      toDistributionDetails({
        Id: "E1A2B3C4D5E6F7",
        ARN: undefined,
        Status: undefined,
        LastModifiedTime: undefined,
        InProgressInvalidationBatches: undefined,
        DomainName: undefined,
        DistributionConfig: undefined,
      }),
    /no configuration for distribution E1A2B3C4D5E6F7/,
  )
})

test("an invalidation, a function and a cache policy in the UI's shapes", () => {
  const invalidation: Jsonified<CloudFront.InvalidationSummary> = {
    Id: "I2J0I21PCUYOIK",
    CreateTime: "2026-12-17T10:15:00Z",
    Status: "Completed",
  }
  assert.deepEqual(toDistributionInvalidation(invalidation), {
    id: "I2J0I21PCUYOIK",
    status: "Completed",
    created: "2026-12-17T10:15:00Z",
  })
  const blank = { Id: undefined, CreateTime: undefined, Status: undefined }
  assert.deepEqual(toDistributionInvalidation(blank), { id: "", status: "", created: "" })

  const summary: Jsonified<CloudFront.FunctionSummary> = {
    Name: "rewrite",
    FunctionConfig: { Comment: "", Runtime: "cloudfront-js-2.0" },
    FunctionMetadata: {
      FunctionARN: "arn:aws:cloudfront::000000000000:function/rewrite",
      Stage: "LIVE",
      LastModifiedTime: "2026-12-17T10:15:00Z",
    },
  }
  assert.deepEqual(toDistributionFunction(summary), {
    name: "rewrite",
    arn: "arn:aws:cloudfront::000000000000:function/rewrite",
  })

  const policy: Jsonified<CloudFront.CachePolicySummary> = {
    Type: "managed",
    CachePolicy: {
      Id: "658327ea-f89d-4fab-a63d-7e88639e58f6",
      LastModifiedTime: "2026-12-17T10:15:00Z",
      CachePolicyConfig: { Name: "Managed-CachingOptimized", MinTTL: 1 },
    },
  }
  assert.deepEqual(toDistributionCachePolicy(policy), {
    id: "658327ea-f89d-4fab-a63d-7e88639e58f6",
    name: "Managed-CachingOptimized",
    managed: true,
  })
  assert.deepEqual(toDistributionCachePolicy({ Type: "custom", CachePolicy: undefined }), {
    id: "",
    name: "",
    managed: false,
  })
})

test("an instance serves a distribution at its own listener and under its endpoint", () => {
  const distribution = { id: "E1A2B3C4D5E6F7", domainName: "127.0.0.1:4600" }
  assert.deepEqual(distributionUrls(distribution, "https://127.0.0.1:4566"), [
    "https://127.0.0.1:4600",
    "https://127.0.0.1:4566/_aws/cloudfront/E1A2B3C4D5E6F7",
  ])
})

test("a cloudfront.net domain name isn't reachable, and no endpoint gives no path URL", () => {
  const distribution = { id: "E1A2B3C4D5E6F7", domainName: "d111111abcdef8.cloudfront.net" }
  assert.deepEqual(distributionUrls(distribution, undefined), [])
})

test("the curl example fetches a path without checking the certificate", () => {
  assert.equal(
    distributionCurlExample("https://127.0.0.1:4600", "/index.html"),
    "curl -k https://127.0.0.1:4600/index.html",
  )
})

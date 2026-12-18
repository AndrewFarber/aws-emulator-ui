// CloudFront: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { CloudFront, Jsonified } from "../sdk"
import type {
  DistributionCacheBehavior,
  DistributionCachePolicy,
  DistributionDetails,
  DistributionFunction,
  DistributionInvalidation,
  DistributionSummary,
} from "./client"

/** The items of a CloudFront list (Quantity plus Items); none when it has none. */
export function distributionItems<T>(list: { Items?: T[] | undefined } | undefined): T[] {
  return list?.Items ?? []
}

/** The type of an origin, from which of its configurations is set. */
export function distributionOriginType(origin: Jsonified<CloudFront.Origin>): string {
  if (origin.S3OriginConfig) {
    return "S3"
  }
  if (origin.VpcOriginConfig) {
    return "VPC"
  }
  return "Custom"
}

/** One entry of ListDistributions, as the list shows it. */
export function toDistributionSummary(
  d: Jsonified<CloudFront.DistributionSummary>,
): DistributionSummary {
  return {
    id: d.Id ?? "",
    arn: d.ARN ?? "",
    domainName: d.DomainName ?? "",
    status: d.Status ?? "",
    enabled: d.Enabled ?? false,
    comment: d.Comment ?? "",
    originDomains: distributionItems(d.Origins).map((o) => o.DomainName ?? ""),
  }
}

/** A cache behavior, the default one or one matched by its path pattern. */
export function toDistributionBehavior(
  behavior: Jsonified<CloudFront.DefaultCacheBehavior> | Jsonified<CloudFront.CacheBehavior>,
): DistributionCacheBehavior {
  return {
    // The default behavior has no path pattern.
    pathPattern: "PathPattern" in behavior ? behavior.PathPattern : undefined,
    targetOriginId: behavior.TargetOriginId ?? "",
    viewerProtocolPolicy: behavior.ViewerProtocolPolicy ?? "",
    cachePolicyId: behavior.CachePolicyId || undefined,
    allowedMethods: distributionItems(behavior.AllowedMethods),
    functions: distributionItems(behavior.FunctionAssociations).map((f) => ({
      event: f.EventType ?? "",
      functionArn: f.FunctionARN ?? "",
    })),
  }
}

/** A distribution as its page shows it; one without a configuration is an error. */
export function toDistributionDetails(
  distribution: Jsonified<CloudFront.Distribution>,
): DistributionDetails {
  const config = distribution.DistributionConfig
  if (!config) {
    throw new Error(`CloudFront returned no configuration for distribution ${distribution.Id}`)
  }
  const origins = distributionItems(config.Origins)
  const defaultBehavior = config.DefaultCacheBehavior ? [config.DefaultCacheBehavior] : []
  const behaviors = [...defaultBehavior, ...distributionItems(config.CacheBehaviors)]
  return {
    id: distribution.Id ?? "",
    arn: distribution.ARN ?? "",
    domainName: distribution.DomainName ?? "",
    status: distribution.Status ?? "",
    enabled: config.Enabled ?? false,
    comment: config.Comment ?? "",
    originDomains: origins.map((o) => o.DomainName ?? ""),
    priceClass: config.PriceClass ?? "",
    aliases: distributionItems(config.Aliases),
    defaultRootObject: config.DefaultRootObject ?? "",
    webAclId: config.WebACLId ?? "",
    lastModified: distribution.LastModifiedTime ?? "",
    origins: origins.map((o) => ({
      id: o.Id ?? "",
      domainName: o.DomainName ?? "",
      type: distributionOriginType(o),
      path: o.OriginPath ?? "",
      originAccessControlId: o.OriginAccessControlId || undefined,
    })),
    behaviors: behaviors.map(toDistributionBehavior),
  }
}

/** One entry of ListInvalidations. */
export function toDistributionInvalidation(
  i: Jsonified<CloudFront.InvalidationSummary>,
): DistributionInvalidation {
  return { id: i.Id ?? "", status: i.Status ?? "", created: i.CreateTime ?? "" }
}

/** One entry of ListFunctions: a function's name and ARN. */
export function toDistributionFunction(
  f: Jsonified<CloudFront.FunctionSummary>,
): DistributionFunction {
  return { name: f.Name ?? "", arn: f.FunctionMetadata?.FunctionARN ?? "" }
}

/** One entry of ListCachePolicies. */
export function toDistributionCachePolicy(
  p: Jsonified<CloudFront.CachePolicySummary>,
): DistributionCachePolicy {
  return {
    id: p.CachePolicy?.Id ?? "",
    name: p.CachePolicy?.CachePolicyConfig?.Name ?? "",
    managed: p.Type === "managed",
  }
}

/** Whether a distribution's domain name is one this machine can't reach (CloudFront's own zone). */
function isCloudFrontZoneName(domainName: string): boolean {
  return domainName.endsWith(".cloudfront.net")
}

/**
 * The base URLs at which an instance serves a distribution: its domain name,
 * which on an instance is the host:port of the distribution's own listener,
 * and the reserved path /_aws/cloudfront/<id> under the instance's endpoint.
 */
export function distributionUrls(
  distribution: { id: string; domainName: string },
  endpoint: string | undefined,
): string[] {
  const urls: string[] = []
  if (distribution.domainName && !isCloudFrontZoneName(distribution.domainName)) {
    urls.push(`https://${distribution.domainName}`)
  }
  if (endpoint) {
    urls.push(`${endpoint}/_aws/cloudfront/${distribution.id}`)
  }
  return urls
}

/** A curl command that fetches one path from a distribution, skipping the certificate check. */
export function distributionCurlExample(baseUrl: string, path: string): string {
  return `curl -k ${baseUrl}${path}`
}

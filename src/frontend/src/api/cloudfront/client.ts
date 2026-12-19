// CloudFront: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { hasCode, type PolicyDocument, type PolicyStatement, sdkCall } from "../client"
import type { CloudFront, Jsonified, S3 } from "../sdk"
import {
  distributionItems,
  toDistributionCachePolicy,
  toDistributionDetails,
  toDistributionFunction,
  toDistributionInvalidation,
  toDistributionSummary,
} from "./map"

export { distributionUrls } from "./map"

/** The managed cache policies a new distribution can use, by their names. */
export const distributionCachePolicies = {
  optimized: "Managed-CachingOptimized",
  disabled: "Managed-CachingDisabled",
} as const

/** Which managed cache policy a new distribution uses. */
export type DistributionCaching = keyof typeof distributionCachePolicies

/** How a cache behavior answers viewers' HTTP and HTTPS requests. */
export const distributionViewerProtocolPolicies = [
  "redirect-to-https",
  "https-only",
  "allow-all",
] as const

export type DistributionViewerProtocolPolicy = (typeof distributionViewerProtocolPolicies)[number]

/** The events a CloudFront Function can run on. */
export const distributionFunctionEvents = ["viewer-request", "viewer-response"] as const

export type DistributionFunctionEvent = (typeof distributionFunctionEvents)[number]

/** A distribution as the list shows it. */
export type DistributionSummary = {
  id: string
  arn: string
  /** Where viewers reach it. On an instance, the host:port of the distribution's own listener. */
  domainName: string
  /** InProgress while a change propagates, then Deployed. */
  status: string
  enabled: boolean
  comment: string
  /** Each origin's domain name. */
  originDomains: string[]
}

/** One origin: where the distribution fetches what viewers ask for. */
export type DistributionOrigin = {
  id: string
  domainName: string
  /** S3, Custom or VPC. */
  type: string
  path: string
  originAccessControlId?: string
}

/** A function that runs on one event of a cache behavior. */
export type DistributionFunctionAssociation = { event: string; functionArn: string }

/** One cache behavior: how the requests it matches are answered. */
export type DistributionCacheBehavior = {
  /** The path pattern it matches; undefined for the default behavior, which matches the rest. */
  pathPattern?: string
  targetOriginId: string
  viewerProtocolPolicy: string
  cachePolicyId?: string
  allowedMethods: string[]
  functions: DistributionFunctionAssociation[]
}

/** A distribution as its page shows it. */
export type DistributionDetails = DistributionSummary & {
  priceClass: string
  aliases: string[]
  defaultRootObject: string
  /** The web ACL that protects it; empty when there's none. */
  webAclId: string
  lastModified: string
  origins: DistributionOrigin[]
  /** The default behavior first, then the others in the order they're matched. */
  behaviors: DistributionCacheBehavior[]
}

/** Where a new distribution fetches from: an S3 bucket, or any other domain. */
export type NewDistributionOrigin =
  | {
      type: "s3"
      bucket: string
      /** Adds the bucket policy statement that lets the distribution read the bucket. */
      allowRead: boolean
    }
  | { type: "custom"; domainName: string }

/** What creating a distribution takes. */
export type NewDistribution = {
  origin: NewDistributionOrigin
  defaultRootObject: string
  viewerProtocolPolicy: DistributionViewerProtocolPolicy
  caching: DistributionCaching
  comment: string
}

/** A created distribution: its ID, and why the bucket policy couldn't be added, if it couldn't. */
export type CreatedDistribution = { id: string; policyError?: string }

/** Where deleting a distribution is: it must be disabled and deployed before it can go. */
export type DistributionDeleteStep = "disabling" | "deploying" | "deleting"

/** An invalidation: paths removed from the distribution's edge caches. */
export type DistributionInvalidation = { id: string; status: string; created: string }

/** A CloudFront Function's LIVE stage, which a cache behavior can run. */
export type DistributionFunction = { name: string; arn: string }

/** A cache policy: how long the edge caches answers, and what it caches them by. */
export type DistributionCachePolicy = { id: string; name: string; managed: boolean }

// CloudFront's distributions, as they cross in a call. A configuration read is
// sent back with the members the UI doesn't read as they came.
type DistributionJson = Jsonified<CloudFront.Distribution>
type DistributionConfigJson = Jsonified<CloudFront.DistributionConfig>
type DistributionOriginJson = Jsonified<CloudFront.Origin>

const cloudFrontService = "cloudfront"

/** How often deleting a distribution checks whether it is deployed yet. */
const distributionDeployPollMs = 1_000

/** How long deleting waits for a disabled distribution to deploy; AWS can take minutes. */
const distributionDeployTimeoutMs = 30 * 60_000

/** A CloudFront list as the engine takes it: its items and how many there are. */
function toDistributionItems<T>(items: T[]) {
  return { Quantity: items.length, Items: items }
}

/** A distribution, with its status and configuration. */
async function getDistributionJson(instance: string, id: string): Promise<DistributionJson> {
  const output = await sdkCall<CloudFront.GetDistributionRequest, CloudFront.GetDistributionResult>(
    instance,
    cloudFrontService,
    "GetDistribution",
    { Id: id },
  )
  if (!output.Distribution) {
    throw new Error(`CloudFront returned no distribution for ${id}`)
  }
  return output.Distribution
}

/** A distribution's configuration and the ETag an update must name. */
async function getDistributionConfig(instance: string, id: string) {
  const output = await sdkCall<
    CloudFront.GetDistributionConfigRequest,
    CloudFront.GetDistributionConfigResult
  >(instance, cloudFrontService, "GetDistributionConfig", { Id: id })
  if (!output.DistributionConfig) {
    throw new Error(`CloudFront returned no configuration for distribution ${id}`)
  }
  return { DistributionConfig: output.DistributionConfig, ETag: output.ETag }
}

/** Writes a distribution's whole configuration, at the version it was read at. */
function updateDistribution(
  instance: string,
  id: string,
  etag: string | undefined,
  config: DistributionConfigJson,
) {
  return sdkCall<CloudFront.UpdateDistributionRequest, CloudFront.UpdateDistributionResult>(
    instance,
    cloudFrontService,
    "UpdateDistribution",
    { Id: id, IfMatch: etag, DistributionConfig: config },
  )
}

/** Reads a distribution's configuration, changes it and writes it back. */
async function changeDistributionConfig(
  instance: string,
  id: string,
  change: (config: DistributionConfigJson) => DistributionConfigJson,
) {
  const current = await getDistributionConfig(instance, id)
  await updateDistribution(instance, id, current.ETag, change(current.DistributionConfig))
}

/** Waits until a distribution's last change has propagated, so it reports Deployed. */
async function waitUntilDistributionDeployed(instance: string, id: string) {
  const deadline = Date.now() + distributionDeployTimeoutMs
  while (Date.now() < deadline) {
    const distribution = await getDistributionJson(instance, id)
    if (distribution.Status === "Deployed") {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, distributionDeployPollMs))
  }
  throw new Error(`Distribution ${id} didn't finish deploying in 30 minutes`)
}

/** The ID of a managed cache policy, by its name. */
async function managedCachePolicyId(instance: string, name: string): Promise<string> {
  const policies = await cloudFront.listCachePolicies(instance)
  const policy = policies.find((p) => p.managed && p.name === name)
  if (!policy) {
    throw new Error(`The instance has no managed cache policy ${name}`)
  }
  return policy.id
}

/** A bucket's regional domain name, which a distribution fetches its objects from. */
async function bucketOriginDomain(instance: string, bucket: string): Promise<string> {
  const output = await sdkCall<S3.GetBucketLocationRequest, S3.GetBucketLocationOutput>(
    instance,
    "s3",
    "GetBucketLocation",
    { Bucket: bucket },
  )
  // A bucket in us-east-1 has no location constraint.
  const region = output.LocationConstraint || "us-east-1"
  return `${bucket}.s3.${region}.amazonaws.com`
}

/**
 * The ID of the origin access control named after an origin's domain, created
 * when there's none yet. It makes the distribution sign its requests to the bucket.
 */
async function originAccessControlFor(instance: string, originDomain: string): Promise<string> {
  let marker: string | undefined
  do {
    const output = await sdkCall<
      CloudFront.ListOriginAccessControlsRequest,
      CloudFront.ListOriginAccessControlsResult
    >(instance, cloudFrontService, "ListOriginAccessControls", marker ? { Marker: marker } : {})
    const list = output.OriginAccessControlList
    const match = distributionItems(list).find((c) => c.Name === originDomain)
    if (match?.Id) {
      return match.Id
    }
    marker = list?.NextMarker ?? undefined
  } while (marker)
  const created = await sdkCall<
    CloudFront.CreateOriginAccessControlRequest,
    CloudFront.CreateOriginAccessControlResult
  >(instance, cloudFrontService, "CreateOriginAccessControl", {
    OriginAccessControlConfig: {
      Name: originDomain,
      Description: "Lets CloudFront read the bucket (made by Slipwork)",
      OriginAccessControlOriginType: "s3",
      SigningBehavior: "always",
      SigningProtocol: "sigv4",
    },
  })
  if (!created.OriginAccessControl?.Id) {
    throw new Error(`CloudFront returned no origin access control for ${originDomain}`)
  }
  return created.OriginAccessControl.Id
}

/** The origin a new distribution fetches from, as CreateDistribution takes it. */
async function newDistributionOriginJson(
  instance: string,
  origin: NewDistributionOrigin,
): Promise<DistributionOriginJson & { Id: string }> {
  if (origin.type === "custom") {
    const domainName = origin.domainName.trim()
    return {
      Id: `custom-${domainName}`,
      DomainName: domainName,
      CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: "https-only" },
    }
  }
  const domainName = await bucketOriginDomain(instance, origin.bucket)
  return {
    Id: `s3-${origin.bucket}`,
    DomainName: domainName,
    OriginAccessControlId: await originAccessControlFor(instance, domainName),
    // Empty: the origin access control signs the requests, not a legacy identity.
    S3OriginConfig: { OriginAccessIdentity: "" },
  }
}

export const cloudFront = {
  /** The distributions whose behaviors run a function, with which behaviors, read from each one. */
  distributionsUsing: async (
    instance: string,
    functionArn: string,
  ): Promise<{ id: string; behaviors: string[] }[]> => {
    const summaries = await cloudFront.listDistributions(instance)
    const details = await Promise.all(
      summaries.map((d) => cloudFront.getDistribution(instance, d.id)),
    )
    return details
      .map((d) => ({
        id: d.id,
        behaviors: d.behaviors
          .filter((b) => b.functions.some((f) => f.functionArn === functionArn))
          .map((b) => b.pathPattern ?? "Default (*)"),
      }))
      .filter((d) => d.behaviors.length > 0)
  },
  /** A distribution's whole configuration as CloudFront returns it, formatted. */
  configJson: async (instance: string, id: string): Promise<string> => {
    const { DistributionConfig } = await getDistributionConfig(instance, id)
    return JSON.stringify(DistributionConfig, null, 2)
  },

  /** Every distribution, following NextMarker through the pages. */
  listDistributions: async (instance: string): Promise<DistributionSummary[]> => {
    const distributions: DistributionSummary[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        CloudFront.ListDistributionsRequest,
        CloudFront.ListDistributionsResult
      >(instance, cloudFrontService, "ListDistributions", marker ? { Marker: marker } : {})
      const list = output.DistributionList
      for (const d of distributionItems(list)) {
        distributions.push(toDistributionSummary(d))
      }
      marker = list?.NextMarker ?? undefined
    } while (marker)
    return distributions
  },

  /** One distribution, with its origins and cache behaviors. */
  getDistribution: async (instance: string, id: string): Promise<DistributionDetails> => {
    const distribution = await getDistributionJson(instance, id)
    return toDistributionDetails(distribution)
  },

  /**
   * Creates an enabled distribution with one origin and a default cache
   * behavior. An S3 origin gets an origin access control; with allowRead, the
   * bucket's policy then lets the distribution read it, which needs the
   * distribution's ARN, so it comes after the create.
   */
  createDistribution: async (
    instance: string,
    distribution: NewDistribution,
  ): Promise<CreatedDistribution> => {
    const origin = await newDistributionOriginJson(instance, distribution.origin)
    const cachePolicyName = distributionCachePolicies[distribution.caching]
    const cachePolicyId = await managedCachePolicyId(instance, cachePolicyName)
    const output = await sdkCall<
      CloudFront.CreateDistributionRequest,
      CloudFront.CreateDistributionResult
    >(instance, cloudFrontService, "CreateDistribution", {
      DistributionConfig: {
        CallerReference: `slipwork-${crypto.randomUUID()}`,
        Comment: distribution.comment.trim(),
        Enabled: true,
        DefaultRootObject: distribution.defaultRootObject.trim(),
        Origins: toDistributionItems([origin]),
        DefaultCacheBehavior: {
          TargetOriginId: origin.Id,
          ViewerProtocolPolicy: distribution.viewerProtocolPolicy,
          CachePolicyId: cachePolicyId,
        },
      },
    })
    const created = output.Distribution
    if (!created?.Id) {
      throw new Error("CloudFront returned no distribution")
    }
    if (distribution.origin.type !== "s3" || !distribution.origin.allowRead) {
      return { id: created.Id }
    }
    try {
      await cloudFront.allowDistributionRead(
        instance,
        distribution.origin.bucket,
        created.ARN ?? "",
      )
    } catch (err) {
      const policyError = err instanceof Error ? err.message : String(err)
      return { id: created.Id, policyError }
    }
    return { id: created.Id }
  },

  /**
   * Adds the statement that lets one distribution read a bucket's objects:
   * cloudfront.amazonaws.com may call s3:GetObject when AWS:SourceArn is the
   * distribution. Added only once; the policy's other statements are kept.
   */
  allowDistributionRead: async (instance: string, bucket: string, distributionArn: string) => {
    let current: string | undefined
    try {
      const output = await sdkCall<S3.GetBucketPolicyRequest, S3.GetBucketPolicyOutput>(
        instance,
        "s3",
        "GetBucketPolicy",
        { Bucket: bucket },
      )
      current = output.Policy
    } catch (err) {
      if (!hasCode(err, "NoSuchBucketPolicy")) {
        throw err
      }
    }
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const wanted: PolicyStatement = {
      Effect: "Allow",
      Principal: { Service: "cloudfront.amazonaws.com" },
      Action: "s3:GetObject",
      Resource: `arn:aws:s3:::${bucket}/*`,
      Condition: { StringEquals: { "AWS:SourceArn": distributionArn } },
    }
    const present = statements.some((s) => JSON.stringify(s) === JSON.stringify(wanted))
    if (present) {
      return
    }
    await sdkCall<S3.PutBucketPolicyRequest, object>(instance, "s3", "PutBucketPolicy", {
      Bucket: bucket,
      Policy: JSON.stringify({ ...policy, Statement: [...statements, wanted] }),
    })
  },

  /** Enables or disables a distribution; a disabled one serves nothing. */
  setEnabled: (instance: string, id: string, enabled: boolean) =>
    changeDistributionConfig(instance, id, (config) => ({ ...config, Enabled: enabled })),

  /** Replaces the functions the default cache behavior runs. */
  setDefaultBehaviorFunctions: (
    instance: string,
    id: string,
    functions: DistributionFunctionAssociation[],
  ) =>
    changeDistributionConfig(instance, id, (config) => {
      if (!config.DefaultCacheBehavior) {
        throw new Error(`Distribution ${id} has no default cache behavior`)
      }
      const associations = functions.map((f) => ({
        EventType: f.event as CloudFront.EventType,
        FunctionARN: f.functionArn,
      }))
      const behavior = { ...config.DefaultCacheBehavior }
      behavior.FunctionAssociations = toDistributionItems(associations)
      return { ...config, DefaultCacheBehavior: behavior }
    }),

  /** Sets the web ACL that protects a distribution; empty removes it. */
  setWebAcl: (instance: string, id: string, webAclId: string) =>
    changeDistributionConfig(instance, id, (config) => ({ ...config, WebACLId: webAclId.trim() })),

  /**
   * Deletes a distribution. CloudFront deletes only a disabled, deployed one,
   * so an enabled one is disabled first, then waited for. onStep tells where it is.
   */
  deleteDistribution: async (
    instance: string,
    id: string,
    onStep: (step: DistributionDeleteStep) => void,
  ) => {
    const current = await getDistributionConfig(instance, id)
    if (current.DistributionConfig.Enabled) {
      onStep("disabling")
      const disabled = { ...current.DistributionConfig, Enabled: false }
      await updateDistribution(instance, id, current.ETag, disabled)
    }
    onStep("deploying")
    await waitUntilDistributionDeployed(instance, id)
    onStep("deleting")
    // The disable changed the ETag, so the delete names the latest one.
    const latest = await getDistributionConfig(instance, id)
    await sdkCall<CloudFront.DeleteDistributionRequest, object>(
      instance,
      cloudFrontService,
      "DeleteDistribution",
      { Id: id, IfMatch: latest.ETag },
    )
  },

  /** A distribution's invalidations, newest first. */
  listInvalidations: async (instance: string, id: string): Promise<DistributionInvalidation[]> => {
    const invalidations: DistributionInvalidation[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        CloudFront.ListInvalidationsRequest,
        CloudFront.ListInvalidationsResult
      >(instance, cloudFrontService, "ListInvalidations", {
        DistributionId: id,
        ...(marker ? { Marker: marker } : {}),
      })
      const list = output.InvalidationList
      for (const i of distributionItems(list)) {
        invalidations.push(toDistributionInvalidation(i))
      }
      marker = list?.NextMarker ?? undefined
    } while (marker)
    return invalidations.sort((a, b) => b.created.localeCompare(a.created))
  },

  /** Removes the objects the paths match from the distribution's edge caches. */
  createInvalidation: (instance: string, id: string, paths: string[]) =>
    sdkCall<CloudFront.CreateInvalidationRequest, CloudFront.CreateInvalidationResult>(
      instance,
      cloudFrontService,
      "CreateInvalidation",
      {
        DistributionId: id,
        InvalidationBatch: {
          CallerReference: `slipwork-${crypto.randomUUID()}`,
          Paths: toDistributionItems(paths),
        },
      },
    ),

  /** Every CloudFront Function's LIVE stage, which is what a cache behavior can run. */
  listLiveFunctions: async (instance: string): Promise<DistributionFunction[]> => {
    const functions: DistributionFunction[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<CloudFront.ListFunctionsRequest, CloudFront.ListFunctionsResult>(
        instance,
        cloudFrontService,
        "ListFunctions",
        { Stage: "LIVE", ...(marker ? { Marker: marker } : {}) },
      )
      const list = output.FunctionList
      for (const f of distributionItems(list)) {
        functions.push(toDistributionFunction(f))
      }
      marker = list?.NextMarker ?? undefined
    } while (marker)
    return functions.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Every cache policy, managed and custom. */
  listCachePolicies: async (instance: string): Promise<DistributionCachePolicy[]> => {
    const policies: DistributionCachePolicy[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        CloudFront.ListCachePoliciesRequest,
        CloudFront.ListCachePoliciesResult
      >(instance, cloudFrontService, "ListCachePolicies", marker ? { Marker: marker } : {})
      const list = output.CachePolicyList
      for (const p of distributionItems(list)) {
        policies.push(toDistributionCachePolicy(p))
      }
      marker = list?.NextMarker ?? undefined
    } while (marker)
    return policies
  },
}

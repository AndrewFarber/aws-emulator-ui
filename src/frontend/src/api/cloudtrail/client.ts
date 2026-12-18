// CloudTrail: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { hasCode, type PolicyDocument, type PolicyStatement, sdkCall } from "../client"
import { type S3Object, s3 } from "../s3/client"
import type { CloudTrail, S3 } from "../sdk"
import { toCloudTrailEvent, toTrail, toTrailStatus, trailLogsFolder } from "./map"

/** The attributes LookupEvents filters on; it takes at most one at a time. */
export type CloudTrailLookupKey =
  | "EventName"
  | "EventSource"
  | "Username"
  | "ResourceName"
  | "ResourceType"
  | "ReadOnly"
  | "AccessKeyId"

/** What to look up: events since rangeMs ago, matching attribute when one is given. */
export type CloudTrailLookup = {
  attribute?: { key: CloudTrailLookupKey; value: string }
  rangeMs: number
}

/** One event of the event history. */
export type CloudTrailEvent = {
  id: string
  /** When it happened, as an ISO string. */
  time: string
  name: string
  source: string
  username?: string
  /** The resources it named, as "type name" when the type is known. */
  resources: string[]
  /** The whole event, as CloudTrail records it, pretty-printed. */
  json: string
}

/**
 * Where a page of events starts: the time range's start, fixed when the first
 * page is read so every later page continues the same lookup, and its token.
 */
export type CloudTrailPageParam = { startTime?: string; token?: string }

/** One page of events, newest first. */
export type CloudTrailEventPage = {
  events: CloudTrailEvent[]
  /** What reads the next page; undefined on the last. */
  next?: CloudTrailPageParam
}

/** A trail: where it delivers its log files. */
export type Trail = {
  name: string
  arn: string
  bucket: string
  keyPrefix?: string
  multiRegion: boolean
  homeRegion?: string
}

/** Whether a trail is logging, and how its latest delivery went. Times are ISO strings. */
export type TrailStatus = {
  logging: boolean
  latestDelivery?: string
  latestDeliveryError?: string
}

/** What creating a trail takes. */
export type NewTrail = {
  name: string
  bucket: string
  keyPrefix: string
  multiRegion: boolean
  /** Adds the statements CloudTrail needs to the bucket's policy first. */
  allowDelivery: boolean
}

/** The last folder, by name, directly under prefix; undefined when there's none. */
async function lastTrailFolder(
  instance: string,
  bucket: string,
  prefix: string,
): Promise<string | undefined> {
  const folders: string[] = []
  let token: string | undefined
  do {
    const page = await s3.listObjects(instance, bucket, prefix, token)
    folders.push(...page.prefixes)
    token = page.nextToken
  } while (token)
  return folders.sort().at(-1)
}

export const cloudTrail = {
  /**
   * One page of the event history, newest first. With no start time in page,
   * the range starts rangeMs before now.
   */
  lookupEvents: async (
    instance: string,
    lookup: CloudTrailLookup,
    page: CloudTrailPageParam,
  ): Promise<CloudTrailEventPage> => {
    const startTime = page.startTime ?? new Date(Date.now() - lookup.rangeMs).toISOString()
    const attribute = lookup.attribute
    const output = await sdkCall<CloudTrail.LookupEventsRequest, CloudTrail.LookupEventsResponse>(
      instance,
      "cloudtrail",
      "LookupEvents",
      {
        StartTime: startTime,
        MaxResults: 50,
        ...(attribute
          ? { LookupAttributes: [{ AttributeKey: attribute.key, AttributeValue: attribute.value }] }
          : {}),
        ...(page.token ? { NextToken: page.token } : {}),
      },
    )
    const events = (output.Events ?? []).map(toCloudTrailEvent)
    const token = output.NextToken ?? undefined
    return { events, next: token ? { startTime, token } : undefined }
  },

  /** Every trail, by name. */
  listTrails: async (instance: string): Promise<Trail[]> => {
    const output = await sdkCall<
      CloudTrail.DescribeTrailsRequest,
      CloudTrail.DescribeTrailsResponse
    >(instance, "cloudtrail", "DescribeTrails", {})
    const trails = (output.trailList ?? []).map(toTrail)
    return trails.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Whether a trail is logging, and its latest delivery. */
  trailStatus: async (instance: string, name: string): Promise<TrailStatus> => {
    const output = await sdkCall<
      CloudTrail.GetTrailStatusRequest,
      CloudTrail.GetTrailStatusResponse
    >(instance, "cloudtrail", "GetTrailStatus", { Name: name })
    return toTrailStatus(output)
  },

  /**
   * Adds the statements CloudTrail needs to a bucket's policy: checking the
   * bucket's ACL, and writing log files under [prefix/]AWSLogs/. Each is added
   * only once, by its action and resource; the policy's other statements are kept.
   */
  allowTrailDelivery: async (instance: string, bucket: string, keyPrefix: string) => {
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
    const logFiles = `arn:aws:s3:::${bucket}/${trailLogsFolder(keyPrefix)}*`
    const wanted: PolicyStatement[] = [
      {
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:GetBucketAcl",
        Resource: `arn:aws:s3:::${bucket}`,
      },
      {
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:PutObject",
        Resource: logFiles,
        Condition: { StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" } },
      },
    ]
    const missing = wanted.filter(
      (w) => !statements.some((s) => s.Action === w.Action && s.Resource === w.Resource),
    )
    if (missing.length === 0) {
      return
    }
    await sdkCall<S3.PutBucketPolicyRequest, object>(instance, "s3", "PutBucketPolicy", {
      Bucket: bucket,
      Policy: JSON.stringify({ ...policy, Statement: [...statements, ...missing] }),
    })
  },

  /** Creates a trail, first letting it write to its bucket when allowDelivery is set. */
  createTrail: async (instance: string, trail: NewTrail) => {
    const keyPrefix = trail.keyPrefix.trim()
    if (trail.allowDelivery) {
      await cloudTrail.allowTrailDelivery(instance, trail.bucket, keyPrefix)
    }
    await sdkCall<CloudTrail.CreateTrailRequest, CloudTrail.CreateTrailResponse>(
      instance,
      "cloudtrail",
      "CreateTrail",
      {
        Name: trail.name,
        S3BucketName: trail.bucket,
        IsMultiRegionTrail: trail.multiRegion,
        ...(keyPrefix ? { S3KeyPrefix: keyPrefix } : {}),
      },
    )
  },

  /** Starts or stops a trail's logging. */
  setLogging: (instance: string, name: string, logging: boolean) =>
    sdkCall<
      CloudTrail.StartLoggingRequest | CloudTrail.StopLoggingRequest,
      CloudTrail.StartLoggingResponse | CloudTrail.StopLoggingResponse
    >(instance, "cloudtrail", logging ? "StartLogging" : "StopLogging", { Name: name }),

  deleteTrail: (instance: string, name: string) =>
    sdkCall<CloudTrail.DeleteTrailRequest, CloudTrail.DeleteTrailResponse>(
      instance,
      "cloudtrail",
      "DeleteTrail",
      { Name: name },
    ),

  /**
   * The key of the newest log file a trail wrote, or undefined before its
   * first. Files sit under AWSLogs/<account>/CloudTrail/<region>/<year>/<month>/<day>/,
   * so the last folder at each level holds the newest.
   */
  latestLogFile: async (instance: string, trail: Trail): Promise<string | undefined> => {
    const account = await lastTrailFolder(instance, trail.bucket, trailLogsFolder(trail.keyPrefix))
    if (!account) {
      return undefined
    }
    let folder: string | undefined = `${account}CloudTrail/`
    // Four levels down: region, year, month and day.
    for (let level = 0; level < 4; level++) {
      folder = await lastTrailFolder(instance, trail.bucket, folder)
      if (!folder) {
        return undefined
      }
    }
    let newest: S3Object | undefined
    let token: string | undefined
    do {
      const page = await s3.listObjects(instance, trail.bucket, folder, token)
      for (const file of page.objects) {
        if (!newest || file.modified > newest.modified) {
          newest = file
        }
      }
      token = page.nextToken
    } while (token)
    return newest?.key
  },
}

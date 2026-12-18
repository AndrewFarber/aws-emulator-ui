// CloudTrail: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { lookupTimes } from "@/features/cloudtrail/events"
import {
  base64ToBytes,
  groupDays,
  type LogFileDay,
  logFileRecords,
  logFileText,
} from "@/features/cloudtrail/log-files"
import { type RecordedEvents, toRecordedEvents } from "@/features/cloudtrail/selectors"
import {
  hasCode,
  invoke,
  type PolicyDocument,
  type PolicyStatement,
  sdkCall,
} from "../client"
import { type S3Object, s3 } from "../s3/client"
import type { CloudTrail, Jsonified, S3 } from "../sdk"
import {
  recordToEvent,
  toCloudTrailEvent,
  toInsightTypes,
  toTrail,
  toTrailDetails,
  toTrailStatus,
  toTrailTags,
  trailLogsFolder,
} from "./map"

/** The attributes LookupEvents filters on; it takes at most one at a time. */
export type CloudTrailLookupKey =
  | "EventId"
  | "EventName"
  | "EventSource"
  | "Username"
  | "ResourceName"
  | "ResourceType"
  | "ReadOnly"
  | "AccessKeyId"

/** How far back to look: a span ending now, or a start and end (ISO strings). */
export type CloudTrailTimeRange =
  | { kind: "relative"; ms: number }
  | { kind: "absolute"; start: string; end: string }

/** What to look up: events in range, matching attribute when one is given. */
export type CloudTrailLookup = {
  attribute?: { key: CloudTrailLookupKey; value: string }
  range: CloudTrailTimeRange
}

/** Who made a call, from its record's userIdentity. */
export type EventIdentity = {
  /** IAMUser, AssumedRole, Root, AWSService, … */
  type?: string
  arn?: string
  accessKeyId?: string
  userName?: string
  accountId?: string
}

/** Something an event names, as CloudTrail's Resource shape has it: a type and a name or ARN. */
export type CloudTrailResource = { type?: string; name: string }

/** One event of the event history, or one record of a trail's log file. */
export type CloudTrailEvent = {
  id: string
  /** When it happened, as an ISO string. */
  time: string
  name: string
  source: string
  username?: string
  accessKeyId?: string
  /** Whether the call only read; undefined when the event doesn't say. */
  readOnly?: boolean
  resources: CloudTrailResource[]
  identity?: EventIdentity
  sourceIp?: string
  userAgent?: string
  region?: string
  /** Set when the call failed: AccessDenied, QueueDoesNotExist, … */
  errorCode?: string
  errorMessage?: string
  /** What the call sent and what came back, as the record holds them. */
  requestParameters?: unknown
  responseElements?: unknown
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

/** Every setting of one trail, from GetTrail. */
export type TrailDetails = Trail & {
  snsTopicName?: string
  snsTopicArn?: string
  globalServiceEvents: boolean
  logFileValidation: boolean
  logGroupArn?: string
  logsRoleArn?: string
  kmsKeyId?: string
  customEventSelectors: boolean
  insightSelectors: boolean
  organization: boolean
}

/** Whether a trail is logging, and how each of its deliveries went. Times are ISO strings. */
export type TrailStatus = {
  logging: boolean
  started?: string
  stopped?: string
  /** Log files to S3. */
  latestDelivery?: string
  latestDeliveryError?: string
  /** Digest files, with log file validation on. */
  latestDigest?: string
  latestDigestError?: string
  latestLogsDelivery?: string
  latestLogsDeliveryError?: string
  /** SNS notifications of new log files. */
  latestNotification?: string
  latestNotificationError?: string
}

export type TrailTag = { key: string; value: string }

/** What creating a trail takes. */
export type NewTrail = {
  name: string
  bucket: string
  keyPrefix: string
  multiRegion: boolean
  logFileValidation: boolean
  /** An SNS topic's name, or empty for none. */
  snsTopicName: string
  tags: Jsonified<CloudTrail.Tag>[]
  /** Adds the statements CloudTrail needs to the bucket's policy first. */
  allowDelivery: boolean
}

/** A trail's log file read in place, or too large to read here. */
export type LogFileContents =
  | { kind: "records"; events: CloudTrailEvent[] }
  | { kind: "tooLarge"; size: number }

/** The most of a log file read in place: s3.read's own limit. */
const logFileMaxBytes = 1024 * 1024

/** Every folder, by name, directly under prefix. */
async function folders(instance: string, bucket: string, prefix: string): Promise<string[]> {
  const found: string[] = []
  let token: string | undefined
  do {
    const page = await s3.listObjects(instance, bucket, prefix, token)
    found.push(...page.prefixes)
    token = page.nextToken
  } while (token)
  return found.sort()
}

/** Every folder under each of parents, one level down. */
async function foldersUnder(instance: string, bucket: string, parents: string[]) {
  const levels = await Promise.all(parents.map((parent) => folders(instance, bucket, parent)))
  return levels.flat()
}

export const cloudTrail = {
  /**
   * One page of the event history, newest first. With no start time in page,
   * the range's start is worked out now.
   */
  lookupEvents: async (
    instance: string,
    lookup: CloudTrailLookup,
    page: CloudTrailPageParam,
  ): Promise<CloudTrailEventPage> => {
    const times = lookupTimes(lookup.range, Date.now())
    const startTime = page.startTime ?? times.StartTime
    const attribute = lookup.attribute
    const output = await sdkCall<CloudTrail.LookupEventsRequest, CloudTrail.LookupEventsResponse>(
      instance,
      "cloudtrail",
      "LookupEvents",
      {
        StartTime: startTime,
        MaxResults: 50,
        ...(times.EndTime ? { EndTime: times.EndTime } : {}),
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

  /** One event by its ID, from the last 90 days; undefined when there's none. */
  lookupEvent: async (instance: string, id: string): Promise<CloudTrailEvent | undefined> => {
    const output = await sdkCall<CloudTrail.LookupEventsRequest, CloudTrail.LookupEventsResponse>(
      instance,
      "cloudtrail",
      "LookupEvents",
      { LookupAttributes: [{ AttributeKey: "EventId", AttributeValue: id }], MaxResults: 1 },
    )
    const event = output.Events?.[0]
    return event ? toCloudTrailEvent(event) : undefined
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

  /** Every setting of one trail. */
  getTrail: async (instance: string, name: string): Promise<TrailDetails> => {
    const output = await sdkCall<CloudTrail.GetTrailRequest, CloudTrail.GetTrailResponse>(
      instance,
      "cloudtrail",
      "GetTrail",
      { Name: name },
    )
    if (!output.Trail) {
      throw new Error(`No trail named ${name} in ${instance}`)
    }
    return toTrailDetails(output.Trail)
  },

  /** Whether a trail is logging, and each of its deliveries. */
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
        EnableLogFileValidation: trail.logFileValidation,
        ...(keyPrefix ? { S3KeyPrefix: keyPrefix } : {}),
        ...(trail.snsTopicName ? { SnsTopicName: trail.snsTopicName } : {}),
        ...(trail.tags.length > 0 ? { TagsList: trail.tags } : {}),
      },
    )
  },

  /**
   * Changes a trail's settings. With a new bucket and allowDelivery, the
   * bucket's policy first lets CloudTrail write to it.
   */
  updateTrail: async (
    instance: string,
    input: Jsonified<CloudTrail.UpdateTrailRequest>,
    allowDelivery?: { bucket: string; keyPrefix: string },
  ) => {
    if (allowDelivery) {
      await cloudTrail.allowTrailDelivery(instance, allowDelivery.bucket, allowDelivery.keyPrefix)
    }
    await sdkCall<CloudTrail.UpdateTrailRequest, CloudTrail.UpdateTrailResponse>(
      instance,
      "cloudtrail",
      "UpdateTrail",
      input,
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

  /** What a trail records: its basic or advanced event selectors. */
  eventSelectors: async (instance: string, name: string): Promise<RecordedEvents> => {
    const output = await sdkCall<
      CloudTrail.GetEventSelectorsRequest,
      CloudTrail.GetEventSelectorsResponse
    >(instance, "cloudtrail", "GetEventSelectors", { TrailName: name })
    return toRecordedEvents(output)
  },

  /** Replaces a trail's event selectors with basic ones, or with advanced ones. */
  putEventSelectors: (
    instance: string,
    name: string,
    selectors:
      | { basic: Jsonified<CloudTrail.EventSelector>[] }
      | { advanced: Jsonified<CloudTrail.AdvancedEventSelector>[] },
  ) =>
    sdkCall<CloudTrail.PutEventSelectorsRequest, CloudTrail.PutEventSelectorsResponse>(
      instance,
      "cloudtrail",
      "PutEventSelectors",
      "basic" in selectors
        ? { TrailName: name, EventSelectors: selectors.basic }
        : { TrailName: name, AdvancedEventSelectors: selectors.advanced },
    ),

  /** The Insights a trail records; none when Insights were never turned on. */
  insightTypes: async (instance: string, name: string): Promise<string[]> => {
    try {
      const output = await sdkCall<
        CloudTrail.GetInsightSelectorsRequest,
        CloudTrail.GetInsightSelectorsResponse
      >(instance, "cloudtrail", "GetInsightSelectors", { TrailName: name })
      return toInsightTypes(output)
    } catch (err) {
      // AWS answers this for a trail that never had Insights.
      if (hasCode(err, "InsightNotEnabledException")) {
        return []
      }
      throw err
    }
  },

  /** A trail's tags, by key. */
  tags: async (instance: string, arn: string): Promise<TrailTag[]> => {
    const output = await sdkCall<CloudTrail.ListTagsRequest, CloudTrail.ListTagsResponse>(
      instance,
      "cloudtrail",
      "ListTags",
      { ResourceIdList: [arn] },
    )
    return toTrailTags(output)
  },

  /** Adds a tag, or changes the value of the tag with the same key. */
  addTag: (instance: string, arn: string, tag: TrailTag) =>
    sdkCall<CloudTrail.AddTagsRequest, CloudTrail.AddTagsResponse>(
      instance,
      "cloudtrail",
      "AddTags",
      { ResourceId: arn, TagsList: [{ Key: tag.key, Value: tag.value }] },
    ),

  removeTag: (instance: string, arn: string, key: string) =>
    sdkCall<CloudTrail.RemoveTagsRequest, CloudTrail.RemoveTagsResponse>(
      instance,
      "cloudtrail",
      "RemoveTags",
      { ResourceId: arn, TagsList: [{ Key: key }] },
    ),

  /**
   * The days a trail wrote log files on, newest first. Files sit under
   * [prefix/]AWSLogs/<account>/CloudTrail/<region>/<year>/<month>/<day>/;
   * each level is listed once, so this is a handful of calls on a local instance.
   */
  logFileDays: async (instance: string, trail: Trail): Promise<LogFileDay[]> => {
    const accounts = await folders(instance, trail.bucket, trailLogsFolder(trail.keyPrefix))
    const trailFolders = accounts.map((account) => `${account}CloudTrail/`)
    const regions = await foldersUnder(instance, trail.bucket, trailFolders)
    const years = await foldersUnder(instance, trail.bucket, regions)
    const months = await foldersUnder(instance, trail.bucket, years)
    const days = await foldersUnder(instance, trail.bucket, months)
    return groupDays(days)
  },

  /** The log files in a day's folders, newest first. */
  logFiles: async (instance: string, bucket: string, dayFolders: string[]) => {
    const files: S3Object[] = []
    for (const folder of dayFolders) {
      let token: string | undefined
      do {
        const page = await s3.listObjects(instance, bucket, folder, token)
        files.push(...page.objects)
        token = page.nextToken
      } while (token)
    }
    return files.sort((a, b) => b.modified.localeCompare(a.modified))
  },

  /**
   * A log file's records, unzipped here. s3.read reads at most 1 MiB, so a
   * larger file isn't read in place: the console links to it in S3 instead.
   */
  readLogFile: async (instance: string, bucket: string, key: string): Promise<LogFileContents> => {
    const start = await invoke("s3.read", { instance, bucket, key, maxBytes: logFileMaxBytes })
    if (start.truncated) {
      return { kind: "tooLarge", size: start.size }
    }
    const text = await logFileText(base64ToBytes(start.base64))
    return { kind: "records", events: logFileRecords(text).map(recordToEvent) }
  },
}

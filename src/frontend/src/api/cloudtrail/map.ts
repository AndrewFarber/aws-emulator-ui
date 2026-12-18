// CloudTrail: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { CloudTrail, Jsonified } from "../sdk"
import type {
  CloudTrailEvent,
  CloudTrailResource,
  EventIdentity,
  Trail,
  TrailDetails,
  TrailStatus,
  TrailTag,
} from "./client"

/** The event as CloudTrail records it, pretty-printed; as given when it isn't JSON. */
export function prettyCloudTrailEvent(text: string | undefined): string {
  if (!text) {
    return ""
  }
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** Where a trail's log files go in its bucket: [prefix/]AWSLogs/. */
export function trailLogsFolder(keyPrefix: string | undefined): string {
  const prefix = keyPrefix ? `${keyPrefix}/` : ""
  return `${prefix}AWSLogs/`
}

/** A JSON object's members, or undefined when the value isn't an object. */
type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined
}

/** A member that is a non-empty string, or undefined. */
function textOf(object: JsonObject | undefined, member: string): string | undefined {
  const value = object?.[member]
  return typeof value === "string" && value !== "" ? value : undefined
}

/** An event's record (CloudTrailEvent) as an object, or undefined when it isn't JSON. */
export function parseEventRecord(text: string | undefined): JsonObject | undefined {
  if (!text) {
    return undefined
  }
  try {
    return asObject(JSON.parse(text))
  } catch {
    return undefined
  }
}

/** Whether a call only read: true or false as a string (LookupEvents) or a boolean (records). */
function readOnlyOf(value: unknown): boolean | undefined {
  if (value === true || value === "true") {
    return true
  }
  if (value === false || value === "false") {
    return false
  }
  return undefined
}

/** Who made the call, from the record's userIdentity. */
function identityOf(record: JsonObject | undefined): EventIdentity | undefined {
  const identity = asObject(record?.userIdentity)
  if (!identity) {
    return undefined
  }
  return {
    type: textOf(identity, "type"),
    arn: textOf(identity, "arn"),
    accessKeyId: textOf(identity, "accessKeyId"),
    userName: textOf(identity, "userName"),
    accountId: textOf(identity, "accountId"),
  }
}

/** The record's resources: CloudTrail writes each as { type, ARN } in log files. */
function recordResources(record: JsonObject | undefined): CloudTrailResource[] {
  const resources = record?.resources
  if (!Array.isArray(resources)) {
    return []
  }
  const found: CloudTrailResource[] = []
  for (const item of resources) {
    const resource = asObject(item)
    const name = textOf(resource, "ARN") ?? textOf(resource, "arn")
    if (name) {
      found.push({ type: textOf(resource, "type"), name })
    }
  }
  return found
}

/** What every event shows that comes from its record alone. */
function fromRecord(record: JsonObject | undefined, text: string | undefined) {
  return {
    identity: identityOf(record),
    sourceIp: textOf(record, "sourceIPAddress"),
    userAgent: textOf(record, "userAgent"),
    region: textOf(record, "awsRegion"),
    errorCode: textOf(record, "errorCode"),
    errorMessage: textOf(record, "errorMessage"),
    requestParameters: record?.requestParameters ?? undefined,
    responseElements: record?.responseElements ?? undefined,
    json: prettyCloudTrailEvent(text),
  }
}

/** One event of the event history, from LookupEvents. */
export function toCloudTrailEvent(e: Jsonified<CloudTrail.Event>): CloudTrailEvent {
  const record = parseEventRecord(e.CloudTrailEvent)
  const shared = fromRecord(record, e.CloudTrailEvent)
  const resources = (e.Resources ?? []).flatMap((r) =>
    r.ResourceName ? [{ type: r.ResourceType ?? undefined, name: r.ResourceName }] : [],
  )
  return {
    id: e.EventId ?? "",
    time: e.EventTime ?? "",
    name: e.EventName ?? "",
    source: e.EventSource ?? "",
    username: e.Username ?? undefined,
    accessKeyId: e.AccessKeyId ?? shared.identity?.accessKeyId,
    readOnly: readOnlyOf(e.ReadOnly) ?? readOnlyOf(record?.readOnly),
    resources: resources.length > 0 ? resources : recordResources(record),
    ...shared,
  }
}

/** The last part of an ARN's path: a user's name from its ARN. */
function lastPathPart(arn: string | undefined): string | undefined {
  return arn?.split("/").at(-1) || undefined
}

/** One event from a trail's log file, where each record stands alone. */
export function recordToEvent(value: unknown): CloudTrailEvent {
  const record = asObject(value)
  const text = record ? JSON.stringify(record) : undefined
  const shared = fromRecord(record, text)
  return {
    id: textOf(record, "eventID") ?? "",
    time: textOf(record, "eventTime") ?? "",
    name: textOf(record, "eventName") ?? "",
    source: textOf(record, "eventSource") ?? "",
    username: shared.identity?.userName ?? lastPathPart(shared.identity?.arn),
    accessKeyId: shared.identity?.accessKeyId,
    readOnly: readOnlyOf(record?.readOnly),
    resources: recordResources(record),
    ...shared,
  }
}

/** A trail, from DescribeTrails. */
export function toTrail(t: Jsonified<CloudTrail.Trail>): Trail {
  return {
    name: t.Name ?? "",
    arn: t.TrailARN ?? "",
    bucket: t.S3BucketName ?? "",
    keyPrefix: t.S3KeyPrefix ?? undefined,
    multiRegion: t.IsMultiRegionTrail ?? false,
    homeRegion: t.HomeRegion ?? undefined,
  }
}

/** Every setting of one trail, from GetTrail. */
export function toTrailDetails(t: Jsonified<CloudTrail.Trail>): TrailDetails {
  return {
    ...toTrail(t),
    snsTopicName: t.SnsTopicName ?? undefined,
    snsTopicArn: t.SnsTopicARN ?? undefined,
    globalServiceEvents: t.IncludeGlobalServiceEvents ?? false,
    logFileValidation: t.LogFileValidationEnabled ?? false,
    logGroupArn: t.CloudWatchLogsLogGroupArn ?? undefined,
    logsRoleArn: t.CloudWatchLogsRoleArn ?? undefined,
    kmsKeyId: t.KmsKeyId ?? undefined,
    customEventSelectors: t.HasCustomEventSelectors ?? false,
    insightSelectors: t.HasInsightSelectors ?? false,
    organization: t.IsOrganizationTrail ?? false,
  }
}

/** Whether a trail is logging, and how each of its deliveries went, from GetTrailStatus. */
export function toTrailStatus(output: Jsonified<CloudTrail.GetTrailStatusResponse>): TrailStatus {
  return {
    logging: output.IsLogging ?? false,
    started: output.StartLoggingTime ?? undefined,
    stopped: output.StopLoggingTime ?? undefined,
    latestDelivery: output.LatestDeliveryTime ?? undefined,
    latestDeliveryError: output.LatestDeliveryError ?? undefined,
    latestDigest: output.LatestDigestDeliveryTime ?? undefined,
    latestDigestError: output.LatestDigestDeliveryError ?? undefined,
    latestLogsDelivery: output.LatestCloudWatchLogsDeliveryTime ?? undefined,
    latestLogsDeliveryError: output.LatestCloudWatchLogsDeliveryError ?? undefined,
    latestNotification: output.LatestNotificationTime ?? undefined,
    latestNotificationError: output.LatestNotificationError ?? undefined,
  }
}

/** A trail's tags, from ListTags on its ARN alone, by key. */
export function toTrailTags(output: Jsonified<CloudTrail.ListTagsResponse>): TrailTag[] {
  const tags = (output.ResourceTagList ?? []).flatMap((r) => r.TagsList ?? [])
  return tags
    .map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/** The Insights a trail records (ApiCallRateInsight, ApiErrorRateInsight). */
export function toInsightTypes(
  output: Jsonified<CloudTrail.GetInsightSelectorsResponse>,
): string[] {
  return (output.InsightSelectors ?? []).flatMap((s) => (s.InsightType ? [s.InsightType] : []))
}

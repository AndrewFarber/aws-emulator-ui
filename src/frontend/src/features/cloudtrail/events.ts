// CloudTrail's event history in the console: its time ranges, the filters
// LookupEvents can't apply, following new events, and the consoles an event
// leads to. Plain functions, no React, so `just test-web` tests them under plain Node.

import type {
  CloudTrailEvent,
  CloudTrailLookupKey,
  CloudTrailTimeRange,
} from "@/api/cloudtrail/client"

/** LookupEvents' StartTime and EndTime for a range, at now (milliseconds since the epoch). */
export function lookupTimes(
  range: CloudTrailTimeRange,
  now: number,
): { StartTime: string; EndTime?: string } {
  if (range.kind === "relative") {
    return { StartTime: new Date(now - range.ms).toISOString() }
  }
  return { StartTime: range.start, EndTime: range.end }
}

/** A datetime-local input's value (local time, "2026-12-18T10:00") as an ISO string. */
export function localInputToIso(value: string): string | undefined {
  if (value === "") {
    return undefined
  }
  const time = new Date(value)
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString()
}

/** A time as a datetime-local input's value, in local time to the minute. */
export function isoToLocalInput(iso: string): string {
  const time = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  const day = `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`
  return `${day}T${pad(time.getHours())}:${pad(time.getMinutes())}`
}

/**
 * Why an absolute range can't be looked up, or undefined when it can.
 * LookupEvents refuses a start after its end (InvalidTimeRangeException).
 */
export function rangeProblem(start: string | undefined, end: string | undefined) {
  if (!start || !end) {
    return "Pick a start and an end."
  }
  if (new Date(start).getTime() >= new Date(end).getTime()) {
    return "The start must come before the end."
  }
  return undefined
}

/** Which calls to show among those loaded: by outcome, and by whether they only read. */
export type EventFilter = {
  errorsOnly: boolean
  access: "all" | "read" | "write"
}

/** The loaded events that pass filter; LookupEvents itself filters on one attribute only. */
export function filterEvents(events: CloudTrailEvent[], filter: EventFilter): CloudTrailEvent[] {
  return events.filter((event) => {
    if (filter.errorsOnly && !event.errorCode) {
      return false
    }
    if (filter.access === "read") {
      return event.readOnly === true
    }
    if (filter.access === "write") {
      return event.readOnly === false
    }
    return true
  })
}

/** The most events kept while following, so a long follow doesn't grow without end. */
export const followedEventsCap = 500

/**
 * The events seen so far while following, and a newer first page: each event
 * once, by its ID, newest first, at most cap of them.
 */
export function mergeEvents(
  seen: CloudTrailEvent[],
  page: CloudTrailEvent[],
  cap = followedEventsCap,
): CloudTrailEvent[] {
  const byId = new Map<string, CloudTrailEvent>()
  for (const event of [...page, ...seen]) {
    if (!byId.has(event.id)) {
      byId.set(event.id, event)
    }
  }
  const merged = [...byId.values()]
  merged.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
  return merged.slice(0, cap)
}

/** A value of an event that LookupEvents can look up, as the panel offers it. */
export type LookupValue = { key: CloudTrailLookupKey; label: string; value: string }

/** The values of an event that each look up the events sharing it. */
export function lookupValues(event: CloudTrailEvent): LookupValue[] {
  const values: LookupValue[] = [
    { key: "EventName", label: "Event name", value: event.name },
    { key: "EventSource", label: "Event source", value: event.source },
    { key: "Username", label: "Username", value: event.username ?? "" },
    { key: "AccessKeyId", label: "Access key ID", value: event.accessKeyId ?? "" },
  ]
  return values.filter((v) => v.value !== "")
}

/**
 * Something an event names that has a page in the app: its CloudFormation
 * resource type, and the ID that page takes (a name, or a queue's URL).
 */
export type EventLink = { type: string; id: string }

/** The part of an ARN after marker, up to the next ":" or "/", or undefined. */
function arnPart(arn: string, marker: string): string | undefined {
  const at = arn.indexOf(marker)
  if (at < 0) {
    return undefined
  }
  return arn.slice(at + marker.length).split(/[:/]/)[0] || undefined
}

/**
 * The ID the app's page for type takes, from a name or an ARN as CloudTrail
 * writes it; undefined when it names nothing the page can open.
 */
export function pageId(type: string, value: string): string | undefined {
  const isArn = value.startsWith("arn:")
  switch (type) {
    case "AWS::S3::Bucket":
      return isArn ? arnPart(value, ":::") : value.split("/")[0] || undefined
    case "AWS::Lambda::Function":
      return isArn ? arnPart(value, ":function:") : value
    case "AWS::IAM::Role":
      return isArn ? value.split("/").at(-1) || undefined : value
    case "AWS::IAM::User":
      return isArn ? value.split("/").at(-1) || undefined : value
    case "AWS::KMS::Key":
      // An alias names no key by itself.
      if (value.startsWith("alias/") || value.includes(":alias/")) {
        return undefined
      }
      return isArn ? value.split("/").at(-1) || undefined : value
    case "AWS::Logs::LogGroup":
      return isArn ? (value.split(":log-group:")[1]?.replace(/:\*$/, "") ?? undefined) : value
    case "AWS::ECR::Repository":
      return isArn ? arnPart(value, ":repository/") : value
    case "AWS::Events::EventBus":
      return isArn ? arnPart(value, ":event-bus/") : value
    case "AWS::SQS::Queue":
    case "AWS::SNS::Topic":
      // Their pages take a URL or an ARN as it is.
      return value
    default:
      return undefined
  }
}

/**
 * Where each service's calls name what they act on, in requestParameters:
 * the members to look for, in order, and the resource type each names.
 */
const requestMembers: Record<string, { member: string; type: string }[]> = {
  "sqs.amazonaws.com": [
    { member: "queueUrl", type: "AWS::SQS::Queue" },
    { member: "queueName", type: "AWS::SQS::Queue" },
  ],
  "s3.amazonaws.com": [
    { member: "bucketName", type: "AWS::S3::Bucket" },
    { member: "bucket", type: "AWS::S3::Bucket" },
  ],
  "sns.amazonaws.com": [{ member: "topicArn", type: "AWS::SNS::Topic" }],
  "lambda.amazonaws.com": [{ member: "functionName", type: "AWS::Lambda::Function" }],
  "iam.amazonaws.com": [
    { member: "roleName", type: "AWS::IAM::Role" },
    { member: "userName", type: "AWS::IAM::User" },
  ],
  "kms.amazonaws.com": [{ member: "keyId", type: "AWS::KMS::Key" }],
  "logs.amazonaws.com": [{ member: "logGroupName", type: "AWS::Logs::LogGroup" }],
  "events.amazonaws.com": [{ member: "eventBusName", type: "AWS::Events::EventBus" }],
  "ecr.amazonaws.com": [{ member: "repositoryName", type: "AWS::ECR::Repository" }],
}

/** A member of an object that is a non-empty string, its name matched in any case. */
function memberText(object: unknown, member: string): string | undefined {
  if (typeof object !== "object" || object === null) {
    return undefined
  }
  const wanted = member.toLowerCase()
  for (const [name, value] of Object.entries(object)) {
    if (name.toLowerCase() === wanted && typeof value === "string" && value !== "") {
      return value
    }
  }
  return undefined
}

/**
 * What an event names that has a page in the app: its resources when
 * CloudTrail filled them, else what its request parameters name, each once.
 */
export function eventLinks(event: CloudTrailEvent): EventLink[] {
  const links: EventLink[] = []
  const add = (type: string, value: string) => {
    const id = pageId(type, value)
    if (id && !links.some((l) => l.type === type && l.id === id)) {
      links.push({ type, id })
    }
  }
  for (const resource of event.resources) {
    if (resource.type) {
      add(resource.type, resource.name)
    }
  }
  if (links.length > 0) {
    return links
  }
  for (const { member, type } of requestMembers[event.source] ?? []) {
    const value = memberText(event.requestParameters, member)
    if (value) {
      add(type, value)
    }
  }
  return links
}

/** A JSON value pretty-printed, or undefined when there's nothing to show. */
export function prettyJson(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  return JSON.stringify(value, null, 2)
}

// A trail's settings in the console's forms: tags typed as lines, a trail's
// general settings and what UpdateTrail needs to change them, and its
// CloudWatch Logs destination. Plain functions, no React, so `just test-web`
// tests them under plain Node.

import type { TrailDetails } from "@/api/cloudtrail/client"
import type { CloudTrail, Jsonified } from "@/api/sdk"

/** Tags typed one per line as key=value (the value may be empty), or what's wrong with them. */
export function parseTags(
  text: string,
): { tags: Jsonified<CloudTrail.Tag>[] } | { error: string } {
  const tags: Jsonified<CloudTrail.Tag>[] = []
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (line === "") {
      continue
    }
    const at = line.indexOf("=")
    const key = (at < 0 ? line : line.slice(0, at)).trim()
    if (key === "") {
      return { error: `A tag needs a key: ${line}` }
    }
    if (tags.some((t) => t.Key === key)) {
      return { error: `Tag ${key} is there twice` }
    }
    tags.push({ Key: key, Value: at < 0 ? "" : line.slice(at + 1).trim() })
  }
  return { tags }
}

/** A log group's name from the ARN CloudTrail keeps (…:log-group:<name>:*). */
export function logGroupName(arn: string): string | undefined {
  const name = arn.split(":log-group:")[1]
  return name ? name.replace(/:\*$/, "") : undefined
}

/** A trail's general settings, as its edit form holds them. Empty text means none. */
export type GeneralSettings = {
  bucket: string
  keyPrefix: string
  multiRegion: boolean
  globalServiceEvents: boolean
  logFileValidation: boolean
  snsTopicName: string
  kmsKeyId: string
}

export function generalSettingsOf(trail: TrailDetails): GeneralSettings {
  return {
    bucket: trail.bucket,
    keyPrefix: trail.keyPrefix ?? "",
    multiRegion: trail.multiRegion,
    globalServiceEvents: trail.globalServiceEvents,
    logFileValidation: trail.logFileValidation,
    snsTopicName: trail.snsTopicName ?? "",
    kmsKeyId: trail.kmsKeyId ?? "",
  }
}

/**
 * UpdateTrail's input for the settings that changed. A setting cleared to
 * empty text is sent as "", which UpdateTrail takes as "remove it".
 */
export function generalUpdate(
  name: string,
  before: GeneralSettings,
  after: GeneralSettings,
): Jsonified<CloudTrail.UpdateTrailRequest> {
  const input: Jsonified<CloudTrail.UpdateTrailRequest> = { Name: name }
  if (after.bucket !== before.bucket) {
    input.S3BucketName = after.bucket
  }
  if (after.keyPrefix.trim() !== before.keyPrefix) {
    input.S3KeyPrefix = after.keyPrefix.trim()
  }
  if (after.multiRegion !== before.multiRegion) {
    input.IsMultiRegionTrail = after.multiRegion
  }
  if (after.globalServiceEvents !== before.globalServiceEvents) {
    input.IncludeGlobalServiceEvents = after.globalServiceEvents
  }
  if (after.logFileValidation !== before.logFileValidation) {
    input.EnableLogFileValidation = after.logFileValidation
  }
  if (after.snsTopicName !== before.snsTopicName) {
    input.SnsTopicName = after.snsTopicName
  }
  if (after.kmsKeyId !== before.kmsKeyId) {
    input.KmsKeyId = after.kmsKeyId
  }
  return input
}

/** Whether an UpdateTrail input changes anything beyond naming the trail. */
export function changesSomething(input: Jsonified<CloudTrail.UpdateTrailRequest>): boolean {
  return Object.keys(input).some((member) => member !== "Name")
}

/**
 * UpdateTrail's input for a CloudWatch Logs destination: a log group and the
 * role CloudTrail assumes to write to it, or both "" to stop delivering.
 */
export function logsUpdate(
  name: string,
  destination: { logGroupArn: string; roleArn: string } | undefined,
): Jsonified<CloudTrail.UpdateTrailRequest> {
  return {
    Name: name,
    CloudWatchLogsLogGroupArn: destination?.logGroupArn ?? "",
    CloudWatchLogsRoleArn: destination?.roleArn ?? "",
  }
}

// CloudTrail: its outputs, as they cross in a call, in the shapes its console
// works with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { CloudTrail, Jsonified } from "../sdk"
import type { CloudTrailEvent, Trail, TrailStatus } from "./client"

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

/** One event of the event history, from LookupEvents. */
export function toCloudTrailEvent(e: Jsonified<CloudTrail.Event>): CloudTrailEvent {
  return {
    id: e.EventId ?? "",
    time: e.EventTime ?? "",
    name: e.EventName ?? "",
    source: e.EventSource ?? "",
    username: e.Username ?? undefined,
    resources: (e.Resources ?? []).map((r) =>
      [r.ResourceType, r.ResourceName].filter((part) => part).join(" "),
    ),
    json: prettyCloudTrailEvent(e.CloudTrailEvent),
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

/** Whether a trail is logging, and its latest delivery, from GetTrailStatus. */
export function toTrailStatus(output: Jsonified<CloudTrail.GetTrailStatusResponse>): TrailStatus {
  return {
    logging: output.IsLogging ?? false,
    latestDelivery: output.LatestDeliveryTime ?? undefined,
    latestDeliveryError: output.LatestDeliveryError ?? undefined,
  }
}

// Events as the EventBridge console builds, tests and describes them: the
// event as a rule sees it (what TestEventPattern needs), templates to start
// from, and a target's input and delivery settings in words. Plain functions,
// no React, so `just test-web` tests them under plain Node.

/** What the Put events form holds. */
export type DraftEvent = { source: string; detailType: string; detail: string }

/** Where the event is put: the account and region rules see in it. */
export type EventPlace = { account: string; region: string }

/**
 * The event as EventBridge hands it to a rule's pattern: the envelope around
 * the detail. TestEventPattern refuses an event without id, account, time,
 * region, resources or detail-type (the probe).
 */
export function envelope(
  draft: DraftEvent,
  place: EventPlace,
  id: string,
  time: Date,
): Record<string, unknown> {
  return {
    version: "0",
    id,
    "detail-type": draft.detailType,
    source: draft.source,
    account: place.account,
    time: time.toISOString().replace(/\.\d{3}Z$/, "Z"),
    region: place.region,
    resources: [],
    detail: JSON.parse(draft.detail) as unknown,
  }
}

/** Events to start from: a custom one, and two that AWS services send. */
export const eventTemplates: { name: string; event: DraftEvent }[] = [
  {
    name: "Custom: an order placed",
    event: {
      source: "my.app",
      detailType: "Order placed",
      detail: JSON.stringify({ orderId: "1234", total: 42 }, null, 2),
    },
  },
  {
    name: "S3: Object Created",
    event: {
      source: "aws.s3",
      detailType: "Object Created",
      detail: JSON.stringify(
        { bucket: { name: "my-bucket" }, object: { key: "uploads/photo.jpg", size: 1024 } },
        null,
        2,
      ),
    },
  },
  {
    name: "EventBridge: Scheduled Event",
    event: { source: "aws.events", detailType: "Scheduled Event", detail: "{}" },
  },
]

/** A target's settings as ListTargetsByRule returns them, in the console's shape. */
export type TargetSettings = {
  input?: string
  inputPath?: string
  inputTransformer?: { paths?: Record<string, string>; template: string }
  maxAttempts?: number
  maxAgeSeconds?: number
  deadLetterArn?: string
  messageGroupId?: string
}

/** What a target sends: the whole event, a part of it, a constant, or a transformed shape. */
export function inputOf(target: TargetSettings): string {
  if (target.input !== undefined) return `constant: ${target.input}`
  if (target.inputPath !== undefined) return `part: ${target.inputPath}`
  if (target.inputTransformer) return `transformed: ${target.inputTransformer.template}`
  return "the whole event"
}

/** A target's retries and dead-letter queue, in words; undefined for EventBridge's defaults. */
export function deliveryOf(target: TargetSettings): string | undefined {
  const parts: string[] = []
  if (target.maxAttempts !== undefined) parts.push(`${target.maxAttempts} retries`)
  if (target.maxAgeSeconds !== undefined) parts.push(`for ${target.maxAgeSeconds} s`)
  if (target.deadLetterArn) {
    parts.push(`then to ${target.deadLetterArn.slice(target.deadLetterArn.lastIndexOf(":") + 1)}`)
  }
  if (target.messageGroupId) parts.push(`group ${target.messageGroupId}`)
  return parts.length > 0 ? parts.join(", ") : undefined
}

/** An archive's ARN, from its bus's: StartReplay names it, and ListArchives doesn't give it. */
export function archiveArn(busArn: string, name: string): string {
  return busArn.replace(/:event-bus\/.*$/, `:archive/${name}`)
}

// SQS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, Lambda, SNS, SQS } from "../sdk"
import type {
  DeadLetter,
  Message,
  MessageAttribute,
  MoveTask,
  QueueDetails,
  QueueSettings,
  QueueSubscription,
  QueueTrigger,
  ReceivedMessage,
} from "./client"

/** A queue's name is the last part of its URL. */
export function queueName(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1)
}

/** A queue's message counts and settings, from the attributes GetQueueAttributes returns. */
export function queueDetails(attributes: Record<string, string>): QueueDetails {
  const count = (name: string) => Number(attributes[name] ?? 0)
  return {
    arn: attributes.QueueArn ?? "",
    fifo: attributes.FifoQueue === "true",
    available: count("ApproximateNumberOfMessages"),
    inFlight: count("ApproximateNumberOfMessagesNotVisible"),
    delayed: count("ApproximateNumberOfMessagesDelayed"),
    visibilityTimeout: count("VisibilityTimeout"),
    retentionSeconds: count("MessageRetentionPeriod"),
  }
}

/** One received message; a message attribute without a string value shows its data type. */
export function message(m: Jsonified<SQS.Message>): Message {
  return {
    id: m.MessageId ?? "",
    body: m.Body ?? "",
    receiptHandle: m.ReceiptHandle ?? "",
    attributes: (m.Attributes ?? {}) as Record<string, string>,
    messageAttributes: Object.fromEntries(
      Object.entries(m.MessageAttributes ?? {}).map(([name, v]) => [
        name,
        v.StringValue ?? `(${v.DataType})`,
      ]),
    ),
  }
}

/** A queue's name, from its ARN: the part after the last colon. */
export function queueNameFromArn(arn: string): string {
  return arn.slice(arn.lastIndexOf(":") + 1)
}

/** An epoch time as SQS gives it (a string or a number, in seconds or milliseconds), as ISO. */
function isoTime(value: string | number | undefined, unit: "s" | "ms"): string | undefined {
  if (value === undefined || value === "") return undefined
  const epoch = Number(value)
  if (!Number.isFinite(epoch)) return undefined
  return new Date(unit === "s" ? epoch * 1000 : epoch).toISOString()
}

/**
 * A queue's RedrivePolicy attribute: JSON text naming its dead-letter queue and
 * how many receives a message gets before it moves there. maxReceiveCount may
 * be a number or a string. Undefined when there's none or it doesn't parse.
 */
export function deadLetter(text: string | undefined): DeadLetter | undefined {
  if (!text) return undefined
  let policy: unknown
  try {
    policy = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof policy !== "object" || policy === null) return undefined
  const { deadLetterTargetArn, maxReceiveCount } = policy as Record<string, unknown>
  if (typeof deadLetterTargetArn !== "string" || deadLetterTargetArn === "") return undefined
  return {
    arn: deadLetterTargetArn,
    name: queueNameFromArn(deadLetterTargetArn),
    maxReceiveCount: Number(maxReceiveCount ?? 0),
  }
}

/** JSON text indented for reading; text that isn't JSON comes back as it is. */
export function indentedJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** A body that is a JSON object or array, indented for reading; undefined for any other body. */
export function jsonBody(body: string): string | undefined {
  const start = body.trimStart()[0]
  if (start !== "{" && start !== "[") return undefined
  try {
    return JSON.stringify(JSON.parse(body), null, 2)
  } catch {
    return undefined
  }
}

/** Everything a queue's attributes say about how it's set up. */
export function queueSettings(attributes: Record<string, string>): QueueSettings {
  const number = (name: string) => Number(attributes[name] ?? 0)
  const text = (name: string) => (attributes[name] ? attributes[name] : undefined)
  const policy = text("Policy")
  const redriveAllowPolicy = text("RedriveAllowPolicy")
  const reuse = text("KmsDataKeyReusePeriodSeconds")
  return {
    arn: attributes.QueueArn ?? "",
    fifo: attributes.FifoQueue === "true",
    contentBasedDeduplication: attributes.ContentBasedDeduplication === "true",
    visibilityTimeout: number("VisibilityTimeout"),
    retentionSeconds: number("MessageRetentionPeriod"),
    delaySeconds: number("DelaySeconds"),
    maximumMessageSize: number("MaximumMessageSize"),
    receiveWaitSeconds: number("ReceiveMessageWaitTimeSeconds"),
    deadLetter: deadLetter(attributes.RedrivePolicy),
    redriveAllowPolicy: redriveAllowPolicy && indentedJson(redriveAllowPolicy),
    policy: policy && indentedJson(policy),
    sqsManagedSse: attributes.SqsManagedSseEnabled === "true",
    kmsKeyId: text("KmsMasterKeyId"),
    kmsDataKeyReuseSeconds: reuse === undefined ? undefined : Number(reuse),
    deduplicationScope: text("DeduplicationScope"),
    fifoThroughputLimit: text("FifoThroughputLimit"),
    created: isoTime(attributes.CreatedTimestamp, "s"),
    modified: isoTime(attributes.LastModifiedTimestamp, "s"),
  }
}

/** One message attribute, its value shown as text: a binary one as its base64. */
function messageAttribute(
  name: string,
  value: Jsonified<SQS.MessageAttributeValue>,
): MessageAttribute {
  const lists = [...(value.StringListValues ?? []), ...(value.BinaryListValues ?? [])]
  return {
    name,
    dataType: value.DataType ?? "",
    value: value.StringValue ?? value.BinaryValue ?? lists.join(", "),
  }
}

/**
 * One received message, with what the console lists and shows apart: its
 * system attributes read into times and counts, its message attributes typed,
 * and those attributes as SendMessage takes them, to send it again.
 */
export function receivedMessage(m: Jsonified<SQS.Message>): ReceivedMessage {
  const base = message(m)
  const system = base.attributes
  const messageAttributes = m.MessageAttributes ?? {}
  return {
    ...base,
    size: new TextEncoder().encode(base.body).length,
    sentAt: isoTime(system.SentTimestamp, "ms"),
    firstReceivedAt: isoTime(system.ApproximateFirstReceiveTimestamp, "ms"),
    receiveCount: Number(system.ApproximateReceiveCount ?? 0),
    groupId: system.MessageGroupId,
    deduplicationId: system.MessageDeduplicationId,
    sequenceNumber: system.SequenceNumber,
    deadLetterSourceArn: system.DeadLetterQueueSourceArn,
    typedAttributes: Object.entries(messageAttributes)
      .map(([name, value]) => messageAttribute(name, value))
      .sort((a, b) => a.name.localeCompare(b.name)),
    sendableAttributes: messageAttributes,
  }
}

/** One message move task (a redrive) of ListMessageMoveTasks. */
export function moveTask(entry: Jsonified<SQS.ListMessageMoveTasksResultEntry>): MoveTask {
  return {
    handle: entry.TaskHandle ?? "",
    status: entry.Status ?? "",
    sourceArn: entry.SourceArn ?? "",
    destinationArn: entry.DestinationArn ?? undefined,
    maxPerSecond: entry.MaxNumberOfMessagesPerSecond ?? undefined,
    moved: entry.ApproximateNumberOfMessagesMoved ?? 0,
    toMove: entry.ApproximateNumberOfMessagesToMove ?? undefined,
    failureReason: entry.FailureReason ?? undefined,
    startedAt: isoTime(entry.StartedTimestamp ?? undefined, "ms"),
  }
}

/** Whether a redrive is still moving messages or stopping, so its status is worth polling. */
export function moveTaskIsActive(task: MoveTask | undefined): boolean {
  return task?.status === "RUNNING" || task?.status === "CANCELLING"
}

/** An event source mapping reading a queue: the Lambda function it invokes. */
export function queueTrigger(m: Jsonified<Lambda.EventSourceMappingConfiguration>): QueueTrigger {
  const functionArn = m.FunctionArn ?? ""
  return {
    uuid: m.UUID ?? "",
    functionName: functionArn.slice(functionArn.lastIndexOf(":") + 1),
    state: m.State ?? "",
    batchSize: m.BatchSize ?? 0,
  }
}

/** The SNS subscriptions that deliver to a queue: protocol sqs, endpoint the queue's ARN. */
export function queueSubscriptions(
  subscriptions: Jsonified<SNS.Subscription>[],
  queueArn: string,
): QueueSubscription[] {
  return subscriptions
    .filter((s) => s.Protocol === "sqs" && s.Endpoint === queueArn)
    .map((s) => ({
      arn: s.SubscriptionArn ?? "",
      topicName: queueNameFromArn(s.TopicArn ?? ""),
    }))
}

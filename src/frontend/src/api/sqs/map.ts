// SQS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { Jsonified, SQS } from "../sdk"
import type { Message, QueueDetails } from "./client"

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

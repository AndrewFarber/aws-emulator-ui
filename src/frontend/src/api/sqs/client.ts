// SQS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { SQS } from "../sdk"
import { message, queueDetails, queueName } from "./map"

/** A queue: its name, and the URL every SQS call addresses it by. */
export type Queue = { name: string; url: string }

/** A queue's message counts and settings, from its attributes. */
export type QueueDetails = {
  arn: string
  fifo: boolean
  /** Messages ready to receive, in flight (received, not deleted) and delayed. */
  available: number
  inFlight: number
  delayed: number
  visibilityTimeout: number
  retentionSeconds: number
}

export type Message = {
  id: string
  body: string
  /** What deleting or changing the visibility of this receipt takes. */
  receiptHandle: string
  attributes: Record<string, string>
  messageAttributes: Record<string, string>
}

export const sqs = {
  listQueues: async (instance: string): Promise<Queue[]> => {
    const queues: Queue[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SQS.ListQueuesRequest, SQS.ListQueuesResult>(
        instance,
        "sqs",
        "ListQueues",
        { MaxResults: 1000, ...(token ? { NextToken: token } : {}) },
      )
      for (const url of output.QueueUrls ?? []) queues.push({ name: queueName(url), url })
      token = output.NextToken
    } while (token)
    return queues.sort((a, b) => a.name.localeCompare(b.name))
  },

  queueUrl: async (instance: string, name: string): Promise<string> => {
    const output = await sdkCall<SQS.GetQueueUrlRequest, SQS.GetQueueUrlResult>(
      instance,
      "sqs",
      "GetQueueUrl",
      { QueueName: name },
    )
    return output.QueueUrl ?? ""
  },

  details: async (instance: string, url: string): Promise<QueueDetails> => {
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      instance,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: url, AttributeNames: ["All"] },
    )
    return queueDetails(output.Attributes ?? {})
  },

  /** Creates a queue; a FIFO queue's name must end in ".fifo". */
  createQueue: (instance: string, name: string, fifo: boolean) =>
    sdkCall<SQS.CreateQueueRequest, SQS.CreateQueueResult>(instance, "sqs", "CreateQueue", {
      QueueName: name,
      ...(fifo ? { Attributes: { FifoQueue: "true" } } : {}),
    }),

  deleteQueue: (instance: string, url: string) =>
    sdkCall<SQS.DeleteQueueRequest, object>(instance, "sqs", "DeleteQueue", { QueueUrl: url }),

  purgeQueue: (instance: string, url: string) =>
    sdkCall<SQS.PurgeQueueRequest, object>(instance, "sqs", "PurgeQueue", { QueueUrl: url }),

  sendMessage: (
    instance: string,
    url: string,
    message: { body: string; delaySeconds?: number; groupId?: string },
  ) =>
    sdkCall<SQS.SendMessageRequest, SQS.SendMessageResult>(instance, "sqs", "SendMessage", {
      QueueUrl: url,
      MessageBody: message.body,
      ...(message.delaySeconds ? { DelaySeconds: message.delaySeconds } : {}),
      ...(message.groupId ? { MessageGroupId: message.groupId } : {}),
    }),

  /**
   * Receives up to 10 messages. They stay in the queue, invisible for
   * visibilitySeconds, until deleted; 0 leaves them visible to the next receive.
   */
  receiveMessages: async (
    instance: string,
    url: string,
    visibilitySeconds: number,
  ): Promise<Message[]> => {
    const output = await sdkCall<SQS.ReceiveMessageRequest, SQS.ReceiveMessageResult>(
      instance,
      "sqs",
      "ReceiveMessage",
      {
        QueueUrl: url,
        MaxNumberOfMessages: 10,
        VisibilityTimeout: visibilitySeconds,
        MessageAttributeNames: ["All"],
        MessageSystemAttributeNames: ["All"],
      },
    )
    const messages = (output.Messages ?? []).map(message)
    // AWS Emulator 1.0.1046 ignores a VisibilityTimeout of 0 on ReceiveMessage
    // and hides the messages for the queue's default anyway, so make them
    // visible again explicitly. On SQS itself this changes nothing.
    if (visibilitySeconds === 0 && messages.length > 0) {
      await sdkCall<SQS.ChangeMessageVisibilityBatchRequest, object>(
        instance,
        "sqs",
        "ChangeMessageVisibilityBatch",
        {
          QueueUrl: url,
          Entries: messages.map((m, i) => ({
            Id: String(i),
            ReceiptHandle: m.receiptHandle,
            VisibilityTimeout: 0,
          })),
        },
      )
    }
    return messages
  },

  deleteMessage: (instance: string, url: string, receiptHandle: string) =>
    sdkCall<SQS.DeleteMessageRequest, object>(instance, "sqs", "DeleteMessage", {
      QueueUrl: url,
      ReceiptHandle: receiptHandle,
    }),
}

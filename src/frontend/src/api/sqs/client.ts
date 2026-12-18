// SQS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { Jsonified, Lambda, SNS, SQS } from "../sdk"
import {
  moveTask,
  queueDetails,
  queueName,
  queueSubscriptions,
  queueTrigger,
  receivedMessage,
} from "./map"
import { batchFailures, copyEntries, type OutgoingMessage, sendInput } from "./send"
import type { QueueAttributes } from "./settings"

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

/** Where a queue's failed messages go: its dead-letter queue, after so many receives. */
export type DeadLetter = { arn: string; name: string; maxReceiveCount: number }

/** Everything a queue's attributes say about how it's set up; times as ISO 8601. */
export type QueueSettings = {
  arn: string
  fifo: boolean
  contentBasedDeduplication: boolean
  visibilityTimeout: number
  retentionSeconds: number
  delaySeconds: number
  maximumMessageSize: number
  receiveWaitSeconds: number
  deadLetter?: DeadLetter
  /** JSON, indented; none means any queue may use this one as its dead-letter queue. */
  redriveAllowPolicy?: string
  /** The access policy, JSON, indented. */
  policy?: string
  sqsManagedSse: boolean
  kmsKeyId?: string
  kmsDataKeyReuseSeconds?: number
  deduplicationScope?: string
  fifoThroughputLimit?: string
  created?: string
  modified?: string
}

/** A queue as its page reads it: its URL, counts, settings, and its attributes as they came. */
export type QueueState = QueueDetails & {
  url: string
  settings: QueueSettings
  attributes: Record<string, string>
}

export type Message = {
  id: string
  body: string
  /** What deleting or changing the visibility of this receipt takes. */
  receiptHandle: string
  attributes: Record<string, string>
  messageAttributes: Record<string, string>
}

/** One message attribute: its name, its data type (String, Number, Binary, …) and its value. */
export type MessageAttribute = { name: string; dataType: string; value: string }

/** A received message, with its system attributes read; times as ISO 8601. */
export type ReceivedMessage = Message & {
  /** The body's size in bytes. */
  size: number
  sentAt?: string
  firstReceivedAt?: string
  /** How many times it has been received, this read included. */
  receiveCount: number
  groupId?: string
  deduplicationId?: string
  sequenceNumber?: string
  /** On a dead-letter queue, the queue the message came from. */
  deadLetterSourceArn?: string
  typedAttributes: MessageAttribute[]
  /** Its message attributes as SendMessage takes them, to send it again. */
  sendableAttributes: Record<string, Jsonified<SQS.MessageAttributeValue>>
}

/** How a read receives: how long it hides what it gets, and how long it waits for some. */
export type Receiving = { visibilitySeconds: number; waitSeconds: number }

/** A message move task: a redrive from a dead-letter queue; times as ISO 8601. */
export type MoveTask = {
  handle: string
  /** RUNNING, COMPLETED, CANCELLING, CANCELLED or FAILED. */
  status: string
  sourceArn: string
  destinationArn?: string
  maxPerSecond?: number
  moved: number
  toMove?: number
  failureReason?: string
  startedAt?: string
}

/** Where a redrive moves messages: back to their source queues, or to one queue. */
export type Redrive = {
  sourceArn: string
  /** The queue to move them to, by name; none means each message's source queue. */
  destination?: string
  maxPerSecond?: number
}

/** A Lambda function that reads a queue, through an event source mapping. */
export type QueueTrigger = { uuid: string; functionName: string; state: string; batchSize: number }

/** An SNS topic that delivers to a queue, through a subscription. */
export type QueueSubscription = { arn: string; topicName: string }

/** What sending several copies of a message did. */
export type CopiesSent = { sent: number; failures: string[] }

/** The most messages one ReceiveMessage, SendMessageBatch or DeleteMessageBatch takes. */
const batchLimit = 10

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

  /** Every attribute of a queue, as GetQueueAttributes returns them. */
  attributes: async (instance: string, url: string): Promise<Record<string, string>> => {
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      instance,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: url, AttributeNames: ["All"] },
    )
    return output.Attributes ?? {}
  },

  details: async (instance: string, url: string): Promise<QueueDetails> =>
    queueDetails(await sqs.attributes(instance, url)),

  /** A queue's ARN, by name: what a redrive policy and a message move task name it by. */
  queueArn: async (instance: string, name: string): Promise<string> => {
    const url = await sqs.queueUrl(instance, name)
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      instance,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: url, AttributeNames: ["QueueArn"] },
    )
    return output.Attributes?.QueueArn ?? ""
  },

  /** Creates a queue; a FIFO queue's name must end in ".fifo", and its attributes say FIFO. */
  createQueue: (
    instance: string,
    name: string,
    attributes: QueueAttributes,
    tags: Record<string, string>,
  ) =>
    sdkCall<SQS.CreateQueueRequest, SQS.CreateQueueResult>(instance, "sqs", "CreateQueue", {
      QueueName: name,
      ...(Object.keys(attributes).length > 0 ? { Attributes: attributes } : {}),
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
    }),

  setAttributes: (instance: string, url: string, attributes: QueueAttributes) =>
    sdkCall<SQS.SetQueueAttributesRequest, object>(instance, "sqs", "SetQueueAttributes", {
      QueueUrl: url,
      Attributes: attributes,
    }),

  deleteQueue: (instance: string, url: string) =>
    sdkCall<SQS.DeleteQueueRequest, object>(instance, "sqs", "DeleteQueue", { QueueUrl: url }),

  purgeQueue: (instance: string, url: string) =>
    sdkCall<SQS.PurgeQueueRequest, object>(instance, "sqs", "PurgeQueue", { QueueUrl: url }),

  tags: async (instance: string, url: string): Promise<Record<string, string>> => {
    const output = await sdkCall<SQS.ListQueueTagsRequest, SQS.ListQueueTagsResult>(
      instance,
      "sqs",
      "ListQueueTags",
      { QueueUrl: url },
    )
    return output.Tags ?? {}
  },

  tagQueue: (instance: string, url: string, tags: Record<string, string>) =>
    sdkCall<SQS.TagQueueRequest, object>(instance, "sqs", "TagQueue", {
      QueueUrl: url,
      Tags: tags,
    }),

  untagQueue: (instance: string, url: string, keys: string[]) =>
    sdkCall<SQS.UntagQueueRequest, object>(instance, "sqs", "UntagQueue", {
      QueueUrl: url,
      TagKeys: keys,
    }),

  sendMessage: (instance: string, url: string, outgoing: OutgoingMessage) =>
    sdkCall<SQS.SendMessageRequest, SQS.SendMessageResult>(
      instance,
      "sqs",
      "SendMessage",
      sendInput(url, outgoing),
    ),

  /**
   * Sends copies of one message, 10 to a SendMessageBatch. Each FIFO copy gets
   * a deduplication ID of its own (newId makes one), or SQS would keep only one.
   */
  sendCopies: async (
    instance: string,
    url: string,
    outgoing: OutgoingMessage,
    copies: number,
    newId: () => string,
  ): Promise<CopiesSent> => {
    const outputs: Jsonified<SQS.SendMessageBatchResult>[] = []
    for (const entries of copyEntries(outgoing, copies, newId)) {
      outputs.push(
        await sdkCall<SQS.SendMessageBatchRequest, SQS.SendMessageBatchResult>(
          instance,
          "sqs",
          "SendMessageBatch",
          { QueueUrl: url, Entries: entries },
        ),
      )
    }
    const sent = outputs.reduce((total, output) => total + (output.Successful ?? []).length, 0)
    return { sent, failures: batchFailures(outputs) }
  },

  /**
   * Receives up to 10 messages. They stay in the queue, invisible for
   * visibilitySeconds, until deleted; 0 leaves them visible to the next receive.
   * A wait above 0 is a long poll: it returns as soon as a message is there.
   */
  receiveMessages: async (
    instance: string,
    url: string,
    receiving: Receiving,
  ): Promise<ReceivedMessage[]> => {
    const output = await sdkCall<SQS.ReceiveMessageRequest, SQS.ReceiveMessageResult>(
      instance,
      "sqs",
      "ReceiveMessage",
      {
        QueueUrl: url,
        MaxNumberOfMessages: batchLimit,
        VisibilityTimeout: receiving.visibilitySeconds,
        ...(receiving.waitSeconds > 0 ? { WaitTimeSeconds: receiving.waitSeconds } : {}),
        MessageAttributeNames: ["All"],
        MessageSystemAttributeNames: ["All"],
      },
    )
    const messages = (output.Messages ?? []).map(receivedMessage)
    // AWS Emulator 1.0.1046 ignores a VisibilityTimeout of 0 on ReceiveMessage
    // and hides the messages for the queue's default anyway, so make them
    // visible again explicitly. On SQS itself this changes nothing. The probe
    // in docs/consoles/sqs.md checks whether 1.0.1296 still needs it.
    if (receiving.visibilitySeconds === 0 && messages.length > 0) {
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

  /** Deletes up to 10 received messages at once; returns why any couldn't be deleted. */
  deleteMessages: async (
    instance: string,
    url: string,
    receiptHandles: string[],
  ): Promise<string[]> => {
    const output = await sdkCall<SQS.DeleteMessageBatchRequest, SQS.DeleteMessageBatchResult>(
      instance,
      "sqs",
      "DeleteMessageBatch",
      {
        QueueUrl: url,
        Entries: receiptHandles.map((handle, i) => ({ Id: String(i), ReceiptHandle: handle })),
      },
    )
    return batchFailures([output])
  },

  /** Changes how long a received message stays in flight; 0 makes it available again. */
  changeVisibility: (instance: string, url: string, receiptHandle: string, seconds: number) =>
    sdkCall<SQS.ChangeMessageVisibilityRequest, object>(
      instance,
      "sqs",
      "ChangeMessageVisibility",
      { QueueUrl: url, ReceiptHandle: receiptHandle, VisibilityTimeout: seconds },
    ),

  /** The queues whose redrive policy names this one as their dead-letter queue. */
  deadLetterSources: async (instance: string, url: string): Promise<Queue[]> => {
    const queues: Queue[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SQS.ListDeadLetterSourceQueuesRequest,
        SQS.ListDeadLetterSourceQueuesResult
      >(instance, "sqs", "ListDeadLetterSourceQueues", {
        QueueUrl: url,
        MaxResults: 1000,
        ...(token ? { NextToken: token } : {}),
      })
      for (const source of output.queueUrls ?? []) {
        queues.push({ name: queueName(source), url: source })
      }
      token = output.NextToken
    } while (token)
    return queues.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A dead-letter queue's most recent redrives (up to 10), as SQS lists them. */
  moveTasks: async (instance: string, sourceArn: string): Promise<MoveTask[]> => {
    const output = await sdkCall<SQS.ListMessageMoveTasksRequest, SQS.ListMessageMoveTasksResult>(
      instance,
      "sqs",
      "ListMessageMoveTasks",
      { SourceArn: sourceArn, MaxResults: batchLimit },
    )
    return (output.Results ?? []).map(moveTask)
  },

  /** Starts a redrive; a destination named by queue name is looked up for its ARN first. */
  startMoveTask: async (instance: string, redrive: Redrive) => {
    const destinationArn = redrive.destination
      ? await sqs.queueArn(instance, redrive.destination)
      : undefined
    return sdkCall<SQS.StartMessageMoveTaskRequest, SQS.StartMessageMoveTaskResult>(
      instance,
      "sqs",
      "StartMessageMoveTask",
      {
        SourceArn: redrive.sourceArn,
        ...(destinationArn ? { DestinationArn: destinationArn } : {}),
        ...(redrive.maxPerSecond ? { MaxNumberOfMessagesPerSecond: redrive.maxPerSecond } : {}),
      },
    )
  },

  cancelMoveTask: (instance: string, handle: string) =>
    sdkCall<SQS.CancelMessageMoveTaskRequest, SQS.CancelMessageMoveTaskResult>(
      instance,
      "sqs",
      "CancelMessageMoveTask",
      { TaskHandle: handle },
    ),

  /** The Lambda functions reading a queue: event source mappings whose source is its ARN. */
  triggers: async (instance: string, queueArn: string): Promise<QueueTrigger[]> => {
    const triggers: QueueTrigger[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        Lambda.ListEventSourceMappingsRequest,
        Lambda.ListEventSourceMappingsResponse
      >(instance, "lambda", "ListEventSourceMappings", {
        EventSourceArn: queueArn,
        ...(marker ? { Marker: marker } : {}),
      })
      triggers.push(...(output.EventSourceMappings ?? []).map(queueTrigger))
      marker = output.NextMarker ?? undefined
    } while (marker)
    return triggers
  },

  /** The SNS topics delivering to a queue: every subscription, kept where it ends at the queue. */
  subscriptions: async (instance: string, queueArn: string): Promise<QueueSubscription[]> => {
    const all: Jsonified<SNS.Subscription>[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SNS.ListSubscriptionsInput, SNS.ListSubscriptionsResponse>(
        instance,
        "sns",
        "ListSubscriptions",
        token ? { NextToken: token } : {},
      )
      all.push(...(output.Subscriptions ?? []))
      token = output.NextToken
    } while (token)
    return queueSubscriptions(all, queueArn)
  },
}

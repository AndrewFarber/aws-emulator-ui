// SQS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import { sdkCall } from "../client"
import { type PolicyStatement, withStatements } from "../iam/policies"
import { lambda } from "../lambda/client"
import type { Jsonified, SQS } from "../sdk"
import { sns } from "../sns/client"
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
  listQueues: async (where: RegionParams): Promise<Queue[]> => {
    const queues: Queue[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SQS.ListQueuesRequest, SQS.ListQueuesResult>(
        where,
        "sqs",
        "ListQueues",
        { MaxResults: 1000, ...(token ? { NextToken: token } : {}) },
      )
      for (const url of output.QueueUrls ?? []) queues.push({ name: queueName(url), url })
      token = output.NextToken
    } while (token)
    return queues.sort((a, b) => a.name.localeCompare(b.name))
  },

  queueUrl: async (where: RegionParams, name: string): Promise<string> => {
    const output = await sdkCall<SQS.GetQueueUrlRequest, SQS.GetQueueUrlResult>(
      where,
      "sqs",
      "GetQueueUrl",
      { QueueName: name },
    )
    return output.QueueUrl ?? ""
  },

  /** Every attribute of a queue, as GetQueueAttributes returns them. */
  attributes: async (where: RegionParams, url: string): Promise<Record<string, string>> => {
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      where,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: url, AttributeNames: ["All"] },
    )
    return output.Attributes ?? {}
  },

  details: async (where: RegionParams, url: string): Promise<QueueDetails> =>
    queueDetails(await sqs.attributes(where, url)),

  /** A queue's ARN, by name: what a redrive policy and a message move task name it by. */
  queueArn: async (where: RegionParams, name: string): Promise<string> => {
    const url = await sqs.queueUrl(where, name)
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      where,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: url, AttributeNames: ["QueueArn"] },
    )
    return output.Attributes?.QueueArn ?? ""
  },

  /** Creates a queue; a FIFO queue's name must end in ".fifo", and its attributes say FIFO. */
  createQueue: (
    where: RegionParams,
    name: string,
    attributes: QueueAttributes,
    tags: Record<string, string>,
  ) =>
    sdkCall<SQS.CreateQueueRequest, SQS.CreateQueueResult>(where, "sqs", "CreateQueue", {
      QueueName: name,
      ...(Object.keys(attributes).length > 0 ? { Attributes: attributes } : {}),
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
    }),

  setAttributes: (where: RegionParams, url: string, attributes: QueueAttributes) =>
    sdkCall<SQS.SetQueueAttributesRequest, object>(where, "sqs", "SetQueueAttributes", {
      QueueUrl: url,
      Attributes: attributes,
    }),

  /**
   * Adds statements to a queue's policy, each only once; the policy's other
   * statements are kept (see withStatements).
   */
  addPolicyStatements: async (where: RegionParams, url: string, statements: PolicyStatement[]) => {
    const current = (await sqs.attributes(where, url)).Policy
    const policy = withStatements(current, statements)
    if (policy !== undefined) await sqs.setAttributes(where, url, { Policy: policy })
  },

  deleteQueue: (where: RegionParams, url: string) =>
    sdkCall<SQS.DeleteQueueRequest, object>(where, "sqs", "DeleteQueue", { QueueUrl: url }),

  purgeQueue: (where: RegionParams, url: string) =>
    sdkCall<SQS.PurgeQueueRequest, object>(where, "sqs", "PurgeQueue", { QueueUrl: url }),

  tags: async (where: RegionParams, url: string): Promise<Record<string, string>> => {
    const output = await sdkCall<SQS.ListQueueTagsRequest, SQS.ListQueueTagsResult>(
      where,
      "sqs",
      "ListQueueTags",
      { QueueUrl: url },
    )
    return output.Tags ?? {}
  },

  tagQueue: (where: RegionParams, url: string, tags: Record<string, string>) =>
    sdkCall<SQS.TagQueueRequest, object>(where, "sqs", "TagQueue", {
      QueueUrl: url,
      Tags: tags,
    }),

  untagQueue: (where: RegionParams, url: string, keys: string[]) =>
    sdkCall<SQS.UntagQueueRequest, object>(where, "sqs", "UntagQueue", {
      QueueUrl: url,
      TagKeys: keys,
    }),

  sendMessage: (where: RegionParams, url: string, outgoing: OutgoingMessage) =>
    sdkCall<SQS.SendMessageRequest, SQS.SendMessageResult>(
      where,
      "sqs",
      "SendMessage",
      sendInput(url, outgoing),
    ),

  /**
   * Sends copies of one message, 10 to a SendMessageBatch. Each FIFO copy gets
   * a deduplication ID of its own (newId makes one), or SQS would keep only one.
   */
  sendCopies: async (
    where: RegionParams,
    url: string,
    outgoing: OutgoingMessage,
    copies: number,
    newId: () => string,
  ): Promise<CopiesSent> => {
    const outputs: Jsonified<SQS.SendMessageBatchResult>[] = []
    for (const entries of copyEntries(outgoing, copies, newId)) {
      outputs.push(
        await sdkCall<SQS.SendMessageBatchRequest, SQS.SendMessageBatchResult>(
          where,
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
    where: RegionParams,
    url: string,
    receiving: Receiving,
  ): Promise<ReceivedMessage[]> => {
    const output = await sdkCall<SQS.ReceiveMessageRequest, SQS.ReceiveMessageResult>(
      where,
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
    // A visibility timeout of 0 leaves them visible (engine test: calls.test.ts).
    return (output.Messages ?? []).map(receivedMessage)
  },

  deleteMessage: (where: RegionParams, url: string, receiptHandle: string) =>
    sdkCall<SQS.DeleteMessageRequest, object>(where, "sqs", "DeleteMessage", {
      QueueUrl: url,
      ReceiptHandle: receiptHandle,
    }),

  /** Deletes up to 10 received messages at once; returns why any couldn't be deleted. */
  deleteMessages: async (
    where: RegionParams,
    url: string,
    receiptHandles: string[],
  ): Promise<string[]> => {
    const output = await sdkCall<SQS.DeleteMessageBatchRequest, SQS.DeleteMessageBatchResult>(
      where,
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
  changeVisibility: (where: RegionParams, url: string, receiptHandle: string, seconds: number) =>
    sdkCall<SQS.ChangeMessageVisibilityRequest, object>(where, "sqs", "ChangeMessageVisibility", {
      QueueUrl: url,
      ReceiptHandle: receiptHandle,
      VisibilityTimeout: seconds,
    }),

  /** The queues whose redrive policy names this one as their dead-letter queue. */
  deadLetterSources: async (where: RegionParams, url: string): Promise<Queue[]> => {
    const queues: Queue[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SQS.ListDeadLetterSourceQueuesRequest,
        SQS.ListDeadLetterSourceQueuesResult
      >(where, "sqs", "ListDeadLetterSourceQueues", {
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
  moveTasks: async (where: RegionParams, sourceArn: string): Promise<MoveTask[]> => {
    const output = await sdkCall<SQS.ListMessageMoveTasksRequest, SQS.ListMessageMoveTasksResult>(
      where,
      "sqs",
      "ListMessageMoveTasks",
      { SourceArn: sourceArn, MaxResults: batchLimit },
    )
    return (output.Results ?? []).map(moveTask)
  },

  /** Starts a redrive; a destination named by queue name is looked up for its ARN first. */
  startMoveTask: async (where: RegionParams, redrive: Redrive) => {
    const destinationArn = redrive.destination
      ? await sqs.queueArn(where, redrive.destination)
      : undefined
    return sdkCall<SQS.StartMessageMoveTaskRequest, SQS.StartMessageMoveTaskResult>(
      where,
      "sqs",
      "StartMessageMoveTask",
      {
        SourceArn: redrive.sourceArn,
        ...(destinationArn ? { DestinationArn: destinationArn } : {}),
        ...(redrive.maxPerSecond ? { MaxNumberOfMessagesPerSecond: redrive.maxPerSecond } : {}),
      },
    )
  },

  cancelMoveTask: (where: RegionParams, handle: string) =>
    sdkCall<SQS.CancelMessageMoveTaskRequest, SQS.CancelMessageMoveTaskResult>(
      where,
      "sqs",
      "CancelMessageMoveTask",
      { TaskHandle: handle },
    ),

  /** The Lambda functions reading a queue: event source mappings whose source is its ARN. */
  triggers: async (where: RegionParams, queueArn: string): Promise<QueueTrigger[]> =>
    (await lambda.mappings(where, { EventSourceArn: queueArn })).map(queueTrigger),

  /** The SNS topics delivering to a queue: every subscription, kept where it ends at the queue. */
  subscriptions: async (where: RegionParams, queueArn: string): Promise<QueueSubscription[]> =>
    queueSubscriptions(await sns.listAllSubscriptions(where), queueArn),
}

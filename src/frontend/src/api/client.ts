// Typed access to the engine, through the desktop app's bridge
// (window.slipwork). Engine types are generated (types.ts); the S3 shapes
// below are the slices of S3's own outputs this UI reads.

import type { DownloadOutcome, Envelope, RpcErrorObject } from "./bridge"
import {
  type ErrorKind,
  type InstanceStatus,
  type LogsResult,
  type MethodName,
  type Methods,
  protocolVersion,
} from "./types"

/** A failed engine call, with the ontology's error kind and the instance's code. */
export class EngineError extends Error {
  readonly kind?: ErrorKind
  readonly code?: string

  constructor(error: RpcErrorObject) {
    super(error.message)
    this.name = "EngineError"
    this.kind = error.data?.kind
    this.code = error.data?.code
  }
}

/** Unwraps an envelope: its result, or an EngineError. */
function unwrap<T>(envelope: Envelope<T>): T {
  if (!envelope.ok) {
    throw new EngineError(envelope.error)
  }
  return envelope.result
}

async function invoke<M extends MethodName>(
  method: M,
  params: Methods[M]["params"],
): Promise<Methods[M]["result"]> {
  return unwrap(await window.slipwork.invoke(method, params))
}

/** Calls any operation on an instance and returns its output. */
async function call<T>(instance: string, service: string, operation: string, input?: object) {
  const result = await invoke("call", { instance, service, operation, input })
  return result.output as T
}

export const engine = {
  hello: () => invoke("engine.hello", { protocol: protocolVersion, client: "slipwork renderer" }),
  listInstances: async (): Promise<InstanceStatus[]> => (await invoke("instances.list", {})) ?? [],
  startInstance: (product: string, port: number) => invoke("instances.start", { product, port }),
  stopInstance: (instance: string) => invoke("instances.stop", { instance }),
  forgetInstance: (instance: string) => invoke("instances.forget", { instance }),
  logs: (instance: string, after: number): Promise<LogsResult> =>
    invoke("instances.logs", { instance, after }),
  subscribeToLogs: (instance: string) =>
    invoke("subscribe", { topic: "instance.log", key: instance }),
  unsubscribeFromLogs: (instance: string) =>
    invoke("unsubscribe", { topic: "instance.log", key: instance }),
}

export type Bucket = { name: string; created: string }

export type S3Object = { key: string; size: number; modified: string }

export type ObjectPage = {
  prefixes: string[]
  objects: S3Object[]
  nextToken?: string
}

// The parts of S3's outputs the UI reads, as the engine encodes them: member
// names as keys.
type ListBucketsOutput = { Buckets: { Name: string; CreationDate: string }[] | null }
type ListObjectsOutput = {
  CommonPrefixes: { Prefix: string }[] | null
  Contents: { Key: string; Size: number; LastModified: string }[] | null
  IsTruncated: boolean | null
  NextContinuationToken: string | null
}

export const s3 = {
  listBuckets: async (instance: string): Promise<Bucket[]> => {
    const output = await call<ListBucketsOutput>(instance, "s3", "ListBuckets")
    return (output.Buckets ?? []).map((b) => ({ name: b.Name, created: b.CreationDate }))
  },

  createBucket: (instance: string, bucket: string) =>
    call(instance, "s3", "CreateBucket", { Bucket: bucket }),

  deleteBucket: (instance: string, bucket: string) =>
    call(instance, "s3", "DeleteBucket", { Bucket: bucket }),

  listObjects: async (
    instance: string,
    bucket: string,
    prefix: string,
    token?: string,
  ): Promise<ObjectPage> => {
    const output = await call<ListObjectsOutput>(instance, "s3", "ListObjectsV2", {
      Bucket: bucket,
      Delimiter: "/",
      MaxKeys: 500,
      ...(prefix ? { Prefix: prefix } : {}),
      ...(token ? { ContinuationToken: token } : {}),
    })
    return {
      prefixes: (output.CommonPrefixes ?? []).map((p) => p.Prefix),
      objects: (output.Contents ?? []).map((o) => ({
        key: o.Key,
        size: o.Size,
        modified: o.LastModified,
      })),
      nextToken: output.IsTruncated ? (output.NextContinuationToken ?? undefined) : undefined,
    }
  },

  deleteObject: (instance: string, bucket: string, key: string) =>
    call(instance, "s3", "DeleteObject", { Bucket: bucket, Key: key }),

  upload: async (instance: string, bucket: string, key: string, file: File) =>
    unwrap(
      await window.slipwork.upload({
        instance,
        bucket,
        key,
        file,
        contentType: file.type || undefined,
      }),
    ),

  download: async (instance: string, bucket: string, key: string): Promise<DownloadOutcome> =>
    unwrap(
      await window.slipwork.download({
        instance,
        bucket,
        key,
        suggestedName: key.split("/").pop() || key,
      }),
    ),
}

/** What instances' releases cover, and calls to any operation. */
export const services = {
  list: (instance: string) => invoke("services.list", { instance }),
  describe: (instance: string, service: string) =>
    invoke("services.describe", { instance, service }),
  schemas: async (instance: string, service: string, ids: string[]) =>
    (await invoke("schemas.get", { instance, service, ids })) ?? [],
  call: (instance: string, service: string, operation: string, input: unknown) =>
    invoke("call", { instance, service, operation, input }),
}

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

// The parts of SQS's outputs the UI reads, as the engine encodes them.
type ListQueuesOutput = { QueueUrls: string[] | null; NextToken: string | null }
type QueueAttributesOutput = { Attributes: Record<string, string> | null }
type ReceiveMessageOutput = {
  Messages:
    | {
        MessageId: string
        Body: string
        ReceiptHandle: string
        Attributes: Record<string, string> | null
        MessageAttributes: Record<string, { DataType: string; StringValue: string | null }> | null
      }[]
    | null
}

/** A queue's name is the last part of its URL. */
export function queueName(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1)
}

export const sqs = {
  listQueues: async (instance: string): Promise<Queue[]> => {
    const queues: Queue[] = []
    let token: string | undefined
    do {
      const output: ListQueuesOutput = await call(instance, "sqs", "ListQueues", {
        MaxResults: 1000,
        ...(token ? { NextToken: token } : {}),
      })
      for (const url of output.QueueUrls ?? []) queues.push({ name: queueName(url), url })
      token = output.NextToken ?? undefined
    } while (token)
    return queues.sort((a, b) => a.name.localeCompare(b.name))
  },

  queueUrl: async (instance: string, name: string): Promise<string> => {
    const output = await call<{ QueueUrl: string }>(instance, "sqs", "GetQueueUrl", {
      QueueName: name,
    })
    return output.QueueUrl
  },

  details: async (instance: string, url: string): Promise<QueueDetails> => {
    const output = await call<QueueAttributesOutput>(instance, "sqs", "GetQueueAttributes", {
      QueueUrl: url,
      AttributeNames: ["All"],
    })
    const a = output.Attributes ?? {}
    const count = (name: string) => Number(a[name] ?? 0)
    return {
      arn: a.QueueArn ?? "",
      fifo: a.FifoQueue === "true",
      available: count("ApproximateNumberOfMessages"),
      inFlight: count("ApproximateNumberOfMessagesNotVisible"),
      delayed: count("ApproximateNumberOfMessagesDelayed"),
      visibilityTimeout: count("VisibilityTimeout"),
      retentionSeconds: count("MessageRetentionPeriod"),
    }
  },

  /** Creates a queue; a FIFO queue's name must end in ".fifo". */
  createQueue: (instance: string, name: string, fifo: boolean) =>
    call<{ QueueUrl: string }>(instance, "sqs", "CreateQueue", {
      QueueName: name,
      ...(fifo ? { Attributes: { FifoQueue: "true" } } : {}),
    }),

  deleteQueue: (instance: string, url: string) =>
    call(instance, "sqs", "DeleteQueue", { QueueUrl: url }),

  purgeQueue: (instance: string, url: string) =>
    call(instance, "sqs", "PurgeQueue", { QueueUrl: url }),

  sendMessage: (
    instance: string,
    url: string,
    message: { body: string; delaySeconds?: number; groupId?: string },
  ) =>
    call<{ MessageId: string }>(instance, "sqs", "SendMessage", {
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
    const output = await call<ReceiveMessageOutput>(instance, "sqs", "ReceiveMessage", {
      QueueUrl: url,
      MaxNumberOfMessages: 10,
      VisibilityTimeout: visibilitySeconds,
      MessageAttributeNames: ["All"],
      MessageSystemAttributeNames: ["All"],
    })
    const messages = (output.Messages ?? []).map((m) => ({
      id: m.MessageId,
      body: m.Body,
      receiptHandle: m.ReceiptHandle,
      attributes: m.Attributes ?? {},
      messageAttributes: Object.fromEntries(
        Object.entries(m.MessageAttributes ?? {}).map(([name, v]) => [
          name,
          v.StringValue ?? `(${v.DataType})`,
        ]),
      ),
    }))
    // AWS Emulator 1.0.1046 ignores a VisibilityTimeout of 0 on ReceiveMessage
    // and hides the messages for the queue's default anyway, so make them
    // visible again explicitly. On SQS itself this changes nothing.
    if (visibilitySeconds === 0 && messages.length > 0) {
      await call(instance, "sqs", "ChangeMessageVisibilityBatch", {
        QueueUrl: url,
        Entries: messages.map((m, i) => ({
          Id: String(i),
          ReceiptHandle: m.receiptHandle,
          VisibilityTimeout: 0,
        })),
      })
    }
    return messages
  },

  deleteMessage: (instance: string, url: string, receiptHandle: string) =>
    call(instance, "sqs", "DeleteMessage", { QueueUrl: url, ReceiptHandle: receiptHandle }),
}

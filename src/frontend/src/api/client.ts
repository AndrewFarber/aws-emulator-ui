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

// --- SSM ---

/** The three types of an SSM parameter. */
export const parameterTypes = ["String", "StringList", "SecureString"] as const

export type ParameterType = (typeof parameterTypes)[number]

/** A parameter as the list shows it, from DescribeParameters (which never returns values). */
export type ParameterSummary = {
  name: string
  type: ParameterType
  version: number
  modified: string
}

/**
 * One parameter's current version. For a SecureString without decryption,
 * value is the ciphertext, which the UI never shows.
 */
export type ParameterDetails = {
  name: string
  type: ParameterType
  value: string
  version: number
  arn: string
  dataType: string
  modified: string
}

/** One version of a parameter, from its history. */
export type ParameterVersion = {
  version: number
  type: ParameterType
  value: string
  description: string
  modified: string
  modifiedBy: string
}

// The parts of SSM's outputs the UI reads, as the engine encodes them.
type DescribeParametersOutput = {
  Parameters:
    | { Name: string; Type: ParameterType; Version: number; LastModifiedDate: string }[]
    | null
  NextToken: string | null
}
type GetParameterOutput = {
  Parameter: {
    Name: string
    Type: ParameterType
    Value: string
    Version: number
    ARN: string
    DataType: string | null
    LastModifiedDate: string
  }
}
type GetParameterHistoryOutput = {
  Parameters:
    | {
        Version: number
        Type: ParameterType
        Value: string
        Description: string | null
        LastModifiedDate: string
        LastModifiedUser: string | null
      }[]
    | null
  NextToken: string | null
}

export const ssm = {
  /** Every parameter whose name begins with prefix ("" for all), sorted by name. */
  listParameters: async (instance: string, prefix: string): Promise<ParameterSummary[]> => {
    const parameters: ParameterSummary[] = []
    let token: string | undefined
    do {
      const output: DescribeParametersOutput = await call(instance, "ssm", "DescribeParameters", {
        MaxResults: 50,
        ...(prefix
          ? { ParameterFilters: [{ Key: "Name", Option: "BeginsWith", Values: [prefix] }] }
          : {}),
        ...(token ? { NextToken: token } : {}),
      })
      for (const p of output.Parameters ?? []) {
        parameters.push({
          name: p.Name,
          type: p.Type,
          version: p.Version,
          modified: p.LastModifiedDate,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return parameters.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A parameter's current version; decrypt reads a SecureString's plain value. */
  getParameter: async (
    instance: string,
    name: string,
    decrypt: boolean,
  ): Promise<ParameterDetails> => {
    const output = await call<GetParameterOutput>(instance, "ssm", "GetParameter", {
      Name: name,
      WithDecryption: decrypt,
    })
    const p = output.Parameter
    return {
      name: p.Name,
      type: p.Type,
      value: p.Value,
      version: p.Version,
      arn: p.ARN,
      dataType: p.DataType ?? "",
      modified: p.LastModifiedDate,
    }
  },

  /** Every version of a parameter, newest first. SecureString values stay encrypted. */
  getHistory: async (instance: string, name: string): Promise<ParameterVersion[]> => {
    const versions: ParameterVersion[] = []
    let token: string | undefined
    do {
      const output: GetParameterHistoryOutput = await call(instance, "ssm", "GetParameterHistory", {
        Name: name,
        MaxResults: 50,
        ...(token ? { NextToken: token } : {}),
      })
      for (const v of output.Parameters ?? []) {
        versions.push({
          version: v.Version,
          type: v.Type,
          value: v.Value,
          description: v.Description ?? "",
          modified: v.LastModifiedDate,
          modifiedBy: v.LastModifiedUser ?? "",
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return versions.sort((a, b) => b.version - a.version)
  },

  /** Creates a parameter; SSM refuses a name that already exists. */
  createParameter: (
    instance: string,
    parameter: { name: string; type: ParameterType; value: string; description?: string },
  ) =>
    call<{ Version: number }>(instance, "ssm", "PutParameter", {
      Name: parameter.name,
      Type: parameter.type,
      Value: parameter.value,
      Overwrite: false,
      ...(parameter.description ? { Description: parameter.description } : {}),
    }),

  /** Writes a new version of an existing parameter, keeping its type. */
  putValue: (instance: string, name: string, type: ParameterType, value: string) =>
    call<{ Version: number }>(instance, "ssm", "PutParameter", {
      Name: name,
      Type: type,
      Value: value,
      Overwrite: true,
    }),

  deleteParameter: (instance: string, name: string) =>
    call(instance, "ssm", "DeleteParameter", { Name: name }),
}

// --- Secrets Manager ------------------------------------------------------

/** A secret, as the list shows it. */
export type Secret = {
  name: string
  arn: string
  description?: string
  lastChanged?: string
  /** When deletion was requested; set while the secret is scheduled for deletion. */
  deleted?: string
}

/** A secret's details, from DescribeSecret. Its value is never part of them. */
export type SecretDetails = Secret & {
  created?: string
  lastAccessed?: string
  kmsKeyId?: string
  tags: { key: string; value: string }[]
}

/** One version of a secret's value, without the value. */
export type SecretVersion = { id: string; stages: string[]; created?: string }

/** A secret's value: text, or binary, of which the UI shows only the size. */
export type SecretValue = {
  versionId: string
  text?: string
  /** The size of a binary value, in bytes. */
  binaryBytes?: number
}

/** How a deletion goes: after a recovery window (7 to 30 days), or at once. */
export type SecretDeletion = { recoveryDays: number } | { force: true }

// The parts of Secrets Manager's outputs the UI reads, as the engine encodes
// them: member names as keys, timestamps as ISO strings, blobs as base64.
type SecretListEntry = {
  Name: string
  ARN: string
  Description: string | null
  LastChangedDate: string | null
  DeletedDate: string | null
}
type ListSecretsOutput = { SecretList: SecretListEntry[] | null; NextToken: string | null }
type DescribeSecretOutput = SecretListEntry & {
  CreatedDate: string | null
  LastAccessedDate: string | null
  KmsKeyId: string | null
  Tags: { Key: string; Value: string }[] | null
}
type ListSecretVersionIdsOutput = {
  Versions:
    | { VersionId: string; VersionStages: string[] | null; CreatedDate: string | null }[]
    | null
  NextToken: string | null
}
type GetSecretValueOutput = {
  VersionId: string
  SecretString: string | null
  SecretBinary: string | null
}

/** The list's view of a secret, from ListSecrets or DescribeSecret. */
function toSecret(entry: SecretListEntry): Secret {
  return {
    name: entry.Name,
    arn: entry.ARN,
    description: entry.Description ?? undefined,
    lastChanged: entry.LastChangedDate ?? undefined,
    deleted: entry.DeletedDate ?? undefined,
  }
}

/** The number of bytes a base64 string decodes to. */
function base64Bytes(base64: string): number {
  return atob(base64).length
}

export const secretsManager = {
  /** Every secret, including those scheduled for deletion, by name. */
  listSecrets: async (instance: string): Promise<Secret[]> => {
    const secrets: Secret[] = []
    let token: string | undefined
    do {
      const output: ListSecretsOutput = await call(instance, "secretsmanager", "ListSecrets", {
        IncludePlannedDeletion: true,
        MaxResults: 100,
        ...(token ? { NextToken: token } : {}),
      })
      for (const entry of output.SecretList ?? []) secrets.push(toSecret(entry))
      token = output.NextToken ?? undefined
    } while (token)
    return secrets.sort((a, b) => a.name.localeCompare(b.name))
  },

  describeSecret: async (instance: string, name: string): Promise<SecretDetails> => {
    const output = await call<DescribeSecretOutput>(instance, "secretsmanager", "DescribeSecret", {
      SecretId: name,
    })
    return {
      ...toSecret(output),
      created: output.CreatedDate ?? undefined,
      lastAccessed: output.LastAccessedDate ?? undefined,
      kmsKeyId: output.KmsKeyId ?? undefined,
      tags: (output.Tags ?? []).map((t) => ({ key: t.Key, value: t.Value })),
    }
  },

  /** Every version of a secret, newest first, including those with no stage left. */
  listVersions: async (instance: string, name: string): Promise<SecretVersion[]> => {
    const versions: SecretVersion[] = []
    let token: string | undefined
    do {
      const output: ListSecretVersionIdsOutput = await call(
        instance,
        "secretsmanager",
        "ListSecretVersionIds",
        {
          SecretId: name,
          IncludeDeprecated: true,
          MaxResults: 100,
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const v of output.Versions ?? []) {
        versions.push({
          id: v.VersionId,
          stages: v.VersionStages ?? [],
          created: v.CreatedDate ?? undefined,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return versions.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  },

  /** The current (AWSCURRENT) value. Call it only when a person asks to see it. */
  getValue: async (instance: string, name: string): Promise<SecretValue> => {
    const output = await call<GetSecretValueOutput>(instance, "secretsmanager", "GetSecretValue", {
      SecretId: name,
    })
    return {
      versionId: output.VersionId,
      text: output.SecretString ?? undefined,
      binaryBytes: output.SecretBinary ? base64Bytes(output.SecretBinary) : undefined,
    }
  },

  /** Creates a secret with a text value; no KMS key ID means the default key. */
  createSecret: (
    instance: string,
    secret: { name: string; description?: string; value: string; kmsKeyId?: string },
  ) =>
    call<{ ARN: string; Name: string }>(instance, "secretsmanager", "CreateSecret", {
      Name: secret.name,
      SecretString: secret.value,
      ...(secret.description ? { Description: secret.description } : {}),
      ...(secret.kmsKeyId ? { KmsKeyId: secret.kmsKeyId } : {}),
    }),

  /** Stores a new value, which becomes the AWSCURRENT version. */
  putValue: (instance: string, name: string, value: string) =>
    call<{ VersionId: string }>(instance, "secretsmanager", "PutSecretValue", {
      SecretId: name,
      SecretString: value,
    }),

  deleteSecret: (instance: string, name: string, deletion: SecretDeletion) =>
    call<{ DeletionDate: string | null }>(instance, "secretsmanager", "DeleteSecret", {
      SecretId: name,
      ...("force" in deletion
        ? { ForceDeleteWithoutRecovery: true }
        : { RecoveryWindowInDays: deletion.recoveryDays }),
    }),

  /** Cancels a scheduled deletion. */
  restoreSecret: (instance: string, name: string) =>
    call(instance, "secretsmanager", "RestoreSecret", { SecretId: name }),
}

// --- SNS ---

/** A topic: its name, and the ARN every SNS call addresses it by. */
export type Topic = { name: string; arn: string }

/** A topic's settings and subscription counts, from its attributes. */
export type TopicDetails = {
  arn: string
  displayName: string
  fifo: boolean
  contentBasedDeduplication: boolean
  /** Subscriptions that receive messages, and those still waiting for confirmation. */
  confirmed: number
  pending: number
}

/** One subscription of a topic. Its ARN is "PendingConfirmation" until confirmed. */
export type Subscription = { arn: string; protocol: string; endpoint: string }

/** The protocols a subscription can use. */
export const snsProtocols = [
  "sqs",
  "lambda",
  "http",
  "https",
  "email",
  "email-json",
  "sms",
  "application",
  "firehose",
] as const

/** The ARN SNS gives a subscription until its endpoint confirms it. */
export const pendingConfirmation = "PendingConfirmation"

// The parts of SNS's outputs the UI reads, as the engine encodes them.
type ListTopicsOutput = { Topics: { TopicArn: string }[] | null; NextToken: string | null }
type TopicAttributesOutput = { Attributes: Record<string, string> | null }
type ListSubscriptionsOutput = {
  Subscriptions: { SubscriptionArn: string; Protocol: string; Endpoint: string }[] | null
  NextToken: string | null
}

/** An IAM policy document, as a queue's Policy attribute holds it. */
type PolicyDocument = { Version?: string; Statement?: PolicyStatement | PolicyStatement[] }
type PolicyStatement = { Sid?: string } & Record<string, unknown>

/** A topic's (or a queue's) name is the last part of its ARN. */
export function topicName(arn: string): string {
  return arn.slice(arn.lastIndexOf(":") + 1)
}

export const sns = {
  listTopics: async (instance: string): Promise<Topic[]> => {
    const topics: Topic[] = []
    let token: string | undefined
    do {
      const output: ListTopicsOutput = await call(instance, "sns", "ListTopics", {
        ...(token ? { NextToken: token } : {}),
      })
      for (const t of output.Topics ?? [])
        topics.push({ name: topicName(t.TopicArn), arn: t.TopicArn })
      token = output.NextToken ?? undefined
    } while (token)
    return topics.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A topic's ARN, by name, from the list; SNS has no call that looks one up. */
  topicArn: async (instance: string, name: string): Promise<string> => {
    const topics = await sns.listTopics(instance)
    const topic = topics.find((t) => t.name === name)
    if (!topic) {
      throw new Error(`No topic named ${name} in ${instance}`)
    }
    return topic.arn
  },

  details: async (instance: string, arn: string): Promise<TopicDetails> => {
    const output = await call<TopicAttributesOutput>(instance, "sns", "GetTopicAttributes", {
      TopicArn: arn,
    })
    const a = output.Attributes ?? {}
    return {
      arn,
      displayName: a.DisplayName ?? "",
      fifo: a.FifoTopic === "true",
      contentBasedDeduplication: a.ContentBasedDeduplication === "true",
      confirmed: Number(a.SubscriptionsConfirmed ?? 0),
      pending: Number(a.SubscriptionsPending ?? 0),
    }
  },

  /** Creates a topic; a FIFO topic's name must end in ".fifo". */
  createTopic: (
    instance: string,
    topic: { name: string; fifo: boolean; contentBasedDeduplication: boolean },
  ) =>
    call<{ TopicArn: string }>(instance, "sns", "CreateTopic", {
      Name: topic.name,
      ...(topic.fifo
        ? {
            Attributes: {
              FifoTopic: "true",
              ContentBasedDeduplication: String(topic.contentBasedDeduplication),
            },
          }
        : {}),
    }),

  deleteTopic: (instance: string, arn: string) =>
    call(instance, "sns", "DeleteTopic", { TopicArn: arn }),

  listSubscriptions: async (instance: string, arn: string): Promise<Subscription[]> => {
    const subscriptions: Subscription[] = []
    let token: string | undefined
    do {
      const output: ListSubscriptionsOutput = await call(
        instance,
        "sns",
        "ListSubscriptionsByTopic",
        { TopicArn: arn, ...(token ? { NextToken: token } : {}) },
      )
      for (const s of output.Subscriptions ?? []) {
        subscriptions.push({ arn: s.SubscriptionArn, protocol: s.Protocol, endpoint: s.Endpoint })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return subscriptions
  },

  /** Subscribes an endpoint; rawMessageDelivery sends the bare message, without SNS's envelope. */
  subscribe: (
    instance: string,
    arn: string,
    subscription: { protocol: string; endpoint: string; rawMessageDelivery?: boolean },
  ) =>
    call<{ SubscriptionArn: string }>(instance, "sns", "Subscribe", {
      TopicArn: arn,
      Protocol: subscription.protocol,
      Endpoint: subscription.endpoint,
      ReturnSubscriptionArn: true,
      ...(subscription.rawMessageDelivery ? { Attributes: { RawMessageDelivery: "true" } } : {}),
    }),

  /**
   * Adds a statement to a queue's policy that lets a topic send to it, as the
   * AWS console does when it subscribes a queue. Without it SNS withholds the
   * topic's messages from the queue. The statement's Sid names the topic, so
   * it is added only once; the policy's other statements are kept.
   */
  allowTopicToSendToQueue: async (
    instance: string,
    topicArn: string,
    queue: { url: string; arn: string },
  ) => {
    const output = await call<QueueAttributesOutput>(instance, "sqs", "GetQueueAttributes", {
      QueueUrl: queue.url,
      AttributeNames: ["Policy"],
    })
    const current = output.Attributes?.Policy
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const sid = `topic-subscription-${topicArn}`
    if (statements.some((s) => s.Sid === sid)) {
      return
    }
    statements.push({
      Sid: sid,
      Effect: "Allow",
      Principal: { Service: "sns.amazonaws.com" },
      Action: "sqs:SendMessage",
      Resource: queue.arn,
      Condition: { ArnLike: { "aws:SourceArn": topicArn } },
    })
    await call(instance, "sqs", "SetQueueAttributes", {
      QueueUrl: queue.url,
      Attributes: { Policy: JSON.stringify({ ...policy, Statement: statements }) },
    })
  },

  unsubscribe: (instance: string, subscriptionArn: string) =>
    call(instance, "sns", "Unsubscribe", { SubscriptionArn: subscriptionArn }),

  /**
   * Publishes one message to every subscription. A FIFO topic needs a message
   * group, and a deduplication ID unless it deduplicates by content.
   */
  publish: (
    instance: string,
    arn: string,
    message: {
      body: string
      subject?: string
      attributes?: Record<string, string>
      groupId?: string
      deduplicationId?: string
    },
  ) =>
    call<{ MessageId: string }>(instance, "sns", "Publish", {
      TopicArn: arn,
      Message: message.body,
      ...(message.subject ? { Subject: message.subject } : {}),
      ...(message.attributes && Object.keys(message.attributes).length > 0
        ? {
            MessageAttributes: Object.fromEntries(
              Object.entries(message.attributes).map(([name, value]) => [
                name,
                { DataType: "String", StringValue: value },
              ]),
            ),
          }
        : {}),
      ...(message.groupId ? { MessageGroupId: message.groupId } : {}),
      ...(message.deduplicationId ? { MessageDeduplicationId: message.deduplicationId } : {}),
    }),
}

// --- KMS ---

/** The key specs the create-key dialog offers, and the usages AWS allows for each. */
export const keyUsagesBySpec = {
  SYMMETRIC_DEFAULT: ["ENCRYPT_DECRYPT"],
  RSA_2048: ["ENCRYPT_DECRYPT", "SIGN_VERIFY"],
  ECC_NIST_P256: ["SIGN_VERIFY"],
  HMAC_256: ["GENERATE_VERIFY_MAC"],
} as const

export type KeySpec = keyof typeof keyUsagesBySpec

export type KeyUsage = "ENCRYPT_DECRYPT" | "SIGN_VERIFY" | "GENERATE_VERIFY_MAC"

/** A key, as the list shows it. */
export type KmsKey = {
  id: string
  arn: string
  /** Alias names, such as alias/app; empty when the key has none. */
  aliases: string[]
  description?: string
  spec: string
  usage: string
  /** Enabled, Disabled, PendingDeletion, PendingImport, Unavailable, … */
  state: string
  /** Whether AWS manages the key (such as aws/secretsmanager), so it can't be changed. */
  awsManaged: boolean
  created?: string
}

/** A key's details, from DescribeKey. */
export type KmsKeyDetails = Omit<KmsKey, "aliases"> & {
  origin: string
  /** When the key is deleted; set while it's pending deletion. */
  deletionDate?: string
  encryptionAlgorithms: string[]
  signingAlgorithms: string[]
  macAlgorithms: string[]
}

/** An alias, which names one key. */
export type KmsAlias = { name: string; arn: string; keyId?: string }

/** Decrypted plaintext: as text when it's valid UTF-8, and always as base64. */
export type Plaintext = { text?: string; base64: string }

// The parts of KMS's outputs the UI reads, as the engine encodes them: member
// names as keys, timestamps as ISO strings, blobs as base64.
type KeyMetadata = {
  KeyId: string
  Arn: string
  Description: string | null
  KeySpec: string | null
  KeyUsage: string | null
  KeyState: string | null
  KeyManager: string | null
  CreationDate: string | null
  Origin: string | null
  DeletionDate: string | null
  EncryptionAlgorithms: string[] | null
  SigningAlgorithms: string[] | null
  MacAlgorithms: string[] | null
}
type ListKeysOutput = {
  Keys: { KeyId: string; KeyArn: string }[] | null
  NextMarker: string | null
  Truncated: boolean | null
}
type ListAliasesOutput = {
  Aliases: { AliasName: string; AliasArn: string; TargetKeyId: string | null }[] | null
  NextMarker: string | null
  Truncated: boolean | null
}

/** Text as base64 of its UTF-8 bytes, the way the engine takes a blob. */
function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** A base64 blob as UTF-8 text, or undefined when its bytes aren't valid UTF-8. */
function base64ToText(base64: string): string | undefined {
  const binary = atob(base64)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

/** Whether an error is the instance answering with this error code. */
function hasCode(err: unknown, code: string): boolean {
  return err instanceof EngineError && err.code === code
}

/** A key's details, from DescribeKey's metadata. */
function toKeyDetails(metadata: KeyMetadata): KmsKeyDetails {
  return {
    id: metadata.KeyId,
    arn: metadata.Arn,
    description: metadata.Description || undefined,
    spec: metadata.KeySpec ?? "",
    usage: metadata.KeyUsage ?? "",
    state: metadata.KeyState ?? "",
    awsManaged: metadata.KeyManager === "AWS",
    created: metadata.CreationDate ?? undefined,
    origin: metadata.Origin ?? "",
    deletionDate: metadata.DeletionDate ?? undefined,
    encryptionAlgorithms: metadata.EncryptionAlgorithms ?? [],
    signingAlgorithms: metadata.SigningAlgorithms ?? [],
    macAlgorithms: metadata.MacAlgorithms ?? [],
  }
}

/** Every alias, or only one key's, following the list's pages. */
async function listAllAliases(instance: string, key?: string): Promise<KmsAlias[]> {
  const aliases: KmsAlias[] = []
  let marker: string | undefined
  do {
    const output: ListAliasesOutput = await call(instance, "kms", "ListAliases", {
      ...(key ? { KeyId: key } : {}),
      ...(marker ? { Marker: marker } : {}),
    })
    for (const a of output.Aliases ?? []) {
      aliases.push({ name: a.AliasName, arn: a.AliasArn, keyId: a.TargetKeyId ?? undefined })
    }
    marker = output.Truncated ? (output.NextMarker ?? undefined) : undefined
  } while (marker)
  return aliases.sort((a, b) => a.name.localeCompare(b.name))
}

export const kms = {
  /** Every key with its details and aliases, by alias (or ID when it has none). */
  listKeys: async (instance: string): Promise<KmsKey[]> => {
    const ids: string[] = []
    let marker: string | undefined
    do {
      const output: ListKeysOutput = await call(instance, "kms", "ListKeys", {
        ...(marker ? { Marker: marker } : {}),
      })
      for (const k of output.Keys ?? []) ids.push(k.KeyId)
      marker = output.Truncated ? (output.NextMarker ?? undefined) : undefined
    } while (marker)
    const details = await Promise.all(ids.map((id) => kms.describeKey(instance, id)))
    const aliases = await listAllAliases(instance)
    const keys = details.map((d) => ({
      ...d,
      aliases: aliases.filter((a) => a.keyId === d.id).map((a) => a.name),
    }))
    const label = (k: KmsKey) => k.aliases[0] ?? k.id
    return keys.sort((a, b) => label(a).localeCompare(label(b)))
  },

  /** A key's details; the key is its ID, ARN or alias name. */
  describeKey: async (instance: string, key: string): Promise<KmsKeyDetails> => {
    const output = await call<{ KeyMetadata: KeyMetadata }>(instance, "kms", "DescribeKey", {
      KeyId: key,
    })
    return toKeyDetails(output.KeyMetadata)
  },

  /** One key's aliases. */
  listAliases: (instance: string, key: string) => listAllAliases(instance, key),

  /** Creates a key and returns its ID. */
  createKey: async (
    instance: string,
    key: { description?: string; spec: KeySpec; usage: KeyUsage },
  ): Promise<string> => {
    const output = await call<{ KeyMetadata: KeyMetadata }>(instance, "kms", "CreateKey", {
      KeySpec: key.spec,
      KeyUsage: key.usage,
      ...(key.description ? { Description: key.description } : {}),
    })
    return output.KeyMetadata.KeyId
  },

  /** Names a key; the name gets the alias/ prefix AWS requires when it lacks one. */
  createAlias: (instance: string, key: string, alias: string) =>
    call(instance, "kms", "CreateAlias", {
      AliasName: alias.startsWith("alias/") ? alias : `alias/${alias}`,
      TargetKeyId: key,
    }),

  deleteAlias: (instance: string, alias: string) =>
    call(instance, "kms", "DeleteAlias", { AliasName: alias }),

  enableKey: (instance: string, key: string) => call(instance, "kms", "EnableKey", { KeyId: key }),

  disableKey: (instance: string, key: string) =>
    call(instance, "kms", "DisableKey", { KeyId: key }),

  /** Schedules a key's deletion after a waiting period of 7 to 30 days. */
  scheduleDeletion: (instance: string, key: string, days: number) =>
    call(instance, "kms", "ScheduleKeyDeletion", { KeyId: key, PendingWindowInDays: days }),

  /** Cancels a scheduled deletion. AWS leaves the key disabled afterwards. */
  cancelDeletion: (instance: string, key: string) =>
    call(instance, "kms", "CancelKeyDeletion", { KeyId: key }),

  /** Encrypts text and returns the ciphertext as base64. No algorithm means the default. */
  encrypt: async (
    instance: string,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await call<{ CiphertextBlob: string }>(instance, "kms", "Encrypt", {
      KeyId: key,
      Plaintext: textToBase64(text),
      ...(algorithm ? { EncryptionAlgorithm: algorithm } : {}),
    })
    return output.CiphertextBlob
  },

  /** Decrypts base64 ciphertext made with this key. No algorithm means the default. */
  decrypt: async (
    instance: string,
    key: string,
    ciphertext: string,
    algorithm: string,
  ): Promise<Plaintext> => {
    const output = await call<{ Plaintext: string }>(instance, "kms", "Decrypt", {
      KeyId: key,
      CiphertextBlob: ciphertext.trim(),
      ...(algorithm ? { EncryptionAlgorithm: algorithm } : {}),
    })
    return { text: base64ToText(output.Plaintext), base64: output.Plaintext }
  },

  /** Signs text and returns the signature as base64. */
  sign: async (instance: string, key: string, text: string, algorithm: string): Promise<string> => {
    const output = await call<{ Signature: string }>(instance, "kms", "Sign", {
      KeyId: key,
      Message: textToBase64(text),
      MessageType: "RAW",
      SigningAlgorithm: algorithm,
    })
    return output.Signature
  },

  /** Whether a base64 signature matches the text. */
  verify: async (
    instance: string,
    key: string,
    check: { text: string; signature: string; algorithm: string },
  ): Promise<boolean> => {
    try {
      const output = await call<{ SignatureValid: boolean }>(instance, "kms", "Verify", {
        KeyId: key,
        Message: textToBase64(check.text),
        MessageType: "RAW",
        Signature: check.signature.trim(),
        SigningAlgorithm: check.algorithm,
      })
      return output.SignatureValid
    } catch (err) {
      // AWS answers a signature that doesn't match with this error, not with false.
      if (hasCode(err, "KMSInvalidSignatureException")) return false
      throw err
    }
  },

  /** Computes text's HMAC and returns it as base64. */
  generateMac: async (
    instance: string,
    key: string,
    text: string,
    algorithm: string,
  ): Promise<string> => {
    const output = await call<{ Mac: string }>(instance, "kms", "GenerateMac", {
      KeyId: key,
      Message: textToBase64(text),
      MacAlgorithm: algorithm,
    })
    return output.Mac
  },

  /** Whether a base64 HMAC matches the text. */
  verifyMac: async (
    instance: string,
    key: string,
    check: { text: string; mac: string; algorithm: string },
  ): Promise<boolean> => {
    try {
      const output = await call<{ MacValid: boolean }>(instance, "kms", "VerifyMac", {
        KeyId: key,
        Message: textToBase64(check.text),
        Mac: check.mac.trim(),
        MacAlgorithm: check.algorithm,
      })
      return output.MacValid
    } catch (err) {
      // AWS answers a MAC that doesn't match with this error, not with false.
      if (hasCode(err, "KMSInvalidMacException")) return false
      throw err
    }
  },
}

// --- EventBridge ---

/** An event bus: every account has "default"; others are custom. */
export type EventBus = { name: string; arn: string; description: string }

/** The bus every account has, which can't be deleted. */
export const defaultEventBus = "default"

/** A rule on a bus: it matches events by a pattern, or fires on a schedule (default bus only). */
export type Rule = {
  name: string
  arn: string
  description: string
  enabled: boolean
  eventPattern?: string
  scheduleExpression?: string
}

/** One of a rule's targets (EventBridge's term): where matching events go. */
export type RuleTarget = { id: string; arn: string }

/** One event's outcome in PutEvents: its ID, or why it wasn't accepted. */
export type PutEventsEntry = { eventId?: string; errorCode?: string; errorMessage?: string }

// The parts of EventBridge's outputs the UI reads, as the engine encodes them.
type ListEventBusesOutput = {
  EventBuses: { Name: string; Arn: string; Description: string | null }[] | null
  NextToken: string | null
}
type ListRulesOutput = {
  Rules:
    | {
        Name: string
        Arn: string
        Description: string | null
        State: string | null
        EventPattern: string | null
        ScheduleExpression: string | null
      }[]
    | null
  NextToken: string | null
}
type ListTargetsByRuleOutput = {
  Targets: { Id: string; Arn: string }[] | null
  NextToken: string | null
}
type PutTargetsOutput = {
  FailedEntryCount: number | null
  FailedEntries: { ErrorCode: string | null; ErrorMessage: string | null }[] | null
}
type PutEventsOutput = {
  FailedEntryCount: number | null
  Entries:
    | { EventId: string | null; ErrorCode: string | null; ErrorMessage: string | null }[]
    | null
}

/**
 * A target ID from the resource's name, the last part of its ARN. IDs allow
 * only letters, numbers, dots, hyphens and underscores, up to 64 characters.
 */
export function targetId(arn: string): string {
  const name = arn.slice(Math.max(arn.lastIndexOf(":"), arn.lastIndexOf("/")) + 1)
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 64)
  return safe || "target"
}

export const eventBridge = {
  listEventBuses: async (instance: string): Promise<EventBus[]> => {
    const buses: EventBus[] = []
    let token: string | undefined
    do {
      const output: ListEventBusesOutput = await call(instance, "eventbridge", "ListEventBuses", {
        ...(token ? { NextToken: token } : {}),
      })
      for (const b of output.EventBuses ?? []) {
        buses.push({ name: b.Name, arn: b.Arn, description: b.Description ?? "" })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return buses.sort((a, b) => a.name.localeCompare(b.name))
  },

  createEventBus: (instance: string, bus: { name: string; description: string }) =>
    call<{ EventBusArn: string }>(instance, "eventbridge", "CreateEventBus", {
      Name: bus.name,
      ...(bus.description ? { Description: bus.description } : {}),
    }),

  /** Deletes a custom bus. The AWS Emulator refuses while the bus still has rules. */
  deleteEventBus: (instance: string, name: string) =>
    call(instance, "eventbridge", "DeleteEventBus", { Name: name }),

  listRules: async (instance: string, bus: string): Promise<Rule[]> => {
    const rules: Rule[] = []
    let token: string | undefined
    do {
      const output: ListRulesOutput = await call(instance, "eventbridge", "ListRules", {
        EventBusName: bus,
        ...(token ? { NextToken: token } : {}),
      })
      for (const r of output.Rules ?? []) {
        rules.push({
          name: r.Name,
          arn: r.Arn,
          description: r.Description ?? "",
          enabled: r.State === "ENABLED",
          eventPattern: r.EventPattern ?? undefined,
          scheduleExpression: r.ScheduleExpression ?? undefined,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return rules.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an enabled rule with an event pattern or, on the default bus only, a schedule. */
  putRule: (
    instance: string,
    bus: string,
    rule: { name: string; description: string; eventPattern?: string; scheduleExpression?: string },
  ) =>
    call<{ RuleArn: string }>(instance, "eventbridge", "PutRule", {
      Name: rule.name,
      EventBusName: bus,
      State: "ENABLED",
      ...(rule.description ? { Description: rule.description } : {}),
      ...(rule.eventPattern ? { EventPattern: rule.eventPattern } : {}),
      ...(rule.scheduleExpression ? { ScheduleExpression: rule.scheduleExpression } : {}),
    }),

  enableRule: (instance: string, bus: string, name: string) =>
    call(instance, "eventbridge", "EnableRule", { Name: name, EventBusName: bus }),

  disableRule: (instance: string, bus: string, name: string) =>
    call(instance, "eventbridge", "DisableRule", { Name: name, EventBusName: bus }),

  /** Deletes a rule; EventBridge refuses while it still has targets. */
  deleteRule: (instance: string, bus: string, name: string) =>
    call(instance, "eventbridge", "DeleteRule", { Name: name, EventBusName: bus }),

  listTargets: async (instance: string, bus: string, rule: string): Promise<RuleTarget[]> => {
    const targets: RuleTarget[] = []
    let token: string | undefined
    do {
      const output: ListTargetsByRuleOutput = await call(
        instance,
        "eventbridge",
        "ListTargetsByRule",
        { Rule: rule, EventBusName: bus, ...(token ? { NextToken: token } : {}) },
      )
      for (const t of output.Targets ?? []) targets.push({ id: t.Id, arn: t.Arn })
      token = output.NextToken ?? undefined
    } while (token)
    return targets
  },

  /**
   * Adds one target to a rule. A target with the same ID is replaced.
   * PutTargets reports a refused target in its output, not as an error, so
   * this throws it.
   */
  putTarget: async (instance: string, bus: string, rule: string, target: RuleTarget) => {
    const output = await call<PutTargetsOutput>(instance, "eventbridge", "PutTargets", {
      Rule: rule,
      EventBusName: bus,
      Targets: [{ Id: target.id, Arn: target.arn }],
    })
    const failed = output.FailedEntries?.[0]
    if (failed) {
      throw new Error(failed.ErrorMessage ?? failed.ErrorCode ?? "The target was refused")
    }
  },

  /** Removes targets by ID; like PutTargets, it reports a refused one in its output. */
  removeTargets: async (instance: string, bus: string, rule: string, ids: string[]) => {
    const output = await call<PutTargetsOutput>(instance, "eventbridge", "RemoveTargets", {
      Rule: rule,
      EventBusName: bus,
      Ids: ids,
    })
    const failed = output.FailedEntries?.[0]
    if (failed) {
      throw new Error(failed.ErrorMessage ?? failed.ErrorCode ?? "A target wasn't removed")
    }
  },

  /**
   * Adds a statement to a queue's policy that lets a rule send to it, as the
   * AWS console does when it adds a queue target. Without it EventBridge drops
   * the rule's events for the queue. The statement's Sid names the rule, so it
   * is added only once; the policy's other statements are kept.
   */
  allowRuleToSendToQueue: async (
    instance: string,
    ruleArn: string,
    queue: { url: string; arn: string },
  ) => {
    const output = await call<QueueAttributesOutput>(instance, "sqs", "GetQueueAttributes", {
      QueueUrl: queue.url,
      AttributeNames: ["Policy"],
    })
    const current = output.Attributes?.Policy
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const sid = `rule-target-${ruleArn}`
    if (statements.some((s) => s.Sid === sid)) {
      return
    }
    statements.push({
      Sid: sid,
      Effect: "Allow",
      Principal: { Service: "events.amazonaws.com" },
      Action: "sqs:SendMessage",
      Resource: queue.arn,
      Condition: { ArnEquals: { "aws:SourceArn": ruleArn } },
    })
    await call(instance, "sqs", "SetQueueAttributes", {
      QueueUrl: queue.url,
      Attributes: { Policy: JSON.stringify({ ...policy, Statement: statements }) },
    })
  },

  /**
   * Adds a statement to a topic's policy that lets a rule publish to it, as
   * the AWS console does when it adds a topic target. Without it EventBridge
   * drops the rule's events for the topic. Added once per rule, like the
   * queue's statement.
   */
  allowRuleToPublishToTopic: async (instance: string, ruleArn: string, topicArn: string) => {
    const output = await call<TopicAttributesOutput>(instance, "sns", "GetTopicAttributes", {
      TopicArn: topicArn,
    })
    const current = output.Attributes?.Policy
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const sid = `rule-target-${ruleArn}`
    if (statements.some((s) => s.Sid === sid)) {
      return
    }
    statements.push({
      Sid: sid,
      Effect: "Allow",
      Principal: { Service: "events.amazonaws.com" },
      Action: "sns:Publish",
      Resource: topicArn,
      Condition: { ArnEquals: { "aws:SourceArn": ruleArn } },
    })
    await call(instance, "sns", "SetTopicAttributes", {
      TopicArn: topicArn,
      AttributeName: "Policy",
      AttributeValue: JSON.stringify({ ...policy, Statement: statements }),
    })
  },

  /**
   * Puts one event on a bus. EventBridge reports a refused event in the
   * output (FailedEntryCount and the entry's error), not as an error.
   */
  putEvent: async (
    instance: string,
    bus: string,
    event: { source: string; detailType: string; detail: string },
  ): Promise<{ failedCount: number; entries: PutEventsEntry[] }> => {
    const output = await call<PutEventsOutput>(instance, "eventbridge", "PutEvents", {
      Entries: [
        {
          EventBusName: bus,
          Source: event.source,
          DetailType: event.detailType,
          Detail: event.detail,
        },
      ],
    })
    return {
      failedCount: output.FailedEntryCount ?? 0,
      entries: (output.Entries ?? []).map((e) => ({
        eventId: e.EventId ?? undefined,
        errorCode: e.ErrorCode ?? undefined,
        errorMessage: e.ErrorMessage ?? undefined,
      })),
    }
  },
}

// --- CloudWatch Logs ---

/** The retention periods CloudWatch Logs accepts, in days. */
export const retentionDays = [
  1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288,
  3653,
] as const

/** A log group. Times are milliseconds since the epoch, as CloudWatch Logs gives them. */
export type LogGroup = {
  name: string
  arn: string
  /** Days its events are kept; undefined means they never expire. */
  retentionDays?: number
  storedBytes: number
  created: number
}

export type LogStream = {
  name: string
  created: number
  /** When its newest event happened; undefined while it has none. */
  lastEvent?: number
}

/** One event of a log stream. */
export type LogEvent = { timestamp: number; ingested: number; message: string }

/** One page of a stream's events, oldest first, with the tokens to read on either side. */
export type LogEventPage = {
  events: LogEvent[]
  /** Reads the events before this page. */
  backwardToken: string
  /** Reads the events after this page, including ones not written yet. */
  forwardToken: string
}

/** One event found by a search across a group's streams. */
export type FoundLogEvent = LogEvent & { id: string; stream: string }

/** One page of a search's results. */
export type FoundLogEventPage = { events: FoundLogEvent[]; nextToken?: string }

// The parts of CloudWatch Logs' outputs the UI reads, as the engine encodes them.
type DescribeLogGroupsOutput = {
  LogGroups:
    | {
        LogGroupName: string
        Arn: string | null
        LogGroupArn: string | null
        RetentionInDays: number | null
        StoredBytes: number | null
        CreationTime: number | null
      }[]
    | null
  NextToken: string | null
}
type DescribeLogStreamsOutput = {
  LogStreams:
    | { LogStreamName: string; CreationTime: number | null; LastEventTimestamp: number | null }[]
    | null
  NextToken: string | null
}
type OutputLogEvent = { Timestamp: number | null; IngestionTime: number | null; Message: string }
type GetLogEventsOutput = {
  Events: OutputLogEvent[] | null
  NextBackwardToken: string
  NextForwardToken: string
}
type FilterLogEventsOutput = {
  Events: (OutputLogEvent & { EventId: string; LogStreamName: string })[] | null
  NextToken: string | null
}

function toLogEvent(e: OutputLogEvent): LogEvent {
  return { timestamp: e.Timestamp ?? 0, ingested: e.IngestionTime ?? 0, message: e.Message }
}

export const logs = {
  /** Every log group whose name begins with prefix ("" for all), sorted by name. */
  listLogGroups: async (instance: string, prefix: string): Promise<LogGroup[]> => {
    const groups: LogGroup[] = []
    let token: string | undefined
    do {
      const output: DescribeLogGroupsOutput = await call(
        instance,
        "cloudwatchlogs",
        "DescribeLogGroups",
        {
          ...(prefix ? { LogGroupNamePrefix: prefix } : {}),
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const g of output.LogGroups ?? []) {
        groups.push({
          name: g.LogGroupName,
          // Arn ends in ":*"; LogGroupArn is the group's own ARN.
          arn: g.LogGroupArn ?? g.Arn ?? "",
          retentionDays: g.RetentionInDays ?? undefined,
          storedBytes: g.StoredBytes ?? 0,
          created: g.CreationTime ?? 0,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One log group, by name. DescribeLogGroups finds it by prefix, so pick the exact name. */
  getLogGroup: async (instance: string, name: string): Promise<LogGroup> => {
    const groups = await logs.listLogGroups(instance, name)
    const group = groups.find((g) => g.name === name)
    if (!group) {
      throw new Error(`Log group ${name} doesn't exist`)
    }
    return group
  },

  /** Creates a log group, then sets its retention when one is given. */
  createLogGroup: async (instance: string, name: string, retention?: number) => {
    await call(instance, "cloudwatchlogs", "CreateLogGroup", { LogGroupName: name })
    if (retention) {
      await logs.setRetention(instance, name, retention)
    }
  },

  deleteLogGroup: (instance: string, name: string) =>
    call(instance, "cloudwatchlogs", "DeleteLogGroup", { LogGroupName: name }),

  /** Keeps a group's events for days; undefined keeps them forever. */
  setRetention: (instance: string, group: string, days: number | undefined) =>
    days
      ? call(instance, "cloudwatchlogs", "PutRetentionPolicy", {
          LogGroupName: group,
          RetentionInDays: days,
        })
      : call(instance, "cloudwatchlogs", "DeleteRetentionPolicy", { LogGroupName: group }),

  /** Every stream of a group, the one with the newest event first. */
  listLogStreams: async (instance: string, group: string): Promise<LogStream[]> => {
    const streams: LogStream[] = []
    let token: string | undefined
    do {
      const output: DescribeLogStreamsOutput = await call(
        instance,
        "cloudwatchlogs",
        "DescribeLogStreams",
        {
          LogGroupName: group,
          OrderBy: "LastEventTime",
          Descending: true,
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const s of output.LogStreams ?? []) {
        streams.push({
          name: s.LogStreamName,
          created: s.CreationTime ?? 0,
          lastEvent: s.LastEventTimestamp ?? undefined,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return streams
  },

  deleteLogStream: (instance: string, group: string, stream: string) =>
    call(instance, "cloudwatchlogs", "DeleteLogStream", {
      LogGroupName: group,
      LogStreamName: stream,
    }),

  /**
   * One page of a stream's events. With no token, the newest page; with a
   * token from an earlier page, the events before or after it.
   */
  getLogEvents: async (
    instance: string,
    group: string,
    stream: string,
    token?: string,
  ): Promise<LogEventPage> => {
    const output = await call<GetLogEventsOutput>(instance, "cloudwatchlogs", "GetLogEvents", {
      LogGroupName: group,
      LogStreamName: stream,
      StartFromHead: false,
      Limit: 100,
      ...(token ? { NextToken: token } : {}),
    })
    return {
      events: (output.Events ?? []).map(toLogEvent),
      backwardToken: output.NextBackwardToken,
      forwardToken: output.NextForwardToken,
    }
  },

  /**
   * One page of the events across a group's streams that match pattern ("" for
   * all), from startTime on (undefined for all time).
   */
  filterLogEvents: async (
    instance: string,
    group: string,
    search: { pattern: string; startTime?: number },
    token?: string,
  ): Promise<FoundLogEventPage> => {
    const output = await call<FilterLogEventsOutput>(
      instance,
      "cloudwatchlogs",
      "FilterLogEvents",
      {
        LogGroupName: group,
        Limit: 100,
        ...(search.pattern ? { FilterPattern: search.pattern } : {}),
        ...(search.startTime ? { StartTime: search.startTime } : {}),
        ...(token ? { NextToken: token } : {}),
      },
    )
    return {
      events: (output.Events ?? []).map((e) => ({
        ...toLogEvent(e),
        id: e.EventId,
        stream: e.LogStreamName,
      })),
      nextToken: output.NextToken ?? undefined,
    }
  },

  /** Writes one event, timestamped now, creating the stream first when it's new. */
  writeLogEvent: async (
    instance: string,
    group: string,
    event: { stream: string; newStream: boolean; message: string },
  ) => {
    if (event.newStream) {
      await call(instance, "cloudwatchlogs", "CreateLogStream", {
        LogGroupName: group,
        LogStreamName: event.stream,
      })
    }
    await call(instance, "cloudwatchlogs", "PutLogEvents", {
      LogGroupName: group,
      LogStreamName: event.stream,
      LogEvents: [{ Timestamp: Date.now(), Message: event.message }],
    })
  },
}

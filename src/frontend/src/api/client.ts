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

// --- Route 53 ---

/** The prefix Route 53 puts before a hosted zone's ID; the app's routes use the bare ID. */
const hostedZonePrefix = "/hostedzone/"

/** The record types the record form offers. */
export const recordTypes = ["A", "AAAA", "CNAME", "TXT", "MX", "NS", "SRV", "CAA", "PTR"] as const

export type RecordType = (typeof recordTypes)[number]

/** A hosted zone as the list shows it. Its name ends with a dot, as Route 53 writes it. */
export type HostedZone = {
  id: string
  name: string
  comment: string
  private: boolean
  recordCount: number
}

/** One hosted zone, with the name servers of its delegation set. */
export type HostedZoneDetails = HostedZone & {
  nameServers: string[]
}

/** An alias record's target: another AWS resource, or a record in the same zone. */
export type AliasTarget = {
  dnsName: string
  hostedZoneId: string
  evaluateTargetHealth: boolean
}

/**
 * One record (a resource record set). raw is the record as Route 53 returned
 * it, without its empty members, since a DELETE has to repeat it exactly.
 */
export type ResourceRecord = {
  name: string
  type: string
  ttl?: number
  values: string[]
  alias?: AliasTarget
  /** Set on records with a routing policy (weighted, failover, …). */
  setIdentifier?: string
  raw: Record<string, unknown>
}

/** What the record form writes. */
export type RecordInput = {
  name: string
  type: RecordType
  ttl: number
  values: string[]
}

/** What Route 53's DNS answered for a name and type. */
export type DnsAnswer = {
  nameserver: string
  protocol: string
  recordData: string[]
  responseCode: string
}

// The parts of Route 53's outputs the UI reads, as the engine encodes them.
type HostedZoneJson = {
  Id: string
  Name: string
  Config: { Comment: string | null; PrivateZone: boolean } | null
  ResourceRecordSetCount: number | null
}
type ListHostedZonesOutput = {
  HostedZones: HostedZoneJson[] | null
  IsTruncated: boolean
  NextMarker: string | null
}
type GetHostedZoneOutput = {
  HostedZone: HostedZoneJson
  DelegationSet: { NameServers: string[] | null } | null
}
type ResourceRecordSetJson = {
  Name: string
  Type: string
  TTL: number | null
  ResourceRecords: { Value: string }[] | null
  AliasTarget: { DNSName: string; HostedZoneId: string; EvaluateTargetHealth: boolean } | null
  SetIdentifier: string | null
}
type ListResourceRecordSetsOutput = {
  ResourceRecordSets: ResourceRecordSetJson[] | null
  IsTruncated: boolean
  NextRecordName: string | null
  NextRecordType: string | null
  NextRecordIdentifier: string | null
}
type TestDnsAnswerOutput = {
  Nameserver: string
  Protocol: string
  RecordData: string[] | null
  ResponseCode: string
}

/** A hosted zone's ID without the /hostedzone/ prefix, as the app's routes use it. */
export function bareZoneId(id: string): string {
  return id.startsWith(hostedZonePrefix) ? id.slice(hostedZonePrefix.length) : id
}

/** A DNS name as people write it: Route 53 escapes some characters, such as * as \052. */
export function decodeDnsName(name: string): string {
  return name.replace(/\\(\d{3})/g, (_, octal: string) =>
    String.fromCharCode(Number.parseInt(octal, 8)),
  )
}

/** A name with its trailing dot, as Route 53 writes names. */
function withDot(name: string): string {
  return name.endsWith(".") ? name : `${name}.`
}

/**
 * The full name for what someone typed in a zone: "www" is www.<zone>, an empty
 * name or "@" is the zone's apex, and a name already ending in the zone stays as it is.
 */
export function absoluteRecordName(typed: string, zoneName: string): string {
  const zone = withDot(zoneName)
  const name = withDot(typed.trim())
  if (name === "." || name === "@.") return zone
  if (name === zone || name.endsWith(`.${zone}`)) return name
  return `${name}${zone}`
}

/** A TXT value in quotes, as Route 53 requires; a value already quoted is left alone. */
export function quoteTxtValue(value: string): string {
  if (value.startsWith('"')) return value
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
  return `"${escaped}"`
}

/** Whether a record is the zone's own SOA or NS at its apex, which Route 53 keeps. */
export function isApexDefault(record: ResourceRecord, zoneName: string): boolean {
  const apex = record.name === withDot(zoneName)
  return apex && (record.type === "SOA" || record.type === "NS")
}

/** The members of an object that hold a value: no nulls and no empty strings. */
function withoutEmpty(json: object): Record<string, unknown> {
  const kept: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(json)) {
    if (value === null || value === "") continue
    kept[key] = value
  }
  return kept
}

function toHostedZone(z: HostedZoneJson): HostedZone {
  return {
    id: bareZoneId(z.Id),
    name: z.Name,
    comment: z.Config?.Comment ?? "",
    private: z.Config?.PrivateZone ?? false,
    recordCount: z.ResourceRecordSetCount ?? 0,
  }
}

function toResourceRecord(r: ResourceRecordSetJson): ResourceRecord {
  const alias = r.AliasTarget
  return {
    name: r.Name,
    type: r.Type,
    ttl: r.TTL ?? undefined,
    values: (r.ResourceRecords ?? []).map((v) => v.Value),
    alias: alias
      ? {
          dnsName: alias.DNSName,
          hostedZoneId: alias.HostedZoneId,
          evaluateTargetHealth: alias.EvaluateTargetHealth,
        }
      : undefined,
    setIdentifier: r.SetIdentifier ?? undefined,
    raw: withoutEmpty(r),
  }
}

/** Applies one batch of changes to a zone's records; all of them apply, or none. */
function changeRecords(
  instance: string,
  zone: string,
  changes: { Action: "UPSERT" | "DELETE"; ResourceRecordSet: object }[],
) {
  return call(instance, "route53", "ChangeResourceRecordSets", {
    HostedZoneId: zone,
    ChangeBatch: { Changes: changes },
  })
}

/** Every record in a zone, in Route 53's order. */
async function listAllRecords(instance: string, zone: string): Promise<ResourceRecord[]> {
  const records: ResourceRecord[] = []
  let next: { name: string; type: string; identifier: string | null } | undefined
  do {
    const output: ListResourceRecordSetsOutput = await call(
      instance,
      "route53",
      "ListResourceRecordSets",
      {
        HostedZoneId: zone,
        ...(next ? { StartRecordName: next.name, StartRecordType: next.type } : {}),
        ...(next?.identifier ? { StartRecordIdentifier: next.identifier } : {}),
      },
    )
    for (const r of output.ResourceRecordSets ?? []) {
      records.push(toResourceRecord(r))
    }
    next = undefined
    if (output.IsTruncated && output.NextRecordName && output.NextRecordType) {
      next = {
        name: output.NextRecordName,
        type: output.NextRecordType,
        identifier: output.NextRecordIdentifier,
      }
    }
  } while (next)
  return records
}

export const route53 = {
  /** Every hosted zone, sorted by name. */
  listHostedZones: async (instance: string): Promise<HostedZone[]> => {
    const zones: HostedZone[] = []
    let marker: string | undefined
    do {
      const output: ListHostedZonesOutput = await call(instance, "route53", "ListHostedZones", {
        ...(marker ? { Marker: marker } : {}),
      })
      for (const z of output.HostedZones ?? []) {
        zones.push(toHostedZone(z))
      }
      marker = output.IsTruncated ? (output.NextMarker ?? undefined) : undefined
    } while (marker)
    return zones.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One hosted zone, by its bare ID, with its name servers. */
  getHostedZone: async (instance: string, zone: string): Promise<HostedZoneDetails> => {
    const output = await call<GetHostedZoneOutput>(instance, "route53", "GetHostedZone", {
      Id: zone,
    })
    return {
      ...toHostedZone(output.HostedZone),
      nameServers: output.DelegationSet?.NameServers ?? [],
    }
  },

  /** Creates a public hosted zone and returns its bare ID. */
  createHostedZone: async (
    instance: string,
    zone: { name: string; comment?: string },
  ): Promise<string> => {
    const output = await call<{ HostedZone: HostedZoneJson }>(
      instance,
      "route53",
      "CreateHostedZone",
      {
        Name: zone.name,
        // Route 53 uses it to refuse a repeated request; each create here is a new one.
        CallerReference: crypto.randomUUID(),
        HostedZoneConfig: {
          PrivateZone: false,
          ...(zone.comment ? { Comment: zone.comment } : {}),
        },
      },
    )
    return bareZoneId(output.HostedZone.Id)
  },

  /**
   * Deletes a hosted zone. Route 53 refuses while it holds records other than
   * its apex SOA and NS; with deleteRecords, those are deleted first, in one batch.
   */
  deleteHostedZone: async (instance: string, zone: string, deleteRecords: boolean) => {
    if (deleteRecords) {
      const details = await route53.getHostedZone(instance, zone)
      const records = await listAllRecords(instance, zone)
      const removable = records.filter((r) => !isApexDefault(r, details.name))
      if (removable.length > 0) {
        const changes = removable.map((r) => ({
          Action: "DELETE" as const,
          ResourceRecordSet: r.raw,
        }))
        await changeRecords(instance, zone, changes)
      }
    }
    await call(instance, "route53", "DeleteHostedZone", { Id: zone })
  },

  /** Every record in a zone. */
  listRecords: (instance: string, zone: string) => listAllRecords(instance, zone),

  /** Creates a record, or replaces the one with the same name and type. */
  upsertRecord: (instance: string, zone: string, record: RecordInput) =>
    changeRecords(instance, zone, [
      {
        Action: "UPSERT",
        ResourceRecordSet: {
          Name: record.name,
          Type: record.type,
          TTL: record.ttl,
          ResourceRecords: record.values.map((value) => ({ Value: value })),
        },
      },
    ]),

  /** Deletes a record; Route 53 needs it exactly as it is, values and TTL included. */
  deleteRecord: (instance: string, zone: string, record: ResourceRecord) =>
    changeRecords(instance, zone, [{ Action: "DELETE", ResourceRecordSet: record.raw }]),

  /** Asks Route 53's DNS for a name and type in a zone, as a resolver would. */
  testDnsAnswer: async (
    instance: string,
    zone: string,
    query: { name: string; type: RecordType },
  ): Promise<DnsAnswer> => {
    const output = await call<TestDnsAnswerOutput>(instance, "route53", "TestDNSAnswer", {
      HostedZoneId: zone,
      RecordName: query.name,
      RecordType: query.type,
    })
    return {
      nameserver: output.Nameserver,
      protocol: output.Protocol,
      recordData: output.RecordData ?? [],
      responseCode: output.ResponseCode,
    }
  },
}

// --- CloudWatch ---

/** The states an alarm can be in. */
export const alarmStates = ["OK", "ALARM", "INSUFFICIENT_DATA"] as const

export type AlarmState = (typeof alarmStates)[number]

/** One dimension of a metric: a name and a value, such as Host = web-1. */
export type Dimension = { name: string; value: string }

/** A metric: its namespace, its name and its dimensions together identify it. */
export type Metric = { namespace: string; name: string; dimensions: Dimension[] }

/** An alarm. Times are ISO dates. A metric alarm watches one metric; a composite alarm a rule. */
export type Alarm = {
  name: string
  arn: string
  type: "metric" | "composite"
  description: string
  state: string
  reason: string
  /** When its state last changed. */
  stateUpdated: string
  actionsEnabled: boolean
  alarmActions: string[]
  okActions: string[]
  insufficientDataActions: string[]
  /** The metric a metric alarm watches; undefined for metric math and composite alarms. */
  metric?: Metric
  statistic?: string
  period?: number
  comparison?: string
  threshold?: number
  evaluationPeriods?: number
  datapointsToAlarm?: number
  treatMissingData?: string
  /** Whether a metric alarm watches a metric math expression instead of one metric. */
  metricMath: boolean
  /** A composite alarm's rule, such as ALARM("a") OR ALARM("b"). */
  rule?: string
}

/** What a new metric alarm watches, and when it fires. */
export type NewAlarm = {
  name: string
  metric: Metric
  statistic: string
  period: number
  comparison: string
  threshold: number
  evaluationPeriods: number
  treatMissingData: string
  /** Where its notifications go when it enters ALARM, e.g. an SNS topic's ARN. */
  alarmActions: string[]
}

/** One entry of an alarm's history. */
export type AlarmHistoryItem = {
  timestamp: string
  type: string
  summary: string
}

/** One datapoint of a metric, its time in milliseconds since the epoch. */
export type Datapoint = { timestamp: number; value: number }

/** Which datapoints of a metric to read, and how to aggregate them. */
export type MetricDataQuery = {
  metric: Metric
  statistic: string
  /** Seconds per datapoint. */
  period: number
  /** Milliseconds since the epoch. */
  start: number
  end: number
}

/** A datapoint to add to a metric. */
export type NewDatapoint = { metric: Metric; value: number; unit: string }

// The parts of CloudWatch's outputs the UI reads, as the engine encodes them.
type DimensionOutput = { Name: string; Value: string }
type MetricOutput = {
  Namespace: string | null
  MetricName: string | null
  Dimensions: DimensionOutput[] | null
}
type MetricAlarmOutput = {
  AlarmName: string
  AlarmArn: string
  AlarmDescription: string | null
  StateValue: string
  StateReason: string | null
  StateUpdatedTimestamp: string | null
  ActionsEnabled: boolean | null
  AlarmActions: string[] | null
  OKActions: string[] | null
  InsufficientDataActions: string[] | null
  Namespace: string | null
  MetricName: string | null
  Dimensions: DimensionOutput[] | null
  Statistic: string | null
  ExtendedStatistic: string | null
  Period: number | null
  ComparisonOperator: string | null
  Threshold: number | null
  EvaluationPeriods: number | null
  DatapointsToAlarm: number | null
  TreatMissingData: string | null
  Metrics: unknown[] | null
}
type CompositeAlarmOutput = {
  AlarmName: string
  AlarmArn: string
  AlarmDescription: string | null
  StateValue: string
  StateReason: string | null
  StateUpdatedTimestamp: string | null
  ActionsEnabled: boolean | null
  AlarmActions: string[] | null
  OKActions: string[] | null
  InsufficientDataActions: string[] | null
  AlarmRule: string | null
}
type DescribeAlarmsOutput = {
  MetricAlarms: MetricAlarmOutput[] | null
  CompositeAlarms: CompositeAlarmOutput[] | null
  NextToken: string | null
}
type DescribeAlarmHistoryOutput = {
  AlarmHistoryItems: { Timestamp: string; HistoryItemType: string; HistorySummary: string }[] | null
  NextToken: string | null
}
type ListMetricsOutput = { Metrics: MetricOutput[] | null; NextToken: string | null }
type GetMetricDataOutput = {
  MetricDataResults: { Id: string; Timestamps: string[] | null; Values: number[] | null }[] | null
  NextToken: string | null
}

function toDimensions(dimensions: DimensionOutput[] | null): Dimension[] {
  return (dimensions ?? []).map((d) => ({ name: d.Name, value: d.Value }))
}

function fromDimensions(dimensions: Dimension[]): DimensionOutput[] {
  return dimensions.map((d) => ({ Name: d.name, Value: d.value }))
}

/** A metric as CloudWatch's inputs take it. */
function fromMetric(metric: Metric) {
  return {
    Namespace: metric.namespace,
    MetricName: metric.name,
    Dimensions: fromDimensions(metric.dimensions),
  }
}

function toMetricAlarm(a: MetricAlarmOutput): Alarm {
  const metric =
    a.Namespace && a.MetricName
      ? { namespace: a.Namespace, name: a.MetricName, dimensions: toDimensions(a.Dimensions) }
      : undefined
  return {
    name: a.AlarmName,
    arn: a.AlarmArn,
    type: "metric",
    description: a.AlarmDescription ?? "",
    state: a.StateValue,
    reason: a.StateReason ?? "",
    stateUpdated: a.StateUpdatedTimestamp ?? "",
    actionsEnabled: a.ActionsEnabled ?? false,
    alarmActions: a.AlarmActions ?? [],
    okActions: a.OKActions ?? [],
    insufficientDataActions: a.InsufficientDataActions ?? [],
    metric,
    statistic: a.Statistic ?? a.ExtendedStatistic ?? undefined,
    period: a.Period ?? undefined,
    comparison: a.ComparisonOperator ?? undefined,
    threshold: a.Threshold ?? undefined,
    evaluationPeriods: a.EvaluationPeriods ?? undefined,
    datapointsToAlarm: a.DatapointsToAlarm ?? undefined,
    treatMissingData: a.TreatMissingData ?? undefined,
    metricMath: (a.Metrics ?? []).length > 0,
  }
}

function toCompositeAlarm(a: CompositeAlarmOutput): Alarm {
  return {
    name: a.AlarmName,
    arn: a.AlarmArn,
    type: "composite",
    description: a.AlarmDescription ?? "",
    state: a.StateValue,
    reason: a.StateReason ?? "",
    stateUpdated: a.StateUpdatedTimestamp ?? "",
    actionsEnabled: a.ActionsEnabled ?? false,
    alarmActions: a.AlarmActions ?? [],
    okActions: a.OKActions ?? [],
    insufficientDataActions: a.InsufficientDataActions ?? [],
    metricMath: false,
    rule: a.AlarmRule ?? undefined,
  }
}

/** A metric's identity as one string, for keys and comparisons. */
export function metricKey(metric: Metric): string {
  const dimensions = metric.dimensions.map((d) => `${d.name}=${d.value}`).join(",")
  return `${metric.namespace}/${metric.name}/${dimensions}`
}

/** Every alarm named in names (all alarms when undefined), metric and composite, sorted by name. */
async function describeAlarms(instance: string, names?: string[]): Promise<Alarm[]> {
  const alarms: Alarm[] = []
  let token: string | undefined
  do {
    const output: DescribeAlarmsOutput = await call(instance, "cloudwatch", "DescribeAlarms", {
      AlarmTypes: ["MetricAlarm", "CompositeAlarm"],
      ...(names ? { AlarmNames: names } : {}),
      ...(token ? { NextToken: token } : {}),
    })
    for (const a of output.MetricAlarms ?? []) alarms.push(toMetricAlarm(a))
    for (const a of output.CompositeAlarms ?? []) alarms.push(toCompositeAlarm(a))
    token = output.NextToken ?? undefined
  } while (token)
  return alarms.sort((a, b) => a.name.localeCompare(b.name))
}

export const cloudWatch = {
  /** Every alarm, metric and composite, sorted by name. */
  listAlarms: (instance: string): Promise<Alarm[]> => describeAlarms(instance),

  /** One alarm, by name. */
  getAlarm: async (instance: string, name: string): Promise<Alarm> => {
    const alarms = await describeAlarms(instance, [name])
    const alarm = alarms.find((a) => a.name === name)
    if (!alarm) {
      throw new Error(`Alarm ${name} doesn't exist`)
    }
    return alarm
  },

  /** Creates (or replaces) a metric alarm on one metric. */
  putMetricAlarm: (instance: string, alarm: NewAlarm) =>
    call(instance, "cloudwatch", "PutMetricAlarm", {
      AlarmName: alarm.name,
      ...fromMetric(alarm.metric),
      Statistic: alarm.statistic,
      Period: alarm.period,
      ComparisonOperator: alarm.comparison,
      Threshold: alarm.threshold,
      EvaluationPeriods: alarm.evaluationPeriods,
      TreatMissingData: alarm.treatMissingData,
      AlarmActions: alarm.alarmActions,
    }),

  deleteAlarm: (instance: string, name: string) =>
    call(instance, "cloudwatch", "DeleteAlarms", { AlarmNames: [name] }),

  /** Sets an alarm's state until its next evaluation; its actions run as for a real change. */
  setAlarmState: (instance: string, name: string, state: AlarmState, reason: string) =>
    call(instance, "cloudwatch", "SetAlarmState", {
      AlarmName: name,
      StateValue: state,
      StateReason: reason,
    }),

  /** Turns an alarm's actions on or off; it keeps changing state either way. */
  setActionsEnabled: (instance: string, name: string, enabled: boolean) =>
    call(instance, "cloudwatch", enabled ? "EnableAlarmActions" : "DisableAlarmActions", {
      AlarmNames: [name],
    }),

  /** An alarm's history, newest first. */
  alarmHistory: async (instance: string, name: string): Promise<AlarmHistoryItem[]> => {
    const items: AlarmHistoryItem[] = []
    let token: string | undefined
    do {
      const output: DescribeAlarmHistoryOutput = await call(
        instance,
        "cloudwatch",
        "DescribeAlarmHistory",
        {
          AlarmName: name,
          ScanBy: "TimestampDescending",
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const item of output.AlarmHistoryItems ?? []) {
        items.push({
          timestamp: item.Timestamp,
          type: item.HistoryItemType,
          summary: item.HistorySummary,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return items.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
  },

  /** Every metric in a namespace ("" for all), sorted by namespace, name and dimensions. */
  listMetrics: async (instance: string, namespace: string): Promise<Metric[]> => {
    const metrics: Metric[] = []
    let token: string | undefined
    do {
      const output: ListMetricsOutput = await call(instance, "cloudwatch", "ListMetrics", {
        ...(namespace ? { Namespace: namespace } : {}),
        ...(token ? { NextToken: token } : {}),
      })
      for (const m of output.Metrics ?? []) {
        metrics.push({
          namespace: m.Namespace ?? "",
          name: m.MetricName ?? "",
          dimensions: toDimensions(m.Dimensions),
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return metrics.sort((a, b) => metricKey(a).localeCompare(metricKey(b)))
  },

  /** A metric's datapoints over a time range, oldest first. */
  getMetricData: async (instance: string, query: MetricDataQuery): Promise<Datapoint[]> => {
    const points: Datapoint[] = []
    let token: string | undefined
    do {
      const output: GetMetricDataOutput = await call(instance, "cloudwatch", "GetMetricData", {
        StartTime: new Date(query.start).toISOString(),
        EndTime: new Date(query.end).toISOString(),
        ScanBy: "TimestampAscending",
        MetricDataQueries: [
          {
            Id: "m0",
            MetricStat: {
              Metric: fromMetric(query.metric),
              Period: query.period,
              Stat: query.statistic,
            },
          },
        ],
        ...(token ? { NextToken: token } : {}),
      })
      for (const result of output.MetricDataResults ?? []) {
        const timestamps = result.Timestamps ?? []
        const values = result.Values ?? []
        timestamps.forEach((t, i) => {
          points.push({ timestamp: Date.parse(t), value: values[i] })
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return points.sort((a, b) => a.timestamp - b.timestamp)
  },

  /** Adds one datapoint to a metric, timestamped now; a new metric is created by it. */
  putMetricData: (instance: string, datapoint: NewDatapoint) =>
    call(instance, "cloudwatch", "PutMetricData", {
      Namespace: datapoint.metric.namespace,
      MetricData: [
        {
          MetricName: datapoint.metric.name,
          Dimensions: fromDimensions(datapoint.metric.dimensions),
          Value: datapoint.value,
          Unit: datapoint.unit,
          Timestamp: new Date().toISOString(),
        },
      ],
    }),
}

// --- X-Ray ---

/** One trace in a list of traces. Times are ISO strings; durations are in seconds. */
export type TraceSummary = {
  id: string
  start?: string
  duration?: number
  responseTime?: number
  method?: string
  url?: string
  status?: number
  hasError: boolean
  hasFault: boolean
  hasThrottle: boolean
}

/** One segment document of a trace, as X-Ray stores it: JSON text. */
export type TraceSegment = { id: string; document: string }

/** A whole trace: every segment X-Ray has for it. */
export type Trace = { id: string; duration?: number; segments: TraceSegment[] }

/** A call from one service of a trace's service map to another. */
export type TraceServiceEdge = {
  /** The called service's reference ID. */
  to: number
  calls: number
  /** The average response time in seconds; undefined with no calls. */
  averageSeconds?: number
}

/** One service of a trace's service map. */
export type TraceService = {
  referenceId: number
  name: string
  type?: string
  root: boolean
  requests: number
  errors: number
  faults: number
  edges: TraceServiceEdge[]
}

/** Where X-Ray sends the segments it receives, and whether that's in effect yet. */
export type TraceDestination = { destination: string; status: string }

// The parts of X-Ray's outputs the UI reads, as the engine encodes them.
type GetTraceSummariesOutput = {
  TraceSummaries:
    | {
        Id: string | null
        StartTime: string | null
        Duration: number | null
        ResponseTime: number | null
        HasError: boolean | null
        HasFault: boolean | null
        HasThrottle: boolean | null
        Http: {
          HttpMethod: string | null
          HttpURL: string | null
          HttpStatus: number | null
        } | null
      }[]
    | null
  NextToken: string | null
}
type BatchGetTracesOutput = {
  Traces:
    | {
        Id: string | null
        Duration: number | null
        Segments: { Id: string | null; Document: string | null }[] | null
      }[]
    | null
  NextToken: string | null
}
type EdgeStatistics = {
  TotalCount: number | null
  TotalResponseTime: number | null
  ErrorStatistics: { TotalCount: number | null } | null
  FaultStatistics: { TotalCount: number | null } | null
}
type GetTraceGraphOutput = {
  Services:
    | {
        ReferenceId: number | null
        Name: string | null
        Type: string | null
        Root: boolean | null
        SummaryStatistics: EdgeStatistics | null
        Edges: { ReferenceId: number | null; SummaryStatistics: EdgeStatistics | null }[] | null
      }[]
    | null
  NextToken: string | null
}
type PutTraceSegmentsOutput = {
  UnprocessedTraceSegments:
    | { Id: string | null; ErrorCode: string | null; Message: string | null }[]
    | null
}

export const xray = {
  /**
   * Every trace that started in the last rangeMs milliseconds and matches the
   * filter expression ("" for all), newest first.
   */
  listTraceSummaries: async (
    instance: string,
    rangeMs: number,
    filter: string,
  ): Promise<TraceSummary[]> => {
    const now = Date.now()
    const summaries: TraceSummary[] = []
    let token: string | undefined
    do {
      const output = await call<GetTraceSummariesOutput>(instance, "xray", "GetTraceSummaries", {
        StartTime: new Date(now - rangeMs).toISOString(),
        EndTime: new Date(now).toISOString(),
        ...(filter ? { FilterExpression: filter } : {}),
        ...(token ? { NextToken: token } : {}),
      })
      for (const t of output.TraceSummaries ?? []) {
        summaries.push({
          id: t.Id ?? "",
          start: t.StartTime ?? undefined,
          duration: t.Duration ?? undefined,
          responseTime: t.ResponseTime ?? undefined,
          method: t.Http?.HttpMethod ?? undefined,
          url: t.Http?.HttpURL ?? undefined,
          status: t.Http?.HttpStatus ?? undefined,
          hasError: t.HasError ?? false,
          hasFault: t.HasFault ?? false,
          hasThrottle: t.HasThrottle ?? false,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    // Compare as dates: X-Ray writes fractions of a second only when there are some.
    return summaries.sort((a, b) => startMillis(b) - startMillis(a))
  },

  /** One trace with all its segments, by ID. */
  getTrace: async (instance: string, id: string): Promise<Trace> => {
    const segments: TraceSegment[] = []
    let duration: number | undefined
    let found = false
    let token: string | undefined
    do {
      const output = await call<BatchGetTracesOutput>(instance, "xray", "BatchGetTraces", {
        TraceIds: [id],
        ...(token ? { NextToken: token } : {}),
      })
      for (const t of output.Traces ?? []) {
        found = true
        duration = t.Duration ?? duration
        for (const s of t.Segments ?? []) {
          segments.push({ id: s.Id ?? "", document: s.Document ?? "{}" })
        }
      }
      token = output.NextToken ?? undefined
    } while (token)
    if (!found) {
      throw new Error(`Trace ${id} doesn't exist, or is older than X-Ray keeps traces`)
    }
    return { id, duration, segments }
  },

  /** The services one trace passed through, and the calls between them. */
  getTraceGraph: async (instance: string, id: string): Promise<TraceService[]> => {
    const services: TraceService[] = []
    let token: string | undefined
    do {
      const output = await call<GetTraceGraphOutput>(instance, "xray", "GetTraceGraph", {
        TraceIds: [id],
        ...(token ? { NextToken: token } : {}),
      })
      for (const s of output.Services ?? []) {
        services.push({
          referenceId: s.ReferenceId ?? -1,
          name: s.Name ?? "",
          type: s.Type ?? undefined,
          root: s.Root ?? false,
          requests: s.SummaryStatistics?.TotalCount ?? 0,
          errors: s.SummaryStatistics?.ErrorStatistics?.TotalCount ?? 0,
          faults: s.SummaryStatistics?.FaultStatistics?.TotalCount ?? 0,
          edges: (s.Edges ?? []).map(toTraceServiceEdge),
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return services
  },

  /**
   * Sends segment documents (JSON text). X-Ray accepts the call even when it
   * rejects a segment, so a rejected one is thrown as an error here.
   */
  putTraceSegments: async (instance: string, documents: string[]) => {
    const output = await call<PutTraceSegmentsOutput>(instance, "xray", "PutTraceSegments", {
      TraceSegmentDocuments: documents,
    })
    const rejected = output.UnprocessedTraceSegments ?? []
    if (rejected.length > 0) {
      const reasons = rejected.map((r) => `${r.ErrorCode ?? "Rejected"}: ${r.Message ?? ""}`)
      throw new Error(`X-Ray rejected the segment. ${reasons.join("; ")}`)
    }
  },

  /** Where X-Ray sends the segments it receives. */
  getDestination: async (instance: string): Promise<TraceDestination> => {
    const output = await call<{ Destination: string | null; Status: string | null }>(
      instance,
      "xray",
      "GetTraceSegmentDestination",
      {},
    )
    return { destination: output.Destination ?? "", status: output.Status ?? "" }
  },
}

/** When a trace started, in milliseconds since the epoch; 0 when unknown. */
function startMillis(trace: TraceSummary): number {
  return trace.start ? Date.parse(trace.start) : 0
}

function toTraceServiceEdge(edge: {
  ReferenceId: number | null
  SummaryStatistics: EdgeStatistics | null
}): TraceServiceEdge {
  const calls = edge.SummaryStatistics?.TotalCount ?? 0
  const totalSeconds = edge.SummaryStatistics?.TotalResponseTime ?? 0
  return {
    to: edge.ReferenceId ?? -1,
    calls,
    averageSeconds: calls > 0 ? totalSeconds / calls : undefined,
  }
}

// --- STS ---

/** Who the instance's calls are signed as, from GetCallerIdentity. */
export type CallerIdentity = { account: string; arn: string; userId: string }

/** A role that can be picked to assume, from IAM's ListRoles. */
export type AssumableRole = { name: string; arn: string; path: string }

/**
 * Temporary credentials. The secret access key and session token must stay
 * in a component's local state: never in the query cache.
 */
export type TemporaryCredentials = {
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  expiration?: string
}

/** A role session, from AssumeRole. */
export type AssumedRole = {
  arn: string
  assumedRoleId: string
  credentials: TemporaryCredentials
}

/** What AssumeRole needs: the role, a session name, a lifetime and an optional session policy. */
export type AssumeRoleRequest = {
  roleArn: string
  sessionName: string
  durationSeconds: number
  /** A session policy document (JSON), which narrows what the session may do. */
  policy?: string
}

// The parts of STS's (and IAM's ListRoles') outputs the UI reads, as the
// engine encodes them: member names as keys, timestamps as ISO strings.
type StsGetCallerIdentityOutput = { Account: string; Arn: string; UserId: string }
type StsCredentials = {
  AccessKeyId: string
  SecretAccessKey: string
  SessionToken: string
  Expiration: string | null
}
type StsAssumeRoleOutput = {
  AssumedRoleUser: { Arn: string; AssumedRoleId: string }
  Credentials: StsCredentials
}
type StsGetSessionTokenOutput = { Credentials: StsCredentials }
type StsListRolesOutput = {
  Roles: { RoleName: string; Arn: string; Path: string }[] | null
  IsTruncated: boolean | null
  Marker: string | null
}

/** Temporary credentials in the UI's shape. */
function toTemporaryCredentials(credentials: StsCredentials): TemporaryCredentials {
  return {
    accessKeyId: credentials.AccessKeyId,
    secretAccessKey: credentials.SecretAccessKey,
    sessionToken: credentials.SessionToken,
    expiration: credentials.Expiration ?? undefined,
  }
}

export const sts = {
  /** The account, ARN and user ID the instance's calls are signed as. */
  getCallerIdentity: async (instance: string): Promise<CallerIdentity> => {
    const output = await call<StsGetCallerIdentityOutput>(instance, "sts", "GetCallerIdentity")
    return { account: output.Account, arn: output.Arn, userId: output.UserId }
  },

  /** Every IAM role, by name, following the list's pages. */
  listRoles: async (instance: string): Promise<AssumableRole[]> => {
    const roles: AssumableRole[] = []
    let marker: string | undefined
    do {
      const output: StsListRolesOutput = await call(instance, "iam", "ListRoles", {
        MaxItems: 100,
        ...(marker ? { Marker: marker } : {}),
      })
      for (const role of output.Roles ?? []) {
        roles.push({ name: role.RoleName, arn: role.Arn, path: role.Path })
      }
      marker = output.IsTruncated ? (output.Marker ?? undefined) : undefined
    } while (marker)
    return roles.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Starts a role session and returns its temporary credentials. */
  assumeRole: async (instance: string, request: AssumeRoleRequest): Promise<AssumedRole> => {
    const output = await call<StsAssumeRoleOutput>(instance, "sts", "AssumeRole", {
      RoleArn: request.roleArn,
      RoleSessionName: request.sessionName,
      DurationSeconds: request.durationSeconds,
      ...(request.policy ? { Policy: request.policy } : {}),
    })
    return {
      arn: output.AssumedRoleUser.Arn,
      assumedRoleId: output.AssumedRoleUser.AssumedRoleId,
      credentials: toTemporaryCredentials(output.Credentials),
    }
  },

  /** Temporary credentials for the caller itself. */
  getSessionToken: async (
    instance: string,
    durationSeconds: number,
  ): Promise<TemporaryCredentials> => {
    const output = await call<StsGetSessionTokenOutput>(instance, "sts", "GetSessionToken", {
      DurationSeconds: durationSeconds,
    })
    return toTemporaryCredentials(output.Credentials)
  },

  /** The account an access key ID belongs to. */
  getAccessKeyInfo: async (instance: string, accessKeyId: string): Promise<string> => {
    const output = await call<{ Account: string }>(instance, "sts", "GetAccessKeyInfo", {
      AccessKeyId: accessKeyId,
    })
    return output.Account
  },

  /** The decision document an encoded authorization failure message stands for. */
  decodeAuthorizationMessage: async (instance: string, message: string): Promise<string> => {
    const output = await call<{ DecodedMessage: string }>(
      instance,
      "sts",
      "DecodeAuthorizationMessage",
      { EncodedMessage: message },
    )
    return output.DecodedMessage
  },
}

// --- IAM ---

/** A user, as the list and its page show it. */
export type IamUser = {
  name: string
  id: string
  arn: string
  path: string
  created?: string
}

/** A role, with its trust policy decoded and pretty-printed. */
export type IamRole = {
  name: string
  id: string
  arn: string
  path: string
  description?: string
  created?: string
  maxSessionSeconds?: number
  /** Who may assume the role: the assume-role policy document, as readable JSON. */
  trustPolicy: string
}

/** A managed policy: customer managed (this account's) or AWS managed. */
export type IamPolicy = {
  name: string
  id: string
  arn: string
  path: string
  description?: string
  defaultVersion: string
  attachmentCount: number
  /** Whether AWS manages the policy, so it can be attached but not changed. */
  awsManaged: boolean
  created?: string
  updated?: string
}

/** An access key, without its secret: AWS shows the secret only when the key is made. */
export type AccessKey = { id: string; status: string; created?: string }

/** A new access key with its secret, which can't be read again later. */
export type NewAccessKey = { id: string; secret: string }

/** A managed policy attached to a user or role. */
export type AttachedPolicy = { name: string; arn: string }

/** One version of a managed policy. */
export type PolicyVersion = { id: string; isDefault: boolean; created?: string }

/** The users, roles and groups a managed policy is attached to, by name. */
export type PolicyEntities = { users: string[]; roles: string[]; groups: string[] }

/** One action and resource the policy simulator evaluated. */
export type SimulationResult = {
  action: string
  resource: string
  /** allowed, explicitDeny or implicitDeny. */
  decision: string
  /** The IDs of the policies whose statements decided it. */
  matchedPolicies: string[]
}

/** A user or a role: who policies are attached to and put in. */
export type IamPrincipal = { type: "user" | "role"; name: string }

// The parts of IAM's outputs the UI reads, as the engine encodes them.
type IamUserJson = {
  UserName: string
  UserId: string
  Arn: string
  Path: string | null
  CreateDate: string | null
}
type IamRoleJson = {
  RoleName: string
  RoleId: string
  Arn: string
  Path: string | null
  Description: string | null
  CreateDate: string | null
  MaxSessionDuration: number | null
  AssumeRolePolicyDocument: string | null
}
type IamPolicyJson = {
  PolicyName: string
  PolicyId: string
  Arn: string
  Path: string | null
  Description: string | null
  DefaultVersionId: string | null
  AttachmentCount: number | null
  CreateDate: string | null
  UpdateDate: string | null
}
type IamPolicyVersionJson = {
  VersionId: string
  IsDefaultVersion: boolean | null
  CreateDate: string | null
  Document: string | null
}
/** Every IAM list output pages with these. */
type IamPagedJson = { IsTruncated: boolean | null; Marker: string | null }

/** The operations and member name that differ between a user and a role. */
const principalOperations = {
  user: {
    nameMember: "UserName",
    listAttached: "ListAttachedUserPolicies",
    attach: "AttachUserPolicy",
    detach: "DetachUserPolicy",
    listInline: "ListUserPolicies",
    getInline: "GetUserPolicy",
    putInline: "PutUserPolicy",
    deleteInline: "DeleteUserPolicy",
  },
  role: {
    nameMember: "RoleName",
    listAttached: "ListAttachedRolePolicies",
    attach: "AttachRolePolicy",
    detach: "DetachRolePolicy",
    listInline: "ListRolePolicies",
    getInline: "GetRolePolicy",
    putInline: "PutRolePolicy",
    deleteInline: "DeleteRolePolicy",
  },
} as const

/** The input member that names a principal, such as { UserName: "app" }. */
function principalInput(principal: IamPrincipal): Record<string, string> {
  return { [principalOperations[principal.type].nameMember]: principal.name }
}

/** Calls an IAM list operation page by page and gathers each page's items. */
async function listIamPages<O extends IamPagedJson, T>(
  instance: string,
  operation: string,
  input: object,
  items: (output: O) => T[] | null,
): Promise<T[]> {
  const all: T[] = []
  let marker: string | undefined
  do {
    const output: O = await call(instance, "iam", operation, {
      ...input,
      ...(marker ? { Marker: marker } : {}),
    })
    all.push(...(items(output) ?? []))
    marker = output.IsTruncated ? (output.Marker ?? undefined) : undefined
  } while (marker)
  return all
}

/**
 * A policy document as readable JSON. IAM returns documents URL-encoded, so
 * this decodes them first; text that isn't JSON comes back as it is.
 */
export function readablePolicyDocument(document: string): string {
  let text = document
  try {
    text = decodeURIComponent(document)
  } catch {
    // Not URL-encoded after all; keep it as it is.
  }
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function toIamUser(u: IamUserJson): IamUser {
  return {
    name: u.UserName,
    id: u.UserId,
    arn: u.Arn,
    path: u.Path ?? "/",
    created: u.CreateDate ?? undefined,
  }
}

function toIamRole(r: IamRoleJson): IamRole {
  return {
    name: r.RoleName,
    id: r.RoleId,
    arn: r.Arn,
    path: r.Path ?? "/",
    description: r.Description || undefined,
    created: r.CreateDate ?? undefined,
    maxSessionSeconds: r.MaxSessionDuration ?? undefined,
    trustPolicy: readablePolicyDocument(r.AssumeRolePolicyDocument ?? ""),
  }
}

function toIamPolicy(p: IamPolicyJson): IamPolicy {
  return {
    name: p.PolicyName,
    id: p.PolicyId,
    arn: p.Arn,
    path: p.Path ?? "/",
    description: p.Description || undefined,
    defaultVersion: p.DefaultVersionId ?? "",
    attachmentCount: p.AttachmentCount ?? 0,
    awsManaged: p.Arn.startsWith("arn:aws:iam::aws:"),
    created: p.CreateDate ?? undefined,
    updated: p.UpdateDate ?? undefined,
  }
}

/** Managed policies of one scope: Local (this account's) or AWS. */
async function listPoliciesInScope(instance: string, scope: "Local" | "AWS") {
  const policies = await listIamPages(
    instance,
    "ListPolicies",
    { Scope: scope },
    (o: IamPagedJson & { Policies: IamPolicyJson[] | null }) => o.Policies,
  )
  return policies.map(toIamPolicy).sort((a, b) => a.name.localeCompare(b.name))
}

export const iam = {
  /** The account the instance runs as, from the calling user's ARN. */
  accountId: async (instance: string): Promise<string> => {
    const output = await call<{ User: IamUserJson }>(instance, "iam", "GetUser", {})
    // An ARN is arn:partition:service:region:account:resource.
    return output.User.Arn.split(":")[4] ?? ""
  },

  /** Every user, by name. */
  listUsers: async (instance: string): Promise<IamUser[]> => {
    const users = await listIamPages(
      instance,
      "ListUsers",
      {},
      (o: IamPagedJson & { Users: IamUserJson[] | null }) => o.Users,
    )
    return users.map(toIamUser).sort((a, b) => a.name.localeCompare(b.name))
  },

  getUser: async (instance: string, user: string): Promise<IamUser> => {
    const output = await call<{ User: IamUserJson }>(instance, "iam", "GetUser", { UserName: user })
    return toIamUser(output.User)
  },

  /** Creates a user; no path means AWS's default, /. */
  createUser: (instance: string, user: { name: string; path?: string }) =>
    call(instance, "iam", "CreateUser", {
      UserName: user.name,
      ...(user.path ? { Path: user.path } : {}),
    }),

  /**
   * Deletes a user. AWS refuses while it has access keys, policies or groups,
   * so with removeAccess this removes those first.
   */
  deleteUser: async (instance: string, user: string, removeAccess: boolean) => {
    if (removeAccess) {
      const principal: IamPrincipal = { type: "user", name: user }
      for (const key of await iam.listAccessKeys(instance, user)) {
        await iam.deleteAccessKey(instance, user, key.id)
      }
      await iam.removePolicies(instance, principal)
      for (const group of await iam.listGroupsForUser(instance, user)) {
        await call(instance, "iam", "RemoveUserFromGroup", { UserName: user, GroupName: group })
      }
    }
    await call(instance, "iam", "DeleteUser", { UserName: user })
  },

  /** The names of the groups a user belongs to. */
  listGroupsForUser: async (instance: string, user: string): Promise<string[]> => {
    const groups = await listIamPages(
      instance,
      "ListGroupsForUser",
      { UserName: user },
      (o: IamPagedJson & { Groups: { GroupName: string }[] | null }) => o.Groups,
    )
    return groups.map((g) => g.GroupName).sort()
  },

  listAccessKeys: async (instance: string, user: string): Promise<AccessKey[]> => {
    type IamAccessKeyJson = {
      AccessKeyId: string
      Status: string | null
      CreateDate: string | null
    }
    const keys = await listIamPages(
      instance,
      "ListAccessKeys",
      { UserName: user },
      (o: IamPagedJson & { AccessKeyMetadata: IamAccessKeyJson[] | null }) => o.AccessKeyMetadata,
    )
    return keys.map((k) => ({
      id: k.AccessKeyId,
      status: k.Status ?? "",
      created: k.CreateDate ?? undefined,
    }))
  },

  /** Creates an access key and returns its secret, which AWS shows only this once. */
  createAccessKey: async (instance: string, user: string): Promise<NewAccessKey> => {
    const output = await call<{ AccessKey: { AccessKeyId: string; SecretAccessKey: string } }>(
      instance,
      "iam",
      "CreateAccessKey",
      { UserName: user },
    )
    return { id: output.AccessKey.AccessKeyId, secret: output.AccessKey.SecretAccessKey }
  },

  /** Makes an access key Active or Inactive. */
  updateAccessKey: (instance: string, user: string, key: string, status: string) =>
    call(instance, "iam", "UpdateAccessKey", { UserName: user, AccessKeyId: key, Status: status }),

  deleteAccessKey: (instance: string, user: string, key: string) =>
    call(instance, "iam", "DeleteAccessKey", { UserName: user, AccessKeyId: key }),

  /** Every role, by name. */
  listRoles: async (instance: string): Promise<IamRole[]> => {
    const roles = await listIamPages(
      instance,
      "ListRoles",
      {},
      (o: IamPagedJson & { Roles: IamRoleJson[] | null }) => o.Roles,
    )
    return roles.map(toIamRole).sort((a, b) => a.name.localeCompare(b.name))
  },

  getRole: async (instance: string, role: string): Promise<IamRole> => {
    const output = await call<{ Role: IamRoleJson }>(instance, "iam", "GetRole", { RoleName: role })
    return toIamRole(output.Role)
  },

  /** Creates a role that the principals in its trust policy may assume. */
  createRole: (
    instance: string,
    role: { name: string; description?: string; trustPolicy: string },
  ) =>
    call(instance, "iam", "CreateRole", {
      RoleName: role.name,
      AssumeRolePolicyDocument: role.trustPolicy,
      ...(role.description ? { Description: role.description } : {}),
    }),

  /** Replaces who may assume a role. */
  updateTrustPolicy: (instance: string, role: string, trustPolicy: string) =>
    call(instance, "iam", "UpdateAssumeRolePolicy", {
      RoleName: role,
      PolicyDocument: trustPolicy,
    }),

  /**
   * Deletes a role. AWS refuses while it has policies or is in an instance
   * profile, so with removeAccess this removes those first.
   */
  deleteRole: async (instance: string, role: string, removeAccess: boolean) => {
    if (removeAccess) {
      await iam.removePolicies(instance, { type: "role", name: role })
      const profiles = await listIamPages(
        instance,
        "ListInstanceProfilesForRole",
        { RoleName: role },
        (o: IamPagedJson & { InstanceProfiles: { InstanceProfileName: string }[] | null }) =>
          o.InstanceProfiles,
      )
      for (const profile of profiles) {
        await call(instance, "iam", "RemoveRoleFromInstanceProfile", {
          RoleName: role,
          InstanceProfileName: profile.InstanceProfileName,
        })
      }
    }
    await call(instance, "iam", "DeleteRole", { RoleName: role })
  },

  /** Managed policies: this account's, and AWS's too when asked. */
  listPolicies: async (instance: string, includeAwsManaged: boolean): Promise<IamPolicy[]> => {
    const local = await listPoliciesInScope(instance, "Local")
    if (!includeAwsManaged) return local
    const aws = await listPoliciesInScope(instance, "AWS")
    return [...local, ...aws]
  },

  /** A managed policy by name: this account's first, else AWS's. */
  findPolicy: async (instance: string, name: string): Promise<IamPolicy> => {
    const local = await listPoliciesInScope(instance, "Local")
    const found =
      local.find((p) => p.name === name) ??
      (await listPoliciesInScope(instance, "AWS")).find((p) => p.name === name)
    if (!found) {
      throw new Error(`No managed policy is named ${name}.`)
    }
    // GetPolicy has the description, which ListPolicies leaves out.
    const output = await call<{ Policy: IamPolicyJson }>(instance, "iam", "GetPolicy", {
      PolicyArn: found.arn,
    })
    return toIamPolicy(output.Policy)
  },

  /** Creates a customer managed policy from a JSON document. */
  createPolicy: (
    instance: string,
    policy: { name: string; description?: string; document: string },
  ) =>
    call(instance, "iam", "CreatePolicy", {
      PolicyName: policy.name,
      PolicyDocument: policy.document,
      ...(policy.description ? { Description: policy.description } : {}),
    }),

  /**
   * Deletes a managed policy. AWS refuses while it's attached or has versions
   * besides the default, so with removeAll this detaches it and deletes those first.
   */
  deletePolicy: async (instance: string, arn: string, removeAll: boolean) => {
    if (removeAll) {
      const entities = await iam.listEntitiesForPolicy(instance, arn)
      for (const user of entities.users) {
        await call(instance, "iam", "DetachUserPolicy", { UserName: user, PolicyArn: arn })
      }
      for (const role of entities.roles) {
        await call(instance, "iam", "DetachRolePolicy", { RoleName: role, PolicyArn: arn })
      }
      for (const group of entities.groups) {
        await call(instance, "iam", "DetachGroupPolicy", { GroupName: group, PolicyArn: arn })
      }
      for (const version of await iam.listPolicyVersions(instance, arn)) {
        if (!version.isDefault) {
          await iam.deletePolicyVersion(instance, arn, version.id)
        }
      }
    }
    await call(instance, "iam", "DeletePolicy", { PolicyArn: arn })
  },

  /** A managed policy's versions, newest first. */
  listPolicyVersions: async (instance: string, arn: string): Promise<PolicyVersion[]> => {
    const versions = await listIamPages(
      instance,
      "ListPolicyVersions",
      { PolicyArn: arn },
      (o: IamPagedJson & { Versions: IamPolicyVersionJson[] | null }) => o.Versions,
    )
    return versions.map((v) => ({
      id: v.VersionId,
      isDefault: v.IsDefaultVersion ?? false,
      created: v.CreateDate ?? undefined,
    }))
  },

  /** One version's document, as readable JSON. */
  getPolicyDocument: async (instance: string, arn: string, version: string): Promise<string> => {
    const output = await call<{ PolicyVersion: IamPolicyVersionJson }>(
      instance,
      "iam",
      "GetPolicyVersion",
      { PolicyArn: arn, VersionId: version },
    )
    return readablePolicyDocument(output.PolicyVersion.Document ?? "")
  },

  /** Adds a version to a managed policy; AWS keeps at most five. */
  createPolicyVersion: (instance: string, arn: string, document: string, setAsDefault: boolean) =>
    call(instance, "iam", "CreatePolicyVersion", {
      PolicyArn: arn,
      PolicyDocument: document,
      SetAsDefault: setAsDefault,
    }),

  setDefaultPolicyVersion: (instance: string, arn: string, version: string) =>
    call(instance, "iam", "SetDefaultPolicyVersion", { PolicyArn: arn, VersionId: version }),

  deletePolicyVersion: (instance: string, arn: string, version: string) =>
    call(instance, "iam", "DeletePolicyVersion", { PolicyArn: arn, VersionId: version }),

  /** Who a managed policy is attached to. */
  listEntitiesForPolicy: async (instance: string, arn: string): Promise<PolicyEntities> => {
    const entities: PolicyEntities = { users: [], roles: [], groups: [] }
    let marker: string | undefined
    do {
      const output: IamPagedJson & {
        PolicyUsers: { UserName: string }[] | null
        PolicyRoles: { RoleName: string }[] | null
        PolicyGroups: { GroupName: string }[] | null
      } = await call(instance, "iam", "ListEntitiesForPolicy", {
        PolicyArn: arn,
        ...(marker ? { Marker: marker } : {}),
      })
      for (const u of output.PolicyUsers ?? []) entities.users.push(u.UserName)
      for (const r of output.PolicyRoles ?? []) entities.roles.push(r.RoleName)
      for (const g of output.PolicyGroups ?? []) entities.groups.push(g.GroupName)
      marker = output.IsTruncated ? (output.Marker ?? undefined) : undefined
    } while (marker)
    return entities
  },

  /** The managed policies attached to a user or role. */
  listAttachedPolicies: async (
    instance: string,
    principal: IamPrincipal,
  ): Promise<AttachedPolicy[]> => {
    const attached = await listIamPages(
      instance,
      principalOperations[principal.type].listAttached,
      principalInput(principal),
      (
        o: IamPagedJson & { AttachedPolicies: { PolicyName: string; PolicyArn: string }[] | null },
      ) => o.AttachedPolicies,
    )
    return attached.map((p) => ({ name: p.PolicyName, arn: p.PolicyArn }))
  },

  attachPolicy: (instance: string, principal: IamPrincipal, arn: string) =>
    call(instance, "iam", principalOperations[principal.type].attach, {
      ...principalInput(principal),
      PolicyArn: arn,
    }),

  detachPolicy: (instance: string, principal: IamPrincipal, arn: string) =>
    call(instance, "iam", principalOperations[principal.type].detach, {
      ...principalInput(principal),
      PolicyArn: arn,
    }),

  /** The names of a user's or role's inline policies. */
  listInlinePolicies: async (instance: string, principal: IamPrincipal): Promise<string[]> => {
    const names = await listIamPages(
      instance,
      principalOperations[principal.type].listInline,
      principalInput(principal),
      (o: IamPagedJson & { PolicyNames: string[] | null }) => o.PolicyNames,
    )
    return names.sort()
  },

  /** An inline policy's document, as readable JSON. */
  getInlinePolicy: async (
    instance: string,
    principal: IamPrincipal,
    policy: string,
  ): Promise<string> => {
    const output = await call<{ PolicyDocument: string }>(
      instance,
      "iam",
      principalOperations[principal.type].getInline,
      { ...principalInput(principal), PolicyName: policy },
    )
    return readablePolicyDocument(output.PolicyDocument)
  },

  /** Creates or replaces an inline policy. */
  putInlinePolicy: (instance: string, principal: IamPrincipal, policy: string, document: string) =>
    call(instance, "iam", principalOperations[principal.type].putInline, {
      ...principalInput(principal),
      PolicyName: policy,
      PolicyDocument: document,
    }),

  deleteInlinePolicy: (instance: string, principal: IamPrincipal, policy: string) =>
    call(instance, "iam", principalOperations[principal.type].deleteInline, {
      ...principalInput(principal),
      PolicyName: policy,
    }),

  /** Detaches every managed policy from a user or role and deletes its inline ones. */
  removePolicies: async (instance: string, principal: IamPrincipal) => {
    for (const policy of await iam.listAttachedPolicies(instance, principal)) {
      await iam.detachPolicy(instance, principal, policy.arn)
    }
    for (const policy of await iam.listInlinePolicies(instance, principal)) {
      await iam.deleteInlinePolicy(instance, principal, policy)
    }
  },

  /** Asks whether a user or role may perform actions on a resource, from its policies. */
  simulate: async (
    instance: string,
    principalArn: string,
    actions: string[],
    resource: string,
  ): Promise<SimulationResult[]> => {
    type IamSimulationJson = {
      EvalActionName: string
      EvalResourceName: string | null
      EvalDecision: string
      MatchedStatements: { SourcePolicyId: string | null }[] | null
    }
    const results = await listIamPages(
      instance,
      "SimulatePrincipalPolicy",
      { PolicySourceArn: principalArn, ActionNames: actions, ResourceArns: [resource] },
      (o: IamPagedJson & { EvaluationResults: IamSimulationJson[] | null }) => o.EvaluationResults,
    )
    return results.map((r) => ({
      action: r.EvalActionName,
      resource: r.EvalResourceName ?? resource,
      decision: r.EvalDecision,
      matchedPolicies: (r.MatchedStatements ?? []).flatMap((s) =>
        s.SourcePolicyId ? [s.SourcePolicyId] : [],
      ),
    }))
  },
}

// --- Cognito ---

/** The service ID of Cognito user pools. */
const cognitoService = "cognitoidentityprovider"

/** The page size Cognito's list operations allow at most. */
const cognitoPageSize = 60

/** How people sign in to a user pool: with a username, or with their email address as one. */
export type SignInWith = "username" | "email"

/** A user pool, as the list shows it. */
export type UserPool = { id: string; name: string; created?: string }

/** The rules a pool's passwords must follow. */
export type PasswordPolicy = {
  minimumLength: number
  requireUppercase: boolean
  requireLowercase: boolean
  requireNumbers: boolean
  requireSymbols: boolean
}

/** A user pool's details, from DescribeUserPool. */
export type UserPoolDetails = UserPool & {
  arn?: string
  signInWith: SignInWith
  passwordPolicy?: PasswordPolicy
  estimatedUsers?: number
}

/** What creating a user pool asks for. */
export type NewUserPool = { name: string; signInWith: SignInWith; passwordPolicy: PasswordPolicy }

/** A user attribute, such as `email` or `sub`. */
export type UserAttribute = { name: string; value: string }

/** A user in a user pool. */
export type PoolUser = {
  /** The username Cognito knows the user by; a UUID when people sign in with email. */
  username: string
  status: string
  enabled: boolean
  email?: string
  created?: string
  attributes: UserAttribute[]
}

/** What creating a user asks for; no temporary password means Cognito generates one. */
export type NewPoolUser = { username: string; email?: string; temporaryPassword?: string }

/** A group of users in a user pool. */
export type PoolGroup = {
  name: string
  description?: string
  precedence?: number
  created?: string
}

/** An app client of a user pool. Its secret, if any, is never part of it. */
export type AppClient = {
  id: string
  name: string
  hasSecret: boolean
  authFlows: string[]
  created?: string
}

/** What creating an app client asks for. */
export type NewAppClient = { name: string; generateSecret: boolean; authFlows: string[] }

/** The tokens a successful sign-in returns. */
export type SignInTokens = {
  idToken: string
  accessToken: string
  refreshToken?: string
  expiresIn?: number
}

/**
 * How a sign-in went: tokens, a request for a new password (with the session
 * to answer it in), or another challenge, which the UI doesn't answer.
 */
export type SignInOutcome =
  | { kind: "tokens"; tokens: SignInTokens }
  | { kind: "newPasswordRequired"; session: string; username: string; requiredAttributes: string[] }
  | { kind: "otherChallenge"; challenge: string }

/** Who signs in to which app client of which pool. */
export type SignInRequest = { pool: string; clientId: string; username: string; password: string }

/** The answer to a NEW_PASSWORD_REQUIRED challenge. */
export type NewPasswordRequest = {
  pool: string
  clientId: string
  username: string
  session: string
  newPassword: string
}

// The parts of Cognito's outputs the UI reads, as the engine encodes them:
// member names as keys, timestamps as ISO strings.
type UserPoolDescriptionJson = { Id: string; Name: string; CreationDate: string | null }
type ListUserPoolsOutput = { UserPools: UserPoolDescriptionJson[] | null; NextToken: string | null }
type PasswordPolicyJson = {
  MinimumLength: number | null
  RequireUppercase: boolean | null
  RequireLowercase: boolean | null
  RequireNumbers: boolean | null
  RequireSymbols: boolean | null
}
type DescribeUserPoolOutput = {
  UserPool: UserPoolDescriptionJson & {
    Arn: string | null
    UsernameAttributes: string[] | null
    Policies: { PasswordPolicy: PasswordPolicyJson | null } | null
    EstimatedNumberOfUsers: number | null
  }
}
type UserJson = {
  Username: string
  UserStatus: string | null
  Enabled: boolean | null
  UserCreateDate: string | null
  /** ListUsers and AdminCreateUser name them Attributes. */
  Attributes: { Name: string; Value: string | null }[] | null
}
type ListUsersOutput = { Users: UserJson[] | null; PaginationToken: string | null }
type ListUsersInGroupOutput = { Users: UserJson[] | null; NextToken: string | null }
type GroupJson = {
  GroupName: string
  Description: string | null
  Precedence: number | null
  CreationDate: string | null
}
type ListGroupsOutput = { Groups: GroupJson[] | null; NextToken: string | null }
type ListUserPoolClientsOutput = {
  UserPoolClients: { ClientId: string; ClientName: string }[] | null
  NextToken: string | null
}
type UserPoolClientJson = {
  ClientId: string
  ClientName: string
  ClientSecret: string | null
  ExplicitAuthFlows: string[] | null
  CreationDate: string | null
}
type AuthOutput = {
  AuthenticationResult: {
    IdToken: string | null
    AccessToken: string | null
    RefreshToken: string | null
    ExpiresIn: number | null
  } | null
  ChallengeName: string | null
  ChallengeParameters: Record<string, string> | null
  Session: string | null
}

function toUserPool(pool: UserPoolDescriptionJson): UserPool {
  return { id: pool.Id, name: pool.Name, created: pool.CreationDate ?? undefined }
}

function toPasswordPolicy(policy: PasswordPolicyJson): PasswordPolicy {
  return {
    minimumLength: policy.MinimumLength ?? 8,
    requireUppercase: policy.RequireUppercase ?? false,
    requireLowercase: policy.RequireLowercase ?? false,
    requireNumbers: policy.RequireNumbers ?? false,
    requireSymbols: policy.RequireSymbols ?? false,
  }
}

function toPoolUser(user: UserJson): PoolUser {
  const attributes = (user.Attributes ?? []).map((a) => ({ name: a.Name, value: a.Value ?? "" }))
  return {
    username: user.Username,
    status: user.UserStatus ?? "",
    enabled: user.Enabled ?? true,
    email: attributes.find((a) => a.name === "email")?.value,
    created: user.UserCreateDate ?? undefined,
    attributes,
  }
}

function toPoolGroup(group: GroupJson): PoolGroup {
  return {
    name: group.GroupName,
    description: group.Description ?? undefined,
    precedence: group.Precedence ?? undefined,
    created: group.CreationDate ?? undefined,
  }
}

/** An app client without its secret: only whether it has one. */
function toAppClient(client: UserPoolClientJson): AppClient {
  return {
    id: client.ClientId,
    name: client.ClientName,
    hasSecret: Boolean(client.ClientSecret),
    authFlows: client.ExplicitAuthFlows ?? [],
    created: client.CreationDate ?? undefined,
  }
}

/** The base64 of some bytes. */
function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ""
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * The SECRET_HASH a client with a secret needs: the base64 HMAC-SHA256 of the
 * username and client ID, keyed with the secret. Uses the browser's own crypto.
 */
async function secretHash(username: string, clientId: string, secret: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(username + clientId))
  return bytesToBase64(signature)
}

/** An app client's secret, or undefined when it has none. It never leaves this file. */
async function clientSecret(
  instance: string,
  pool: string,
  clientId: string,
): Promise<string | undefined> {
  const output = await call<{ UserPoolClient: UserPoolClientJson }>(
    instance,
    cognitoService,
    "DescribeUserPoolClient",
    { UserPoolId: pool, ClientId: clientId },
  )
  return output.UserPoolClient.ClientSecret ?? undefined
}

/** The SECRET_HASH parameter for a client, or nothing when the client has no secret. */
async function secretHashParameter(
  instance: string,
  pool: string,
  clientId: string,
  username: string,
): Promise<{ SECRET_HASH?: string }> {
  const secret = await clientSecret(instance, pool, clientId)
  if (!secret) return {}
  return { SECRET_HASH: await secretHash(username, clientId, secret) }
}

/** What InitiateAuth or RespondToAuthChallenge answered, as an outcome. */
function toSignInOutcome(output: AuthOutput, username: string): SignInOutcome {
  const result = output.AuthenticationResult
  if (result?.IdToken && result.AccessToken) {
    return {
      kind: "tokens",
      tokens: {
        idToken: result.IdToken,
        accessToken: result.AccessToken,
        refreshToken: result.RefreshToken ?? undefined,
        expiresIn: result.ExpiresIn ?? undefined,
      },
    }
  }
  const challenge = output.ChallengeName ?? ""
  const parameters = output.ChallengeParameters ?? {}
  if (challenge === "NEW_PASSWORD_REQUIRED" && output.Session) {
    // The challenge is answered for the user's internal name, not the one typed.
    const challengeUsername = parameters.USER_ID_FOR_SRP ?? username
    const required: unknown = JSON.parse(parameters.requiredAttributes ?? "[]")
    return {
      kind: "newPasswordRequired",
      session: output.Session,
      username: challengeUsername,
      requiredAttributes: Array.isArray(required) ? required.map(String) : [],
    }
  }
  return { kind: "otherChallenge", challenge: challenge || "unknown" }
}

export const cognito = {
  /** Every user pool, by name. */
  listUserPools: async (instance: string): Promise<UserPool[]> => {
    const pools: UserPool[] = []
    let token: string | undefined
    do {
      const output: ListUserPoolsOutput = await call(instance, cognitoService, "ListUserPools", {
        MaxResults: cognitoPageSize,
        ...(token ? { NextToken: token } : {}),
      })
      for (const pool of output.UserPools ?? []) pools.push(toUserPool(pool))
      token = output.NextToken ?? undefined
    } while (token)
    return pools.sort((a, b) => a.name.localeCompare(b.name))
  },

  describeUserPool: async (instance: string, pool: string): Promise<UserPoolDetails> => {
    const output = await call<DescribeUserPoolOutput>(
      instance,
      cognitoService,
      "DescribeUserPool",
      {
        UserPoolId: pool,
      },
    )
    const details = output.UserPool
    const policy = details.Policies?.PasswordPolicy
    const usesEmail = (details.UsernameAttributes ?? []).includes("email")
    return {
      ...toUserPool(details),
      arn: details.Arn ?? undefined,
      signInWith: usesEmail ? "email" : "username",
      passwordPolicy: policy ? toPasswordPolicy(policy) : undefined,
      estimatedUsers: details.EstimatedNumberOfUsers ?? undefined,
    }
  },

  /** Creates a user pool and returns its ID. */
  createUserPool: async (instance: string, pool: NewUserPool): Promise<string> => {
    const policy = pool.passwordPolicy
    const output = await call<{ UserPool: { Id: string } }>(
      instance,
      cognitoService,
      "CreateUserPool",
      {
        PoolName: pool.name,
        ...(pool.signInWith === "email" ? { UsernameAttributes: ["email"] } : {}),
        Policies: {
          PasswordPolicy: {
            MinimumLength: policy.minimumLength,
            RequireUppercase: policy.requireUppercase,
            RequireLowercase: policy.requireLowercase,
            RequireNumbers: policy.requireNumbers,
            RequireSymbols: policy.requireSymbols,
          },
        },
      },
    )
    return output.UserPool.Id
  },

  deleteUserPool: (instance: string, pool: string) =>
    call(instance, cognitoService, "DeleteUserPool", { UserPoolId: pool }),

  /** Every user in a pool, by username. */
  listUsers: async (instance: string, pool: string): Promise<PoolUser[]> => {
    const users: PoolUser[] = []
    let token: string | undefined
    do {
      const output: ListUsersOutput = await call(instance, cognitoService, "ListUsers", {
        UserPoolId: pool,
        Limit: cognitoPageSize,
        ...(token ? { PaginationToken: token } : {}),
      })
      for (const user of output.Users ?? []) users.push(toPoolUser(user))
      token = output.PaginationToken ?? undefined
    } while (token)
    return users.sort((a, b) => (a.email ?? a.username).localeCompare(b.email ?? b.username))
  },

  /** Creates a user without sending any message (MessageAction SUPPRESS). */
  createUser: (instance: string, pool: string, user: NewPoolUser) =>
    call(instance, cognitoService, "AdminCreateUser", {
      UserPoolId: pool,
      Username: user.username,
      MessageAction: "SUPPRESS",
      ...(user.email ? { UserAttributes: [{ Name: "email", Value: user.email }] } : {}),
      ...(user.temporaryPassword ? { TemporaryPassword: user.temporaryPassword } : {}),
    }),

  /** Sets a password: permanent, or temporary, to be changed at the next sign-in. */
  setUserPassword: (
    instance: string,
    pool: string,
    username: string,
    password: string,
    permanent: boolean,
  ) =>
    call(instance, cognitoService, "AdminSetUserPassword", {
      UserPoolId: pool,
      Username: username,
      Password: password,
      Permanent: permanent,
    }),

  setUserEnabled: (instance: string, pool: string, username: string, enabled: boolean) =>
    call(instance, cognitoService, enabled ? "AdminEnableUser" : "AdminDisableUser", {
      UserPoolId: pool,
      Username: username,
    }),

  deleteUser: (instance: string, pool: string, username: string) =>
    call(instance, cognitoService, "AdminDeleteUser", { UserPoolId: pool, Username: username }),

  /** Every group in a pool, by name. */
  listGroups: async (instance: string, pool: string): Promise<PoolGroup[]> => {
    const groups: PoolGroup[] = []
    let token: string | undefined
    do {
      const output: ListGroupsOutput = await call(instance, cognitoService, "ListGroups", {
        UserPoolId: pool,
        Limit: cognitoPageSize,
        ...(token ? { NextToken: token } : {}),
      })
      for (const group of output.Groups ?? []) groups.push(toPoolGroup(group))
      token = output.NextToken ?? undefined
    } while (token)
    return groups.sort((a, b) => a.name.localeCompare(b.name))
  },

  createGroup: (instance: string, pool: string, group: { name: string; description?: string }) =>
    call(instance, cognitoService, "CreateGroup", {
      UserPoolId: pool,
      GroupName: group.name,
      ...(group.description ? { Description: group.description } : {}),
    }),

  deleteGroup: (instance: string, pool: string, group: string) =>
    call(instance, cognitoService, "DeleteGroup", { UserPoolId: pool, GroupName: group }),

  /** Every user in a group. */
  listUsersInGroup: async (instance: string, pool: string, group: string): Promise<PoolUser[]> => {
    const users: PoolUser[] = []
    let token: string | undefined
    do {
      const output: ListUsersInGroupOutput = await call(
        instance,
        cognitoService,
        "ListUsersInGroup",
        {
          UserPoolId: pool,
          GroupName: group,
          Limit: cognitoPageSize,
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const user of output.Users ?? []) users.push(toPoolUser(user))
      token = output.NextToken ?? undefined
    } while (token)
    return users
  },

  addUserToGroup: (instance: string, pool: string, group: string, username: string) =>
    call(instance, cognitoService, "AdminAddUserToGroup", {
      UserPoolId: pool,
      GroupName: group,
      Username: username,
    }),

  removeUserFromGroup: (instance: string, pool: string, group: string, username: string) =>
    call(instance, cognitoService, "AdminRemoveUserFromGroup", {
      UserPoolId: pool,
      GroupName: group,
      Username: username,
    }),

  /** Every app client of a pool with its details, by name; never their secrets. */
  listAppClients: async (instance: string, pool: string): Promise<AppClient[]> => {
    const ids: string[] = []
    let token: string | undefined
    do {
      const output: ListUserPoolClientsOutput = await call(
        instance,
        cognitoService,
        "ListUserPoolClients",
        {
          UserPoolId: pool,
          MaxResults: cognitoPageSize,
          ...(token ? { NextToken: token } : {}),
        },
      )
      for (const client of output.UserPoolClients ?? []) ids.push(client.ClientId)
      token = output.NextToken ?? undefined
    } while (token)
    const clients = await Promise.all(
      ids.map(async (id) => {
        const output = await call<{ UserPoolClient: UserPoolClientJson }>(
          instance,
          cognitoService,
          "DescribeUserPoolClient",
          { UserPoolId: pool, ClientId: id },
        )
        return toAppClient(output.UserPoolClient)
      }),
    )
    return clients.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an app client and returns its ID; its secret, if generated, isn't returned. */
  createAppClient: async (instance: string, pool: string, client: NewAppClient) => {
    const output = await call<{ UserPoolClient: UserPoolClientJson }>(
      instance,
      cognitoService,
      "CreateUserPoolClient",
      {
        UserPoolId: pool,
        ClientName: client.name,
        GenerateSecret: client.generateSecret,
        ExplicitAuthFlows: client.authFlows,
      },
    )
    return output.UserPoolClient.ClientId
  },

  deleteAppClient: (instance: string, pool: string, clientId: string) =>
    call(instance, cognitoService, "DeleteUserPoolClient", {
      UserPoolId: pool,
      ClientId: clientId,
    }),

  /** Signs in with USER_PASSWORD_AUTH, adding the SECRET_HASH when the client has a secret. */
  signIn: async (instance: string, request: SignInRequest): Promise<SignInOutcome> => {
    const hash = await secretHashParameter(
      instance,
      request.pool,
      request.clientId,
      request.username,
    )
    const output = await call<AuthOutput>(instance, cognitoService, "InitiateAuth", {
      ClientId: request.clientId,
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: request.username, PASSWORD: request.password, ...hash },
    })
    return toSignInOutcome(output, request.username)
  },

  /** Answers a NEW_PASSWORD_REQUIRED challenge with a new password. */
  setNewPassword: async (instance: string, request: NewPasswordRequest): Promise<SignInOutcome> => {
    const hash = await secretHashParameter(
      instance,
      request.pool,
      request.clientId,
      request.username,
    )
    const output = await call<AuthOutput>(instance, cognitoService, "RespondToAuthChallenge", {
      ClientId: request.clientId,
      ChallengeName: "NEW_PASSWORD_REQUIRED",
      Session: request.session,
      ChallengeResponses: {
        USERNAME: request.username,
        NEW_PASSWORD: request.newPassword,
        ...hash,
      },
    })
    return toSignInOutcome(output, request.username)
  },
}

// --- SES ---

/** What an email identity is: one address, or a whole domain. */
export type SesIdentityType = "EMAIL_ADDRESS" | "DOMAIN" | "MANAGED_DOMAIN"

/** An email identity as the list shows it. */
export type SesIdentity = {
  name: string
  type: SesIdentityType
  /** PENDING, SUCCESS, FAILED, TEMPORARY_FAILURE or NOT_STARTED. */
  verificationStatus: string
  sendingEnabled: boolean
}

/** One Easy DKIM CNAME record a domain's owner publishes so SES can verify it. */
export type SesDkimRecord = { name: string; value: string }

/** One email identity, with what its verification is waiting on. */
export type SesIdentityDetails = {
  name: string
  type: SesIdentityType
  verificationStatus: string
  verifiedForSending: boolean
  /** Why the last search for the identity's DNS records failed, if it did. */
  verificationError?: string
  lastChecked?: string
  dkimStatus: string
  dkimSigningEnabled: boolean
  /** The CNAME records to add to the domain's DNS; empty for an address. */
  dkimRecords: SesDkimRecord[]
  mailFromDomain?: string
  mailFromStatus?: string
  /** Policy name to policy document (JSON). */
  policies: Record<string, string>
}

/** A Simple (not raw, not templated) email to send. */
export type SesEmail = {
  from: string
  to: string[]
  subject: string
  text: string
  html?: string
}

/** The account's sending limits and switches. */
export type SesAccount = {
  sendingEnabled: boolean
  productionAccessEnabled: boolean
  /** The review of a production access request: PENDING, GRANTED, DENIED or FAILED. */
  productionAccessReview?: string
  enforcementStatus: string
  max24HourSend: number
  maxSendRate: number
  sentLast24Hours: number
  /** BOUNCE and COMPLAINT: why SES adds an address to the suppression list on its own. */
  suppressedReasons: string[]
}

/** Why an address is on the account's suppression list. */
export const sesSuppressionReasons = ["BOUNCE", "COMPLAINT"] as const

export type SesSuppressionReason = (typeof sesSuppressionReasons)[number]

/** An address SES won't send to. */
export type SesSuppressedDestination = {
  email: string
  reason: string
  updated: string
}

// The parts of SES v2's outputs the UI reads.
type SesListIdentitiesOutput = {
  EmailIdentities:
    | {
        IdentityName: string
        IdentityType: SesIdentityType
        VerificationStatus: string | null
        SendingEnabled: boolean | null
      }[]
    | null
  NextToken: string | null
}
type SesGetIdentityOutput = {
  IdentityType: SesIdentityType
  VerificationStatus: string | null
  VerifiedForSendingStatus: boolean | null
  VerificationInfo: { ErrorType: string | null; LastCheckedTimestamp: string | null } | null
  DkimAttributes: {
    Status: string | null
    SigningEnabled: boolean | null
    Tokens: string[] | null
  } | null
  MailFromAttributes: { MailFromDomain: string | null; MailFromDomainStatus: string | null } | null
  Policies: Record<string, string> | null
}
type SesGetAccountOutput = {
  SendingEnabled: boolean | null
  ProductionAccessEnabled: boolean | null
  EnforcementStatus: string | null
  Details: { ReviewDetails: { Status: string | null } | null } | null
  SendQuota: { Max24HourSend: number; MaxSendRate: number; SentLast24Hours: number } | null
  SuppressionAttributes: { SuppressedReasons: string[] | null } | null
}
type SesListSuppressedOutput = {
  SuppressedDestinationSummaries:
    | { EmailAddress: string; Reason: string; LastUpdateTime: string }[]
    | null
  NextToken: string | null
}

/** The CNAME records Easy DKIM asks a domain to publish, one per token. */
function dkimRecords(type: SesIdentityType, domain: string, tokens: string[]): SesDkimRecord[] {
  // An address shares its domain's DKIM setup; its records belong to the domain's page.
  if (type === "EMAIL_ADDRESS") {
    return []
  }
  return tokens.map((token) => ({
    name: `${token}._domainkey.${domain}`,
    value: `${token}.dkim.amazonses.com`,
  }))
}

/** The hosted zone that answers for a domain: the one with the longest matching name. */
function zoneForDomain(zones: HostedZone[], domain: string): HostedZone | undefined {
  const name = `${domain.toLowerCase()}.`
  const matching = zones.filter((z) => name === z.name || name.endsWith(`.${z.name}`))
  return matching.sort((a, b) => b.name.length - a.name.length)[0]
}

export const ses = {
  /** Every email identity, sorted by name. */
  listIdentities: async (instance: string): Promise<SesIdentity[]> => {
    const identities: SesIdentity[] = []
    let token: string | undefined
    do {
      const output: SesListIdentitiesOutput = await call(instance, "sesv2", "ListEmailIdentities", {
        ...(token ? { NextToken: token } : {}),
      })
      for (const i of output.EmailIdentities ?? []) {
        identities.push({
          name: i.IdentityName,
          type: i.IdentityType,
          verificationStatus: i.VerificationStatus ?? "",
          sendingEnabled: i.SendingEnabled ?? false,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return identities.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One email identity, by its address or domain. */
  getIdentity: async (instance: string, identity: string): Promise<SesIdentityDetails> => {
    const output = await call<SesGetIdentityOutput>(instance, "sesv2", "GetEmailIdentity", {
      EmailIdentity: identity,
    })
    const tokens = output.DkimAttributes?.Tokens ?? []
    return {
      name: identity,
      type: output.IdentityType,
      verificationStatus: output.VerificationStatus ?? "",
      verifiedForSending: output.VerifiedForSendingStatus ?? false,
      verificationError: output.VerificationInfo?.ErrorType || undefined,
      lastChecked: output.VerificationInfo?.LastCheckedTimestamp ?? undefined,
      dkimStatus: output.DkimAttributes?.Status ?? "",
      dkimSigningEnabled: output.DkimAttributes?.SigningEnabled ?? false,
      dkimRecords: dkimRecords(output.IdentityType, identity, tokens),
      mailFromDomain: output.MailFromAttributes?.MailFromDomain ?? undefined,
      mailFromStatus: output.MailFromAttributes?.MailFromDomainStatus || undefined,
      policies: output.Policies ?? {},
    }
  },

  /** Starts verifying an email address or a domain. */
  createIdentity: (instance: string, identity: string) =>
    call(instance, "sesv2", "CreateEmailIdentity", { EmailIdentity: identity }),

  /** Deletes an email identity. */
  deleteIdentity: (instance: string, identity: string) =>
    call(instance, "sesv2", "DeleteEmailIdentity", { EmailIdentity: identity }),

  /**
   * Adds a domain's DKIM CNAME records to the instance's Route 53 hosted zone
   * that answers for it, which is where the emulator looks for them. Resolves
   * to the zone's name; fails when there is no such zone.
   */
  publishDkimRecords: async (instance: string, identity: SesIdentityDetails): Promise<string> => {
    const zones = await route53.listHostedZones(instance)
    const zone = zoneForDomain(zones, identity.name)
    if (!zone) {
      throw new Error(`No Route 53 hosted zone on ${instance} answers for ${identity.name}.`)
    }
    for (const record of identity.dkimRecords) {
      await route53.upsertRecord(instance, zone.id, {
        name: record.name,
        type: "CNAME",
        ttl: 300,
        values: [record.value],
      })
    }
    return zone.name
  },

  /** Sends a Simple email and resolves to the message ID SES assigned. */
  sendEmail: async (instance: string, email: SesEmail): Promise<string> => {
    const output = await call<{ MessageId: string }>(instance, "sesv2", "SendEmail", {
      FromEmailAddress: email.from,
      Destination: { ToAddresses: email.to },
      Content: {
        Simple: {
          Subject: { Data: email.subject },
          Body: {
            Text: { Data: email.text },
            ...(email.html ? { Html: { Data: email.html } } : {}),
          },
        },
      },
    })
    return output.MessageId
  },

  /** The account's sending limits and switches. */
  getAccount: async (instance: string): Promise<SesAccount> => {
    const output = await call<SesGetAccountOutput>(instance, "sesv2", "GetAccount")
    return {
      sendingEnabled: output.SendingEnabled ?? false,
      productionAccessEnabled: output.ProductionAccessEnabled ?? false,
      productionAccessReview: output.Details?.ReviewDetails?.Status ?? undefined,
      enforcementStatus: output.EnforcementStatus ?? "",
      max24HourSend: output.SendQuota?.Max24HourSend ?? 0,
      maxSendRate: output.SendQuota?.MaxSendRate ?? 0,
      // Math.abs: the emulator reports a fresh account's count as -0.
      sentLast24Hours: Math.abs(output.SendQuota?.SentLast24Hours ?? 0),
      suppressedReasons: output.SuppressionAttributes?.SuppressedReasons ?? [],
    }
  },

  /** Asks to leave the sandbox, so mail can go to addresses that aren't verified identities. */
  requestProductionAccess: (instance: string) =>
    call(instance, "sesv2", "PutAccountDetails", {
      MailType: "TRANSACTIONAL",
      WebsiteURL: "https://example.com",
      UseCaseDescription: "Testing against a local emulator.",
      ProductionAccessEnabled: true,
    }),

  /** Every address on the account's suppression list, newest first. */
  listSuppressedDestinations: async (instance: string): Promise<SesSuppressedDestination[]> => {
    const destinations: SesSuppressedDestination[] = []
    let token: string | undefined
    do {
      const output: SesListSuppressedOutput = await call(
        instance,
        "sesv2",
        "ListSuppressedDestinations",
        { ...(token ? { NextToken: token } : {}) },
      )
      for (const d of output.SuppressedDestinationSummaries ?? []) {
        destinations.push({ email: d.EmailAddress, reason: d.Reason, updated: d.LastUpdateTime })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return destinations.sort((a, b) => b.updated.localeCompare(a.updated))
  },

  /** Adds an address to the suppression list, or changes its reason. */
  putSuppressedDestination: (instance: string, email: string, reason: SesSuppressionReason) =>
    call(instance, "sesv2", "PutSuppressedDestination", { EmailAddress: email, Reason: reason }),

  /** Removes an address from the suppression list. */
  deleteSuppressedDestination: (instance: string, email: string) =>
    call(instance, "sesv2", "DeleteSuppressedDestination", { EmailAddress: email }),
}

// --- ECR ---

/** Amazon ECR's service ID. */
const ecrService = "ecr"

/** Whether a tag can move to another image (MUTABLE) or never (IMMUTABLE). */
export const ecrTagMutabilities = ["MUTABLE", "IMMUTABLE"] as const

export type EcrTagMutability = (typeof ecrTagMutabilities)[number]

/** How a repository's images are encrypted at rest: S3-managed keys, or a KMS key. */
export const ecrEncryptionTypes = ["AES256", "KMS"] as const

export type EcrEncryptionType = (typeof ecrEncryptionTypes)[number]

/** A repository as the list and its page show it. */
export type EcrRepository = {
  name: string
  arn: string
  uri: string
  tagMutability: string
  scanOnPush: boolean
  encryptionType: string
  /** Set when encryptionType is KMS and a key was named. */
  kmsKey?: string
  created: string
}

/** What the create form sends. kmsKey is used only with KMS, and may be left empty. */
export type EcrNewRepository = {
  name: string
  tagMutability: EcrTagMutability
  scanOnPush: boolean
  encryptionType: EcrEncryptionType
  kmsKey: string
}

/** One image in a repository: its digest, its tags (none when untagged) and its size. */
export type EcrImage = {
  digest: string
  tags: string[]
  sizeBytes: number
  pushedAt: string
  /** The scan's status, when the image was scanned. */
  scanStatus?: string
}

/** A repository's lifecycle policy, and when ECR last ran it. */
export type EcrLifecyclePolicy = {
  text: string
  lastEvaluated?: string
}

/** One image a lifecycle policy preview would act on. */
export type EcrPreviewResult = {
  digest: string
  tags: string[]
  pushedAt: string
  action: string
  rulePriority: number
}

/** A lifecycle policy preview: IN_PROGRESS until ECR has evaluated it, then COMPLETE (or FAILED). */
export type EcrLifecyclePreview = {
  status: string
  policyText: string
  expiringCount: number
  results: EcrPreviewResult[]
}

// The parts of ECR's outputs the UI reads, as the engine encodes them.
type EcrRepositoryJson = {
  RepositoryName: string
  RepositoryArn: string
  RepositoryUri: string
  ImageTagMutability: string | null
  ImageScanningConfiguration: { ScanOnPush: boolean } | null
  EncryptionConfiguration: { EncryptionType: string; KmsKey: string | null } | null
  CreatedAt: string
}
type EcrDescribeRepositoriesOutput = {
  Repositories: EcrRepositoryJson[] | null
  NextToken: string | null
}
type EcrImageDetailJson = {
  ImageDigest: string
  ImageTags: string[] | null
  ImageSizeInBytes: number | null
  ImagePushedAt: string | null
  ImageScanStatus: { Status: string | null } | null
}
type EcrDescribeImagesOutput = {
  ImageDetails: EcrImageDetailJson[] | null
  NextToken: string | null
}
type EcrImageFailureJson = {
  FailureCode: string | null
  FailureReason: string | null
}
type EcrBatchDeleteImageOutput = { Failures: EcrImageFailureJson[] | null }
type EcrGetLifecyclePolicyOutput = {
  LifecyclePolicyText: string
  LastEvaluatedAt: string | null
}
type EcrGetLifecyclePolicyPreviewOutput = {
  Status: string | null
  LifecyclePolicyText: string | null
  Summary: { ExpiringImageTotalCount: number | null } | null
  PreviewResults:
    | {
        ImageDigest: string
        ImageTags: string[] | null
        ImagePushedAt: string | null
        Action: { Type: string | null } | null
        AppliedRulePriority: number | null
      }[]
    | null
  NextToken: string | null
}
type EcrGetRepositoryPolicyOutput = { PolicyText: string }
type EcrBatchCheckLayerAvailabilityOutput = {
  Layers: { LayerDigest: string; LayerAvailability: string | null }[] | null
}
type EcrInitiateLayerUploadOutput = { UploadId: string }

/** The error codes ECR answers with when a repository has no such policy or preview. */
const ecrNotFoundCodes = [
  "LifecyclePolicyNotFoundException",
  "LifecyclePolicyPreviewNotFoundException",
  "RepositoryPolicyNotFoundException",
]

/** Whether an error only says the policy or preview asked for doesn't exist. */
function isEcrNotFound(err: unknown): boolean {
  return err instanceof EngineError && ecrNotFoundCodes.includes(err.code ?? "")
}

function toEcrRepository(r: EcrRepositoryJson): EcrRepository {
  return {
    name: r.RepositoryName,
    arn: r.RepositoryArn,
    uri: r.RepositoryUri,
    tagMutability: r.ImageTagMutability ?? "MUTABLE",
    scanOnPush: r.ImageScanningConfiguration?.ScanOnPush ?? false,
    encryptionType: r.EncryptionConfiguration?.EncryptionType ?? "AES256",
    kmsKey: r.EncryptionConfiguration?.KmsKey ?? undefined,
    created: r.CreatedAt,
  }
}

function toEcrImage(i: EcrImageDetailJson): EcrImage {
  return {
    digest: i.ImageDigest,
    tags: i.ImageTags ?? [],
    sizeBytes: i.ImageSizeInBytes ?? 0,
    pushedAt: i.ImagePushedAt ?? "",
    scanStatus: i.ImageScanStatus?.Status ?? undefined,
  }
}

/** A blob's content digest, as image manifests name blobs: sha256:<hex>. */
async function sha256Digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `sha256:${hex}`
}

/** One blob of an image: its bytes, digest and media type, for a manifest to reference. */
type EcrBlob = { bytes: Uint8Array<ArrayBuffer>; digest: string; mediaType: string }

/** The OCI media types of the test image's manifest, config and layer. */
const ociManifestType = "application/vnd.oci.image.manifest.v1+json"
const ociConfigType = "application/vnd.oci.image.config.v1+json"
const ociLayerType = "application/vnd.oci.image.layer.v1.tar"

/**
 * The test image's blobs: one layer, an empty tar archive (two 512-byte blocks
 * of zeros), and a config naming it. The config carries the push time, so each
 * push is a new image and a tag pushed again moves to it.
 */
async function ecrTestImageBlobs(): Promise<{ config: EcrBlob; layer: EcrBlob }> {
  const layerBytes = new Uint8Array(1024)
  const layerDigest = await sha256Digest(layerBytes)
  const config = {
    created: new Date().toISOString(),
    architecture: "amd64",
    os: "linux",
    config: {},
    rootfs: { type: "layers", diff_ids: [layerDigest] },
    history: [{ created_by: "Slipwork: a test image pushed through the ECR API" }],
  }
  const configBytes = new TextEncoder().encode(JSON.stringify(config))
  return {
    config: {
      bytes: configBytes,
      digest: await sha256Digest(configBytes),
      mediaType: ociConfigType,
    },
    layer: { bytes: layerBytes, digest: layerDigest, mediaType: ociLayerType },
  }
}

export const ecr = {
  /** Every repository, following NextToken. */
  listRepositories: async (instance: string): Promise<EcrRepository[]> => {
    const repositories: EcrRepository[] = []
    let token: string | undefined
    do {
      const output = await call<EcrDescribeRepositoriesOutput>(
        instance,
        ecrService,
        "DescribeRepositories",
        { MaxResults: 1000, ...(token ? { NextToken: token } : {}) },
      )
      repositories.push(...(output.Repositories ?? []).map(toEcrRepository))
      token = output.NextToken ?? undefined
    } while (token)
    return repositories
  },

  /** One repository, by name. */
  getRepository: async (instance: string, repository: string): Promise<EcrRepository> => {
    const output = await call<EcrDescribeRepositoriesOutput>(
      instance,
      ecrService,
      "DescribeRepositories",
      { RepositoryNames: [repository] },
    )
    const found = output.Repositories?.[0]
    if (!found) {
      throw new Error(`No repository named ${repository}`)
    }
    return toEcrRepository(found)
  },

  /** Creates a repository. */
  createRepository: (instance: string, repository: EcrNewRepository) => {
    const kms = repository.encryptionType === "KMS"
    const kmsKey = repository.kmsKey.trim()
    return call(instance, ecrService, "CreateRepository", {
      RepositoryName: repository.name,
      ImageTagMutability: repository.tagMutability,
      ImageScanningConfiguration: { ScanOnPush: repository.scanOnPush },
      EncryptionConfiguration: {
        EncryptionType: repository.encryptionType,
        ...(kms && kmsKey ? { KmsKey: kmsKey } : {}),
      },
    })
  },

  /** Deletes a repository; with force, its images too (ECR refuses one with images otherwise). */
  deleteRepository: (instance: string, repository: string, force: boolean) =>
    call(instance, ecrService, "DeleteRepository", { RepositoryName: repository, Force: force }),

  /** Every image in a repository, following NextToken. */
  listImages: async (instance: string, repository: string): Promise<EcrImage[]> => {
    const images: EcrImage[] = []
    let token: string | undefined
    do {
      const output = await call<EcrDescribeImagesOutput>(instance, ecrService, "DescribeImages", {
        RepositoryName: repository,
        MaxResults: 1000,
        ...(token ? { NextToken: token } : {}),
      })
      images.push(...(output.ImageDetails ?? []).map(toEcrImage))
      token = output.NextToken ?? undefined
    } while (token)
    return images
  },

  /**
   * Deletes one image, by digest, with every tag on it. BatchDeleteImage reports
   * a failure in its output rather than failing, so a failure is thrown here.
   */
  deleteImage: async (instance: string, repository: string, digest: string) => {
    const output = await call<EcrBatchDeleteImageOutput>(instance, ecrService, "BatchDeleteImage", {
      RepositoryName: repository,
      ImageIds: [{ ImageDigest: digest }],
    })
    const failure = output.Failures?.[0]
    if (failure) {
      throw new Error(failure.FailureReason ?? failure.FailureCode ?? "The image wasn't deleted")
    }
  },

  /**
   * Pushes a tiny test image through ECR's own API, as Docker would but
   * without it: each blob that the repository doesn't hold yet goes up through
   * InitiateLayerUpload, UploadLayerPart and CompleteLayerUpload, then PutImage
   * stores a manifest referencing them under the tag.
   */
  pushTestImage: async (instance: string, repository: string, tag: string) => {
    const { config, layer } = await ecrTestImageBlobs()
    const blobs = [config, layer]
    const check = await call<EcrBatchCheckLayerAvailabilityOutput>(
      instance,
      ecrService,
      "BatchCheckLayerAvailability",
      { RepositoryName: repository, LayerDigests: blobs.map((blob) => blob.digest) },
    )
    const held = (check.Layers ?? [])
      .filter((l) => l.LayerAvailability === "AVAILABLE")
      .map((l) => l.LayerDigest)
    for (const blob of blobs) {
      if (held.includes(blob.digest)) continue
      await uploadEcrBlob(instance, repository, blob)
    }
    const manifest = {
      schemaVersion: 2,
      mediaType: ociManifestType,
      config: { mediaType: config.mediaType, digest: config.digest, size: config.bytes.length },
      layers: [{ mediaType: layer.mediaType, digest: layer.digest, size: layer.bytes.length }],
    }
    return call(instance, ecrService, "PutImage", {
      RepositoryName: repository,
      ImageManifest: JSON.stringify(manifest),
      ImageManifestMediaType: ociManifestType,
      ImageTag: tag,
    })
  },

  /** A repository's lifecycle policy, or null when it has none. */
  getLifecyclePolicy: async (
    instance: string,
    repository: string,
  ): Promise<EcrLifecyclePolicy | null> => {
    try {
      const output = await call<EcrGetLifecyclePolicyOutput>(
        instance,
        ecrService,
        "GetLifecyclePolicy",
        { RepositoryName: repository },
      )
      return {
        text: output.LifecyclePolicyText,
        lastEvaluated: output.LastEvaluatedAt ?? undefined,
      }
    } catch (err) {
      if (isEcrNotFound(err)) return null
      throw err
    }
  },

  /** Creates or replaces a repository's lifecycle policy. */
  putLifecyclePolicy: (instance: string, repository: string, text: string) =>
    call(instance, ecrService, "PutLifecyclePolicy", {
      RepositoryName: repository,
      LifecyclePolicyText: text,
    }),

  /** Removes a repository's lifecycle policy; its images stay. */
  deleteLifecyclePolicy: (instance: string, repository: string) =>
    call(instance, ecrService, "DeleteLifecyclePolicy", { RepositoryName: repository }),

  /** Starts a preview of what a lifecycle policy would expire now; it deletes nothing. */
  startLifecyclePreview: (instance: string, repository: string, text: string) =>
    call(instance, ecrService, "StartLifecyclePolicyPreview", {
      RepositoryName: repository,
      LifecyclePolicyText: text,
    }),

  /** The repository's latest lifecycle policy preview, or null when none was started. */
  getLifecyclePreview: async (
    instance: string,
    repository: string,
  ): Promise<EcrLifecyclePreview | null> => {
    const results: EcrPreviewResult[] = []
    let token: string | undefined
    let output: EcrGetLifecyclePolicyPreviewOutput
    try {
      do {
        output = await call<EcrGetLifecyclePolicyPreviewOutput>(
          instance,
          ecrService,
          "GetLifecyclePolicyPreview",
          { RepositoryName: repository, ...(token ? { NextToken: token } : {}) },
        )
        for (const r of output.PreviewResults ?? []) {
          results.push({
            digest: r.ImageDigest,
            tags: r.ImageTags ?? [],
            pushedAt: r.ImagePushedAt ?? "",
            action: r.Action?.Type ?? "",
            rulePriority: r.AppliedRulePriority ?? 0,
          })
        }
        token = output.NextToken ?? undefined
      } while (token)
    } catch (err) {
      if (isEcrNotFound(err)) return null
      throw err
    }
    return {
      status: output.Status ?? "",
      policyText: output.LifecyclePolicyText ?? "",
      expiringCount: output.Summary?.ExpiringImageTotalCount ?? 0,
      results,
    }
  },

  /** A repository's policy document, or null when it has none. */
  getRepositoryPolicy: async (instance: string, repository: string): Promise<string | null> => {
    try {
      const output = await call<EcrGetRepositoryPolicyOutput>(
        instance,
        ecrService,
        "GetRepositoryPolicy",
        { RepositoryName: repository },
      )
      return output.PolicyText
    } catch (err) {
      if (isEcrNotFound(err)) return null
      throw err
    }
  },

  /** Creates or replaces a repository's policy. */
  setRepositoryPolicy: (instance: string, repository: string, text: string) =>
    call(instance, ecrService, "SetRepositoryPolicy", {
      RepositoryName: repository,
      PolicyText: text,
    }),

  /** Removes a repository's policy. */
  deleteRepositoryPolicy: (instance: string, repository: string) =>
    call(instance, ecrService, "DeleteRepositoryPolicy", { RepositoryName: repository }),
}

/** Uploads one blob in a single part, as a layer upload; ECR checks its digest. */
async function uploadEcrBlob(instance: string, repository: string, blob: EcrBlob) {
  const upload = await call<EcrInitiateLayerUploadOutput>(
    instance,
    ecrService,
    "InitiateLayerUpload",
    { RepositoryName: repository },
  )
  await call(instance, ecrService, "UploadLayerPart", {
    RepositoryName: repository,
    UploadId: upload.UploadId,
    PartFirstByte: 0,
    PartLastByte: blob.bytes.length - 1,
    LayerPartBlob: bytesToBase64(blob.bytes.buffer),
  })
  await call(instance, ecrService, "CompleteLayerUpload", {
    RepositoryName: repository,
    UploadId: upload.UploadId,
    LayerDigests: [blob.digest],
  })
}

// --- CloudTrail ---

/** The attributes LookupEvents filters on; it takes at most one at a time. */
export type CloudTrailLookupKey =
  | "EventName"
  | "EventSource"
  | "Username"
  | "ResourceName"
  | "ResourceType"
  | "ReadOnly"
  | "AccessKeyId"

/** What to look up: events since rangeMs ago, matching attribute when one is given. */
export type CloudTrailLookup = {
  attribute?: { key: CloudTrailLookupKey; value: string }
  rangeMs: number
}

/** One event of the event history. */
export type CloudTrailEvent = {
  id: string
  /** When it happened, as an ISO string. */
  time: string
  name: string
  source: string
  username?: string
  /** The resources it named, as "type name" when the type is known. */
  resources: string[]
  /** The whole event, as CloudTrail records it, pretty-printed. */
  json: string
}

/**
 * Where a page of events starts: the time range's start, fixed when the first
 * page is read so every later page continues the same lookup, and its token.
 */
export type CloudTrailPageParam = { startTime?: string; token?: string }

/** One page of events, newest first. */
export type CloudTrailEventPage = {
  events: CloudTrailEvent[]
  /** What reads the next page; undefined on the last. */
  next?: CloudTrailPageParam
}

/** A trail: where it delivers its log files. */
export type Trail = {
  name: string
  arn: string
  bucket: string
  keyPrefix?: string
  multiRegion: boolean
  homeRegion?: string
}

/** Whether a trail is logging, and how its latest delivery went. Times are ISO strings. */
export type TrailStatus = {
  logging: boolean
  latestDelivery?: string
  latestDeliveryError?: string
}

/** What creating a trail takes. */
export type NewTrail = {
  name: string
  bucket: string
  keyPrefix: string
  multiRegion: boolean
  /** Adds the statements CloudTrail needs to the bucket's policy first. */
  allowDelivery: boolean
}

// The parts of CloudTrail's outputs the UI reads, as the engine encodes them.
type CloudTrailLookupEventsOutput = {
  Events:
    | {
        EventId: string
        EventName: string | null
        EventSource: string | null
        EventTime: string | null
        Username: string | null
        Resources: { ResourceType: string | null; ResourceName: string | null }[] | null
        CloudTrailEvent: string | null
      }[]
    | null
  NextToken: string | null
}
type TrailDescribeTrailsOutput = {
  TrailList:
    | {
        Name: string
        TrailARN: string
        S3BucketName: string | null
        S3KeyPrefix: string | null
        IsMultiRegionTrail: boolean | null
        HomeRegion: string | null
      }[]
    | null
}
type TrailStatusOutput = {
  IsLogging: boolean | null
  LatestDeliveryTime: string | null
  LatestDeliveryError: string | null
}
type TrailBucketPolicyOutput = { Policy: string | null }

/** The event as CloudTrail records it, pretty-printed; as given when it isn't JSON. */
function prettyCloudTrailEvent(text: string | null): string {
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
function trailLogsFolder(keyPrefix: string | undefined): string {
  const prefix = keyPrefix ? `${keyPrefix}/` : ""
  return `${prefix}AWSLogs/`
}

/** The last folder, by name, directly under prefix; undefined when there's none. */
async function lastTrailFolder(
  instance: string,
  bucket: string,
  prefix: string,
): Promise<string | undefined> {
  const folders: string[] = []
  let token: string | undefined
  do {
    const page = await s3.listObjects(instance, bucket, prefix, token)
    folders.push(...page.prefixes)
    token = page.nextToken
  } while (token)
  return folders.sort().at(-1)
}

export const cloudTrail = {
  /**
   * One page of the event history, newest first. With no start time in page,
   * the range starts rangeMs before now.
   */
  lookupEvents: async (
    instance: string,
    lookup: CloudTrailLookup,
    page: CloudTrailPageParam,
  ): Promise<CloudTrailEventPage> => {
    const startTime = page.startTime ?? new Date(Date.now() - lookup.rangeMs).toISOString()
    const attribute = lookup.attribute
    const input = {
      StartTime: startTime,
      MaxResults: 50,
      ...(attribute
        ? { LookupAttributes: [{ AttributeKey: attribute.key, AttributeValue: attribute.value }] }
        : {}),
      ...(page.token ? { NextToken: page.token } : {}),
    }
    const output = await call<CloudTrailLookupEventsOutput>(
      instance,
      "cloudtrail",
      "LookupEvents",
      input,
    )
    const events = (output.Events ?? []).map((e) => ({
      id: e.EventId,
      time: e.EventTime ?? "",
      name: e.EventName ?? "",
      source: e.EventSource ?? "",
      username: e.Username ?? undefined,
      resources: (e.Resources ?? []).map((r) =>
        [r.ResourceType, r.ResourceName].filter((part) => part).join(" "),
      ),
      json: prettyCloudTrailEvent(e.CloudTrailEvent),
    }))
    const token = output.NextToken ?? undefined
    return { events, next: token ? { startTime, token } : undefined }
  },

  /** Every trail, by name. */
  listTrails: async (instance: string): Promise<Trail[]> => {
    const output = await call<TrailDescribeTrailsOutput>(instance, "cloudtrail", "DescribeTrails")
    const trails = (output.TrailList ?? []).map((t) => ({
      name: t.Name,
      arn: t.TrailARN,
      bucket: t.S3BucketName ?? "",
      keyPrefix: t.S3KeyPrefix ?? undefined,
      multiRegion: t.IsMultiRegionTrail ?? false,
      homeRegion: t.HomeRegion ?? undefined,
    }))
    return trails.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Whether a trail is logging, and its latest delivery. */
  trailStatus: async (instance: string, name: string): Promise<TrailStatus> => {
    const output = await call<TrailStatusOutput>(instance, "cloudtrail", "GetTrailStatus", {
      Name: name,
    })
    return {
      logging: output.IsLogging ?? false,
      latestDelivery: output.LatestDeliveryTime ?? undefined,
      latestDeliveryError: output.LatestDeliveryError ?? undefined,
    }
  },

  /**
   * Adds the statements CloudTrail needs to a bucket's policy: checking the
   * bucket's ACL, and writing log files under [prefix/]AWSLogs/. Each is added
   * only once, by its action and resource; the policy's other statements are kept.
   */
  allowTrailDelivery: async (instance: string, bucket: string, keyPrefix: string) => {
    let current: string | null = null
    try {
      const output = await call<TrailBucketPolicyOutput>(instance, "s3", "GetBucketPolicy", {
        Bucket: bucket,
      })
      current = output.Policy
    } catch (err) {
      if (!hasCode(err, "NoSuchBucketPolicy")) {
        throw err
      }
    }
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const logFiles = `arn:aws:s3:::${bucket}/${trailLogsFolder(keyPrefix)}*`
    const wanted: PolicyStatement[] = [
      {
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:GetBucketAcl",
        Resource: `arn:aws:s3:::${bucket}`,
      },
      {
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:PutObject",
        Resource: logFiles,
        Condition: { StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" } },
      },
    ]
    const missing = wanted.filter(
      (w) => !statements.some((s) => s.Action === w.Action && s.Resource === w.Resource),
    )
    if (missing.length === 0) {
      return
    }
    await call(instance, "s3", "PutBucketPolicy", {
      Bucket: bucket,
      Policy: JSON.stringify({ ...policy, Statement: [...statements, ...missing] }),
    })
  },

  /** Creates a trail, first letting it write to its bucket when allowDelivery is set. */
  createTrail: async (instance: string, trail: NewTrail) => {
    const keyPrefix = trail.keyPrefix.trim()
    if (trail.allowDelivery) {
      await cloudTrail.allowTrailDelivery(instance, trail.bucket, keyPrefix)
    }
    await call(instance, "cloudtrail", "CreateTrail", {
      Name: trail.name,
      S3BucketName: trail.bucket,
      IsMultiRegionTrail: trail.multiRegion,
      ...(keyPrefix ? { S3KeyPrefix: keyPrefix } : {}),
    })
  },

  /** Starts or stops a trail's logging. */
  setLogging: (instance: string, name: string, logging: boolean) =>
    call(instance, "cloudtrail", logging ? "StartLogging" : "StopLogging", { Name: name }),

  deleteTrail: (instance: string, name: string) =>
    call(instance, "cloudtrail", "DeleteTrail", { Name: name }),

  /**
   * The key of the newest log file a trail wrote, or undefined before its
   * first. Files sit under AWSLogs/<account>/CloudTrail/<region>/<year>/<month>/<day>/,
   * so the last folder at each level holds the newest.
   */
  latestLogFile: async (instance: string, trail: Trail): Promise<string | undefined> => {
    const account = await lastTrailFolder(instance, trail.bucket, trailLogsFolder(trail.keyPrefix))
    if (!account) {
      return undefined
    }
    let folder: string | undefined = `${account}CloudTrail/`
    // Four levels down: region, year, month and day.
    for (let level = 0; level < 4; level++) {
      folder = await lastTrailFolder(instance, trail.bucket, folder)
      if (!folder) {
        return undefined
      }
    }
    let newest: S3Object | undefined
    let token: string | undefined
    do {
      const page = await s3.listObjects(instance, trail.bucket, folder, token)
      for (const file of page.objects) {
        if (!newest || file.modified > newest.modified) {
          newest = file
        }
      }
      token = page.nextToken
    } while (token)
    return newest?.key
  },
}

// --- API Gateway ---

/** An API as the list and its page show it. */
export type ApiGatewayApi = {
  id: string
  name: string
  /** HTTP or WEBSOCKET. */
  protocol: string
  /** The address API Gateway serves the API at; a stage's invoke URL starts with it. */
  endpoint: string
  description: string
  created: string
  /** The API's CORS settings; undefined while CORS is off. */
  cors?: ApiCors
}

/** An API's CORS settings: what browsers on other origins may send. */
export type ApiCors = {
  allowOrigins: string[]
  allowMethods: string[]
  allowHeaders: string[]
}

/** What the create form sends: CORS is on when allowOrigins holds an origin. */
export type NewApiGatewayApi = {
  name: string
  description?: string
  allowOrigins: string[]
  /** Also create the $default stage, deploying each change on its own. */
  defaultStage: boolean
}

/** A route: which requests it matches (its route key) and the integration that answers them. */
export type ApiRoute = {
  id: string
  /** "GET /hello", "ANY /items/{id}", or "$default" for every request no other route matches. */
  key: string
  /** The ID of the integration the route sends requests to; undefined when it has none. */
  integrationId?: string
  /** NONE, JWT, AWS_IAM or CUSTOM. */
  authorization: string
}

/** What the route form sends. */
export type ApiRouteInput = { key: string; integrationId?: string }

/** An integration: what answers a route's requests. */
export type ApiIntegration = {
  id: string
  /** AWS_PROXY (a Lambda function), HTTP_PROXY (a URL), and so on. */
  type: string
  /** The function's ARN, or the URL. */
  uri: string
  method: string
  payloadFormat: string
}

/** What the integration form sends: a Lambda function, or a URL. */
export type NewApiIntegration =
  | { type: "lambda"; functionArn: string; allowInvoke: boolean }
  | { type: "http"; url: string }

/** A stage: a named snapshot of the API that serves requests. */
export type ApiStage = {
  name: string
  autoDeploy: boolean
  /** The deployment the stage serves; undefined until it has one. */
  deploymentId?: string
  lastUpdated: string
  statusMessage: string
}

/** A deployment: one snapshot of the API's routes and integrations. */
export type ApiDeployment = {
  id: string
  status: string
  autoDeployed: boolean
  created: string
  description: string
}

/** The stage that serves the API's root: its invoke URL has no stage name in it. */
export const apiDefaultStage = "$default"

/** The route key that matches every request no other route matches. */
export const apiDefaultRouteKey = "$default"

/** The HTTP methods a route key can start with; ANY matches all of them. */
export const apiRouteMethods = [
  "ANY",
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const

// The parts of API Gateway's outputs the UI reads, as the engine encodes them.
type ApiJson = {
  ApiId: string
  Name: string
  ProtocolType: string
  ApiEndpoint: string | null
  Description: string | null
  CreatedDate: string | null
  CorsConfiguration: {
    AllowOrigins: string[] | null
    AllowMethods: string[] | null
    AllowHeaders: string[] | null
  } | null
}
type ApiRouteJson = {
  RouteId: string
  RouteKey: string
  Target: string | null
  AuthorizationType: string | null
}
type ApiIntegrationJson = {
  IntegrationId: string
  IntegrationType: string
  IntegrationUri: string | null
  IntegrationMethod: string | null
  PayloadFormatVersion: string | null
}
type ApiStageJson = {
  StageName: string
  AutoDeploy: boolean | null
  DeploymentId: string | null
  LastUpdatedDate: string | null
  LastDeploymentStatusMessage: string | null
}
type ApiDeploymentJson = {
  DeploymentId: string
  DeploymentStatus: string | null
  AutoDeployed: boolean | null
  CreatedDate: string | null
  Description: string | null
}
type ApiPageJson<T> = { Items: T[] | null; NextToken: string | null }

/** A route's Target names its integration as integrations/<id>. */
const apiIntegrationPrefix = "integrations/"

/** The Lambda permission API Gateway needs to invoke a function. */
const apiInvokeAction = "lambda:InvokeFunction"

/** Who invokes the function: API Gateway. */
const apiGatewayPrincipal = "apigateway.amazonaws.com"

/** Every item of one API Gateway list operation, following NextToken. */
async function listApiGatewayPages<T>(
  instance: string,
  operation: string,
  input: object,
): Promise<T[]> {
  const items: T[] = []
  let token: string | undefined
  do {
    const output: ApiPageJson<T> = await call(instance, "apigatewayv2", operation, {
      ...input,
      ...(token ? { NextToken: token } : {}),
    })
    items.push(...(output.Items ?? []))
    token = output.NextToken ?? undefined
  } while (token)
  return items
}

function toApi(a: ApiJson): ApiGatewayApi {
  const cors = a.CorsConfiguration
  return {
    id: a.ApiId,
    name: a.Name,
    protocol: a.ProtocolType,
    endpoint: a.ApiEndpoint ?? "",
    description: a.Description ?? "",
    created: a.CreatedDate ?? "",
    cors: cors
      ? {
          allowOrigins: cors.AllowOrigins ?? [],
          allowMethods: cors.AllowMethods ?? [],
          allowHeaders: cors.AllowHeaders ?? [],
        }
      : undefined,
  }
}

function toRoute(r: ApiRouteJson): ApiRoute {
  const target = r.Target ?? ""
  const integrationId = target.startsWith(apiIntegrationPrefix)
    ? target.slice(apiIntegrationPrefix.length)
    : undefined
  return {
    id: r.RouteId,
    key: r.RouteKey,
    integrationId,
    authorization: r.AuthorizationType ?? "NONE",
  }
}

function toIntegration(i: ApiIntegrationJson): ApiIntegration {
  return {
    id: i.IntegrationId,
    type: i.IntegrationType,
    uri: i.IntegrationUri ?? "",
    method: i.IntegrationMethod ?? "",
    payloadFormat: i.PayloadFormatVersion ?? "",
  }
}

function toStage(s: ApiStageJson): ApiStage {
  return {
    name: s.StageName,
    autoDeploy: s.AutoDeploy ?? false,
    deploymentId: s.DeploymentId ?? undefined,
    lastUpdated: s.LastUpdatedDate ?? "",
    statusMessage: s.LastDeploymentStatusMessage ?? "",
  }
}

function toDeployment(d: ApiDeploymentJson): ApiDeployment {
  return {
    id: d.DeploymentId,
    status: d.DeploymentStatus ?? "",
    autoDeployed: d.AutoDeployed ?? false,
    created: d.CreatedDate ?? "",
    description: d.Description ?? "",
  }
}

/** The route's Target member for an integration, or null to clear it. */
function routeTarget(integrationId: string | undefined): string | null {
  return integrationId ? `${apiIntegrationPrefix}${integrationId}` : null
}

/** The URL a stage serves the API at: the endpoint, plus the stage's name unless it is $default. */
export function apiInvokeUrl(endpoint: string, stage: string): string {
  if (stage === apiDefaultStage) {
    return endpoint
  }
  return `${endpoint}/${stage}`
}

/**
 * A curl command that sends a request a route matches, at a stage's invoke URL.
 * -k skips the certificate check: the instance's certificate isn't one curl trusts.
 */
export function apiCurlExample(invokeUrl: string, routeKey: string): string {
  if (routeKey === apiDefaultRouteKey) {
    return `curl -k ${invokeUrl}/`
  }
  const [method, path = "/"] = routeKey.split(" ")
  const url = `${invokeUrl}${path}`
  if (method === "GET" || method === "ANY") {
    return `curl -k ${url}`
  }
  return `curl -k -X ${method} ${url}`
}

/**
 * The execute-api ARN that covers every route of an API, for a Lambda
 * permission's SourceArn. Region and account come from the function's ARN
 * (arn:aws:lambda:<region>:<account>:function:<name>), which the API shares.
 */
function apiSourceArn(functionArn: string, apiId: string): string {
  const parts = functionArn.split(":")
  const region = parts[3]
  const account = parts[4]
  return `arn:aws:execute-api:${region}:${account}:${apiId}/*`
}

/** Whether an error is the instance answering with this error code. */
function isApiGatewayError(err: unknown, code: string): boolean {
  return err instanceof EngineError && err.code === code
}

/**
 * Lets API Gateway invoke a function for one API, with a statement in the
 * function's resource policy. A statement already there for this API is kept.
 */
async function allowApiToInvoke(instance: string, functionArn: string, apiId: string) {
  try {
    await call(instance, "lambda", "AddPermission", {
      FunctionName: functionArn,
      StatementId: `apigateway-${apiId}`,
      Action: apiInvokeAction,
      Principal: apiGatewayPrincipal,
      SourceArn: apiSourceArn(functionArn, apiId),
    })
  } catch (err) {
    // An earlier integration of this API already added the statement.
    if (!isApiGatewayError(err, "ResourceConflictException")) {
      throw err
    }
  }
}

export const apiGateway = {
  /** Every API, sorted by name. */
  listApis: async (instance: string): Promise<ApiGatewayApi[]> => {
    const items = await listApiGatewayPages<ApiJson>(instance, "GetApis", {})
    return items.map(toApi).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One API, by its ID. */
  getApi: async (instance: string, apiId: string): Promise<ApiGatewayApi> => {
    const output = await call<ApiJson>(instance, "apigatewayv2", "GetApi", { ApiId: apiId })
    return toApi(output)
  },

  /**
   * Creates an HTTP API and returns its ID. With origins, CORS is on for them,
   * with every method and header allowed. With defaultStage, it also gets the
   * $default stage, which deploys each change on its own.
   */
  createApi: async (instance: string, api: NewApiGatewayApi): Promise<string> => {
    const cors =
      api.allowOrigins.length > 0
        ? { AllowOrigins: api.allowOrigins, AllowMethods: ["*"], AllowHeaders: ["*"] }
        : undefined
    const output = await call<ApiJson>(instance, "apigatewayv2", "CreateApi", {
      Name: api.name,
      ProtocolType: "HTTP",
      ...(api.description ? { Description: api.description } : {}),
      ...(cors ? { CorsConfiguration: cors } : {}),
    })
    if (api.defaultStage) {
      await apiGateway.createStage(instance, output.ApiId, {
        name: apiDefaultStage,
        autoDeploy: true,
      })
    }
    return output.ApiId
  },

  /** Deletes an API with its routes, integrations, stages and deployments. */
  deleteApi: (instance: string, apiId: string) =>
    call(instance, "apigatewayv2", "DeleteApi", { ApiId: apiId }),

  /** Every route of an API, sorted by route key. */
  listRoutes: async (instance: string, apiId: string): Promise<ApiRoute[]> => {
    const items = await listApiGatewayPages<ApiRouteJson>(instance, "GetRoutes", { ApiId: apiId })
    return items.map(toRoute).sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Creates a route, sending its requests to an integration when one is given. */
  createRoute: (instance: string, apiId: string, route: ApiRouteInput) =>
    call(instance, "apigatewayv2", "CreateRoute", {
      ApiId: apiId,
      RouteKey: route.key,
      ...(route.integrationId ? { Target: routeTarget(route.integrationId) } : {}),
    }),

  /** Changes a route's key and integration. */
  updateRoute: (instance: string, apiId: string, routeId: string, route: ApiRouteInput) =>
    call(instance, "apigatewayv2", "UpdateRoute", {
      ApiId: apiId,
      RouteId: routeId,
      RouteKey: route.key,
      // An empty Target takes the route's integration away.
      Target: routeTarget(route.integrationId) ?? "",
    }),

  /** Deletes a route. */
  deleteRoute: (instance: string, apiId: string, routeId: string) =>
    call(instance, "apigatewayv2", "DeleteRoute", { ApiId: apiId, RouteId: routeId }),

  /** Every integration of an API. */
  listIntegrations: async (instance: string, apiId: string): Promise<ApiIntegration[]> => {
    const items = await listApiGatewayPages<ApiIntegrationJson>(instance, "GetIntegrations", {
      ApiId: apiId,
    })
    return items.map(toIntegration)
  },

  /**
   * Creates an integration. A Lambda one is a proxy (payload format 2.0); with
   * allowInvoke, the function's policy first lets API Gateway invoke it for
   * this API. An HTTP one forwards every method to the URL (format 1.0).
   */
  createIntegration: async (instance: string, apiId: string, integration: NewApiIntegration) => {
    if (integration.type === "lambda") {
      if (integration.allowInvoke) {
        await allowApiToInvoke(instance, integration.functionArn, apiId)
      }
      return call(instance, "apigatewayv2", "CreateIntegration", {
        ApiId: apiId,
        IntegrationType: "AWS_PROXY",
        IntegrationUri: integration.functionArn,
        PayloadFormatVersion: "2.0",
      })
    }
    return call(instance, "apigatewayv2", "CreateIntegration", {
      ApiId: apiId,
      IntegrationType: "HTTP_PROXY",
      IntegrationUri: integration.url,
      IntegrationMethod: "ANY",
      PayloadFormatVersion: "1.0",
    })
  },

  /** Deletes an integration; API Gateway refuses while a route uses it. */
  deleteIntegration: (instance: string, apiId: string, integrationId: string) =>
    call(instance, "apigatewayv2", "DeleteIntegration", {
      ApiId: apiId,
      IntegrationId: integrationId,
    }),

  /** Every stage of an API, sorted by name. */
  listStages: async (instance: string, apiId: string): Promise<ApiStage[]> => {
    const items = await listApiGatewayPages<ApiStageJson>(instance, "GetStages", { ApiId: apiId })
    return items.map(toStage).sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates a stage; with autoDeploy, each change to the API is deployed to it on its own. */
  createStage: (instance: string, apiId: string, stage: { name: string; autoDeploy: boolean }) =>
    call(instance, "apigatewayv2", "CreateStage", {
      ApiId: apiId,
      StageName: stage.name,
      AutoDeploy: stage.autoDeploy,
    }),

  /** Deletes a stage; its invoke URL stops answering. */
  deleteStage: (instance: string, apiId: string, stage: string) =>
    call(instance, "apigatewayv2", "DeleteStage", { ApiId: apiId, StageName: stage }),

  /** Every deployment of an API, newest first. */
  listDeployments: async (instance: string, apiId: string): Promise<ApiDeployment[]> => {
    const items = await listApiGatewayPages<ApiDeploymentJson>(instance, "GetDeployments", {
      ApiId: apiId,
    })
    return items.map(toDeployment).sort((a, b) => b.created.localeCompare(a.created))
  },

  /** Deploys the API's routes and integrations as they are now to a stage. */
  deployStage: (instance: string, apiId: string, stage: string, description?: string) =>
    call(instance, "apigatewayv2", "CreateDeployment", {
      ApiId: apiId,
      StageName: stage,
      ...(description ? { Description: description } : {}),
    }),
}

// --- ACM ---

/** The key algorithms the request form offers; RSA_2048 is ACM's default. */
export const acmKeyAlgorithms = ["RSA_2048", "EC_prime256v1"] as const

export type AcmKeyAlgorithm = (typeof acmKeyAlgorithms)[number]

/** A certificate as the list shows it. id is the last part of its ARN. */
export type AcmCertificate = {
  arn: string
  id: string
  domain: string
  /** PENDING_VALIDATION, ISSUED, INACTIVE, EXPIRED, VALIDATION_TIMED_OUT, REVOKED or FAILED. */
  status: string
  /** AMAZON_ISSUED, IMPORTED or PRIVATE. */
  type: string
  inUse: boolean
  notAfter?: string
}

/** The DNS record that proves control of one domain name. */
export type AcmValidationRecord = { name: string; type: string; value: string }

/** How one of a certificate's domain names is being validated. */
export type AcmDomainValidation = {
  domain: string
  /** DNS, EMAIL or HTTP; empty for an imported certificate. */
  method: string
  /** PENDING_VALIDATION, SUCCESS or FAILED. */
  status: string
  record?: AcmValidationRecord
}

/** One certificate, as DescribeCertificate reports it. */
export type AcmCertificateDetails = AcmCertificate & {
  alternativeNames: string[]
  keyAlgorithm: string
  issuer: string
  serial?: string
  notBefore?: string
  created?: string
  issued?: string
  imported?: string
  /** Why a request failed, when its status is FAILED. */
  failureReason?: string
  renewalEligibility: string
  /** The ARNs of the AWS resources that use the certificate. */
  inUseBy: string[]
  validations: AcmDomainValidation[]
}

/** What the request form sends: the names to cover and the key to make. */
export type AcmNewCertificate = {
  domain: string
  alternativeNames: string[]
  keyAlgorithm: AcmKeyAlgorithm
}

/** What the import form sends, each part as PEM text. */
export type AcmImport = {
  certificate: string
  privateKey: string
  chain?: string
}

/** A certificate's PEM text and its chain of trust. */
export type AcmCertificatePem = { certificate: string; chain?: string }

export type AcmTag = { key: string; value: string }

/** Every status, since ListCertificates leaves some out unless asked. */
const acmStatuses = [
  "PENDING_VALIDATION",
  "ISSUED",
  "INACTIVE",
  "EXPIRED",
  "VALIDATION_TIMED_OUT",
  "REVOKED",
  "FAILED",
]

/** Every key type, since ListCertificates lists only RSA keys unless asked. */
const acmKeyTypes = [
  "RSA_1024",
  "RSA_2048",
  "RSA_3072",
  "RSA_4096",
  "EC_prime256v1",
  "EC_secp384r1",
  "EC_secp521r1",
]

// The parts of ACM's outputs the UI reads, as the engine encodes them.
type AcmSummaryJson = {
  CertificateArn: string
  DomainName: string
  Status: string | null
  Type: string | null
  InUse: boolean | null
  NotAfter: string | null
}
type AcmListOutput = {
  CertificateSummaryList: AcmSummaryJson[] | null
  NextToken: string | null
}
type AcmDescribeOutput = {
  Certificate: AcmSummaryJson & {
    SubjectAlternativeNames: string[] | null
    KeyAlgorithm: string | null
    Issuer: string | null
    Serial: string | null
    NotBefore: string | null
    CreatedAt: string | null
    IssuedAt: string | null
    ImportedAt: string | null
    FailureReason: string | null
    RenewalEligibility: string | null
    InUseBy: string[] | null
    DomainValidationOptions:
      | {
          DomainName: string
          ValidationMethod: string | null
          ValidationStatus: string | null
          ResourceRecord: { Name: string; Type: string; Value: string } | null
        }[]
      | null
  }
}
type AcmGetCertificateOutput = { Certificate: string | null; CertificateChain: string | null }
type AcmListTagsOutput = { Tags: { Key: string; Value: string | null }[] | null }

/** A certificate's ID: the last part of its ARN. */
function acmCertificateId(arn: string): string {
  return arn.slice(arn.lastIndexOf("/") + 1)
}

/** One list entry in the UI's shape. */
function acmCertificate(summary: AcmSummaryJson): AcmCertificate {
  return {
    arn: summary.CertificateArn,
    id: acmCertificateId(summary.CertificateArn),
    domain: summary.DomainName,
    status: summary.Status ?? "",
    type: summary.Type ?? "",
    inUse: summary.InUse ?? false,
    notAfter: summary.NotAfter ?? undefined,
  }
}

/** PEM text as base64 of its bytes, the way the engine takes a blob. */
function acmPemBase64(pem: string): string {
  const bytes = new TextEncoder().encode(pem.trim())
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

/** A DNS name without its trailing dot, in lower case. */
function acmBareName(name: string): string {
  return name.toLowerCase().replace(/\.$/, "")
}

/**
 * The public hosted zone that answers for a record name: the one with the
 * longest matching name. A private zone is left out: ACM looks records up in
 * public DNS, so a record there proves nothing.
 */
function acmZoneForRecord(zones: HostedZone[], recordName: string): HostedZone | undefined {
  const name = acmBareName(recordName)
  const matching = zones.filter((z) => {
    const zoneName = acmBareName(z.name)
    return !z.private && (name === zoneName || name.endsWith(`.${zoneName}`))
  })
  return matching.sort((a, b) => b.name.length - a.name.length)[0]
}

export const acm = {
  /** Every certificate, whatever its status or key type, sorted by domain. */
  listCertificates: async (instance: string): Promise<AcmCertificate[]> => {
    const certificates: AcmCertificate[] = []
    let token: string | undefined
    do {
      const output: AcmListOutput = await call(instance, "acm", "ListCertificates", {
        CertificateStatuses: acmStatuses,
        Includes: { keyTypes: acmKeyTypes },
        ...(token ? { NextToken: token } : {}),
      })
      for (const summary of output.CertificateSummaryList ?? []) {
        certificates.push(acmCertificate(summary))
      }
      token = output.NextToken ?? undefined
    } while (token)
    return certificates.sort((a, b) => a.domain.localeCompare(b.domain))
  },

  /** One certificate, by its ID; its ARN comes from the list. */
  describeCertificate: async (instance: string, id: string): Promise<AcmCertificateDetails> => {
    const certificates = await acm.listCertificates(instance)
    const listed = certificates.find((c) => c.id === id)
    if (!listed) {
      throw new Error(`No certificate with ID ${id} on ${instance}.`)
    }
    const output = await call<AcmDescribeOutput>(instance, "acm", "DescribeCertificate", {
      CertificateArn: listed.arn,
    })
    const c = output.Certificate
    return {
      ...acmCertificate(c),
      // DescribeCertificate names the resources instead of saying whether there are any.
      inUse: (c.InUseBy ?? []).length > 0,
      alternativeNames: c.SubjectAlternativeNames ?? [],
      keyAlgorithm: c.KeyAlgorithm ?? "",
      issuer: c.Issuer ?? "",
      serial: c.Serial ?? undefined,
      notBefore: c.NotBefore ?? undefined,
      created: c.CreatedAt ?? undefined,
      issued: c.IssuedAt ?? undefined,
      imported: c.ImportedAt ?? undefined,
      failureReason: c.FailureReason || undefined,
      renewalEligibility: c.RenewalEligibility ?? "",
      inUseBy: c.InUseBy ?? [],
      validations: (c.DomainValidationOptions ?? []).map((v) => ({
        domain: v.DomainName,
        method: v.ValidationMethod ?? "",
        status: v.ValidationStatus ?? "",
        record: v.ResourceRecord
          ? {
              name: v.ResourceRecord.Name,
              type: v.ResourceRecord.Type,
              value: v.ResourceRecord.Value,
            }
          : undefined,
      })),
    }
  },

  /** Requests a public certificate validated by DNS; resolves to its ID. */
  requestCertificate: async (instance: string, request: AcmNewCertificate): Promise<string> => {
    const output = await call<{ CertificateArn: string }>(instance, "acm", "RequestCertificate", {
      DomainName: request.domain,
      ValidationMethod: "DNS",
      KeyAlgorithm: request.keyAlgorithm,
      ...(request.alternativeNames.length > 0
        ? { SubjectAlternativeNames: request.alternativeNames }
        : {}),
    })
    return acmCertificateId(output.CertificateArn)
  },

  /** Imports a certificate and its private key; resolves to its ID. */
  importCertificate: async (instance: string, pems: AcmImport): Promise<string> => {
    const output = await call<{ CertificateArn: string }>(instance, "acm", "ImportCertificate", {
      Certificate: acmPemBase64(pems.certificate),
      PrivateKey: acmPemBase64(pems.privateKey),
      ...(pems.chain ? { CertificateChain: acmPemBase64(pems.chain) } : {}),
    })
    return acmCertificateId(output.CertificateArn)
  },

  /** Deletes a certificate; ACM refuses while an AWS resource uses it. */
  deleteCertificate: (instance: string, arn: string) =>
    call(instance, "acm", "DeleteCertificate", { CertificateArn: arn }),

  /** The certificate and its chain as PEM text; ACM refuses until it's issued. */
  getCertificatePem: async (instance: string, arn: string): Promise<AcmCertificatePem> => {
    const output = await call<AcmGetCertificateOutput>(instance, "acm", "GetCertificate", {
      CertificateArn: arn,
    })
    return {
      certificate: output.Certificate ?? "",
      chain: output.CertificateChain ?? undefined,
    }
  },

  /** Renews a private certificate; AWS renews public ones on its own. */
  renewCertificate: (instance: string, arn: string) =>
    call(instance, "acm", "RenewCertificate", { CertificateArn: arn }),

  /** A certificate's tags, sorted by key. */
  listTags: async (instance: string, arn: string): Promise<AcmTag[]> => {
    const output = await call<AcmListTagsOutput>(instance, "acm", "ListTagsForCertificate", {
      CertificateArn: arn,
    })
    const tags = (output.Tags ?? []).map((t) => ({ key: t.Key, value: t.Value ?? "" }))
    return tags.sort((a, b) => a.key.localeCompare(b.key))
  },

  /** Adds a tag, or changes the value of the one with the same key. */
  addTag: (instance: string, arn: string, tag: AcmTag) =>
    call(instance, "acm", "AddTagsToCertificate", {
      CertificateArn: arn,
      Tags: [{ Key: tag.key, Value: tag.value }],
    }),

  /** Removes a tag by its key, whatever its value. */
  removeTag: (instance: string, arn: string, key: string) =>
    call(instance, "acm", "RemoveTagsFromCertificate", {
      CertificateArn: arn,
      Tags: [{ Key: key }],
    }),

  /**
   * Adds each DNS validation record to the instance's public Route 53 hosted
   * zone that answers for its name, which is where the emulator looks for
   * them. Resolves to the zones' names; fails when a record has no such zone.
   */
  publishValidationRecords: async (
    instance: string,
    certificate: AcmCertificateDetails,
  ): Promise<string[]> => {
    const zones = await route53.listHostedZones(instance)
    const records = certificate.validations
      .map((v) => v.record)
      .filter((r): r is AcmValidationRecord => r !== undefined)
    // A wildcard and its parent name share one record, so each is added once.
    const unique = records.filter((r, i) => records.findIndex((o) => o.name === r.name) === i)
    // Every record finds its zone before any is added, so a missing zone adds nothing.
    const placed: { record: AcmValidationRecord; zone: HostedZone }[] = []
    for (const record of unique) {
      const zone = acmZoneForRecord(zones, record.name)
      if (!zone) {
        throw new Error(`No public Route 53 hosted zone on ${instance} answers for ${record.name}`)
      }
      placed.push({ record, zone })
    }
    const used: string[] = []
    for (const { record, zone } of placed) {
      await route53.upsertRecord(instance, zone.id, {
        name: record.name,
        type: "CNAME",
        ttl: 300,
        values: [record.value],
      })
      if (!used.includes(zone.name)) {
        used.push(zone.name)
      }
    }
    return used
  },
}

// --- Lambda ---

/** AWS Lambda's service ID. */
const lambdaService = "lambda"

/** A function's configuration, as its list and page show it. */
export type LambdaFunction = {
  name: string
  arn: string
  /** Zip (a .zip package and a runtime) or Image (a container image). */
  packageType: string
  /** Empty for a container image, which brings its own runtime. */
  runtime: string
  handler?: string
  role: string
  description: string
  memory: number
  timeout: number
  lastModified: string
  /** Pending, Active, Inactive or Failed. */
  state: string
  stateReason?: string
  /** InProgress, Successful or Failed, after the last update. */
  lastUpdateStatus: string
  lastUpdateReason?: string
  environment: Record<string, string>
  codeSize: number
  /** The CloudWatch Logs group the function writes to. */
  logGroup: string
  version: string
}

/** A function with its code: the image it runs, for a container image function. */
export type LambdaFunctionDetails = LambdaFunction & { imageUri?: string }

/** A function's code: a .zip package's bytes and runtime, or a container image. */
export type LambdaCode =
  | { packageType: "Zip"; runtime: string; handler: string; zipFile: Uint8Array<ArrayBuffer> }
  | { packageType: "Image"; imageUri: string }

/** What the create form sends. */
export type LambdaNewFunction = {
  name: string
  role: string
  memory: number
  timeout: number
  environment: Record<string, string>
  code: LambdaCode
}

/** What the configuration form changes. Handler applies to a .zip function only. */
export type LambdaConfigurationChange = {
  description: string
  role: string
  handler?: string
  memory: number
  timeout: number
  environment: Record<string, string>
}

/** One synchronous invocation's answer. */
export type LambdaInvocation = {
  statusCode: number
  /** Handled or Unhandled when the function failed; the payload then describes the error. */
  functionError?: string
  /** The response payload as text (usually JSON). */
  payload: string
  /** The last 4 KB of the invocation's log, decoded. */
  logTail?: string
  executedVersion?: string
}

/** One version of a function: $LATEST, or a number PublishVersion made. */
export type LambdaVersion = {
  version: string
  description: string
  lastModified: string
  arn: string
}

/** A name that points at one version of a function. */
export type LambdaAlias = { name: string; version: string; description: string; arn: string }

/** An event source mapping: a queue or stream that Lambda reads and invokes a function with. */
export type LambdaEventSourceMapping = {
  uuid: string
  sourceArn: string
  batchSize: number
  /** Creating, Enabled, Disabled, Enabling, Disabling, Updating or Deleting. */
  state: string
  lastProcessingResult?: string
  lastModified?: string
}

/** What the trigger form sends: the queue, and how many messages one invocation gets at most. */
export type LambdaSqsMappingRequest = { queueUrl: string; batchSize: number }

// The parts of Lambda's outputs the UI reads, as the engine encodes them.
type LambdaFunctionJson = {
  FunctionName: string
  FunctionArn: string
  PackageType: string | null
  Runtime: string | null
  Handler: string | null
  Role: string
  Description: string | null
  MemorySize: number | null
  Timeout: number | null
  LastModified: string | null
  State: string | null
  StateReason: string | null
  LastUpdateStatus: string | null
  LastUpdateStatusReason: string | null
  Environment: { Variables: Record<string, string> | null } | null
  CodeSize: number | null
  LoggingConfig: { LogGroup: string | null } | null
  Version: string | null
}
type LambdaListFunctionsOutput = {
  Functions: LambdaFunctionJson[] | null
  NextMarker: string | null
}
type LambdaGetFunctionOutput = {
  Configuration: LambdaFunctionJson
  Code: { ImageUri: string | null } | null
}
type LambdaInvokeOutput = {
  StatusCode: number
  FunctionError: string | null
  Payload: string | null
  LogResult: string | null
  ExecutedVersion: string | null
}
type LambdaListVersionsOutput = {
  Versions: LambdaFunctionJson[] | null
  NextMarker: string | null
}
type LambdaAliasJson = {
  Name: string
  FunctionVersion: string
  Description: string | null
  AliasArn: string
}
type LambdaListAliasesOutput = { Aliases: LambdaAliasJson[] | null; NextMarker: string | null }
type LambdaEventSourceMappingJson = {
  UUID: string
  EventSourceArn: string | null
  BatchSize: number | null
  State: string | null
  LastProcessingResult: string | null
  LastModified: string | null
}
type LambdaListEventSourceMappingsOutput = {
  EventSourceMappings: LambdaEventSourceMappingJson[] | null
  NextMarker: string | null
}

/** The basic execution role the create form offers when the account has no roles. */
export const lambdaBasicRoleName = "slipwork-lambda-role"

/** The trust policy that lets Lambda assume a role. */
const lambdaTrustPolicy = JSON.stringify({
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Service: "lambda.amazonaws.com" },
      Action: "sts:AssumeRole",
    },
  ],
})

/** The AWS managed policy that lets a function write its logs to CloudWatch Logs. */
const lambdaBasicExecutionPolicy =
  "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"

/** The AWS managed policy that lets Lambda read an SQS queue for a function (and write logs). */
export const lambdaSqsExecutionPolicy =
  "arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole"

/** How long to wait for a function to settle after a create or an update. */
const lambdaSettleTimeoutMs = 60_000

/** How often to look while waiting. */
const lambdaSettlePollMs = 500

/** A role's name: the last part of its ARN (after any path). */
function lambdaRoleName(roleArn: string): string {
  return roleArn.slice(roleArn.lastIndexOf("/") + 1)
}

function toLambdaFunction(f: LambdaFunctionJson): LambdaFunction {
  return {
    name: f.FunctionName,
    arn: f.FunctionArn,
    packageType: f.PackageType || "Zip",
    runtime: f.Runtime ?? "",
    handler: f.Handler ?? undefined,
    role: f.Role,
    description: f.Description ?? "",
    memory: f.MemorySize ?? 128,
    timeout: f.Timeout ?? 3,
    lastModified: f.LastModified ?? "",
    state: f.State ?? "",
    stateReason: f.StateReason ?? undefined,
    lastUpdateStatus: f.LastUpdateStatus ?? "",
    lastUpdateReason: f.LastUpdateStatusReason ?? undefined,
    environment: f.Environment?.Variables ?? {},
    codeSize: f.CodeSize ?? 0,
    logGroup: f.LoggingConfig?.LogGroup ?? `/aws/lambda/${f.FunctionName}`,
    version: f.Version ?? "$LATEST",
  }
}

function toLambdaEventSourceMapping(m: LambdaEventSourceMappingJson): LambdaEventSourceMapping {
  return {
    uuid: m.UUID,
    sourceArn: m.EventSourceArn ?? "",
    batchSize: m.BatchSize ?? 0,
    state: m.State ?? "",
    lastProcessingResult: m.LastProcessingResult ?? undefined,
    lastModified: m.LastModified ?? undefined,
  }
}

/** Whether a function is still being created or updated, so it can't be invoked or changed yet. */
export function lambdaIsSettling(f: LambdaFunction): boolean {
  return f.state === "Pending" || f.lastUpdateStatus === "InProgress"
}

/** The Environment member. An empty map clears every variable on an update. */
function lambdaEnvironment(variables: Record<string, string>) {
  return { Environment: { Variables: variables } }
}

export const lambda = {
  /** Every function, following NextMarker. */
  listFunctions: async (instance: string): Promise<LambdaFunction[]> => {
    const functions: LambdaFunction[] = []
    let marker: string | undefined
    do {
      const output = await call<LambdaListFunctionsOutput>(
        instance,
        lambdaService,
        "ListFunctions",
        { MaxItems: 50, ...(marker ? { Marker: marker } : {}) },
      )
      functions.push(...(output.Functions ?? []).map(toLambdaFunction))
      marker = output.NextMarker ?? undefined
    } while (marker)
    // ListFunctions leaves out State and LastUpdateStatus (on AWS too), so
    // each function's own configuration fills them in.
    const configured = await Promise.all(
      // A function deleted meanwhile keeps the row ListFunctions gave.
      functions.map((fn) => lambda.getConfiguration(instance, fn.name).catch(() => fn)),
    )
    return configured.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One function's configuration, with its state. */
  getConfiguration: async (instance: string, name: string): Promise<LambdaFunction> => {
    const output = await call<LambdaFunctionJson>(
      instance,
      lambdaService,
      "GetFunctionConfiguration",
      { FunctionName: name },
    )
    return toLambdaFunction(output)
  },

  /** One function's configuration, and the image it runs. */
  getFunction: async (instance: string, name: string): Promise<LambdaFunctionDetails> => {
    const output = await call<LambdaGetFunctionOutput>(instance, lambdaService, "GetFunction", {
      FunctionName: name,
    })
    return {
      ...toLambdaFunction(output.Configuration),
      imageUri: output.Code?.ImageUri ?? undefined,
    }
  },

  /**
   * Waits until a function is neither being created nor updated: Lambda refuses
   * to invoke or change it until then. Throws when it settles as Failed.
   */
  waitUntilSettled: async (instance: string, name: string): Promise<LambdaFunction> => {
    const deadline = Date.now() + lambdaSettleTimeoutMs
    while (true) {
      const f = await lambda.getConfiguration(instance, name)
      if (f.state === "Failed") {
        throw new Error(f.stateReason ?? `Function ${name} failed to create`)
      }
      if (f.lastUpdateStatus === "Failed") {
        throw new Error(f.lastUpdateReason ?? `The update of function ${name} failed`)
      }
      if (!lambdaIsSettling(f)) return f
      if (Date.now() > deadline) {
        throw new Error(`Function ${name} is still ${f.state}; try again in a moment`)
      }
      await new Promise((resolve) => setTimeout(resolve, lambdaSettlePollMs))
    }
  },

  /** Creates a function, then waits until it can be invoked. */
  createFunction: async (instance: string, fn: LambdaNewFunction) => {
    const code =
      fn.code.packageType === "Zip"
        ? {
            PackageType: "Zip",
            Runtime: fn.code.runtime,
            Handler: fn.code.handler,
            Code: { ZipFile: bytesToBase64(fn.code.zipFile.buffer) },
          }
        : { PackageType: "Image", Code: { ImageUri: fn.code.imageUri } }
    await call(instance, lambdaService, "CreateFunction", {
      FunctionName: fn.name,
      Role: fn.role,
      MemorySize: fn.memory,
      Timeout: fn.timeout,
      ...lambdaEnvironment(fn.environment),
      ...code,
    })
    return lambda.waitUntilSettled(instance, fn.name)
  },

  /** Changes a function's settings, then waits until the update is done. */
  updateConfiguration: async (
    instance: string,
    name: string,
    change: LambdaConfigurationChange,
  ) => {
    await call(instance, lambdaService, "UpdateFunctionConfiguration", {
      FunctionName: name,
      Description: change.description,
      Role: change.role,
      MemorySize: change.memory,
      Timeout: change.timeout,
      ...(change.handler ? { Handler: change.handler } : {}),
      ...lambdaEnvironment(change.environment),
    })
    return lambda.waitUntilSettled(instance, name)
  },

  /** Replaces a function's code, then waits until the update is done. */
  updateCode: async (instance: string, name: string, code: LambdaCode) => {
    // UpdateFunctionCode takes only the package; a new handler or runtime is a
    // configuration change, made once the code is in.
    const input =
      code.packageType === "Zip"
        ? { ZipFile: bytesToBase64(code.zipFile.buffer) }
        : { ImageUri: code.imageUri }
    await call(instance, lambdaService, "UpdateFunctionCode", { FunctionName: name, ...input })
    const settled = await lambda.waitUntilSettled(instance, name)
    if (code.packageType !== "Zip") return settled
    if (settled.handler === code.handler && settled.runtime === code.runtime) return settled
    await call(instance, lambdaService, "UpdateFunctionConfiguration", {
      FunctionName: name,
      Handler: code.handler,
      Runtime: code.runtime,
    })
    return lambda.waitUntilSettled(instance, name)
  },

  /** Deletes a function, with its versions and aliases. */
  deleteFunction: (instance: string, name: string) =>
    call(instance, lambdaService, "DeleteFunction", { FunctionName: name }),

  /**
   * Invokes a function synchronously with an event (JSON text), and returns its
   * answer with the tail of its log. qualifier picks a version or alias.
   */
  invoke: async (
    instance: string,
    name: string,
    event: string,
    qualifier?: string,
  ): Promise<LambdaInvocation> => {
    const output = await call<LambdaInvokeOutput>(instance, lambdaService, "Invoke", {
      FunctionName: name,
      InvocationType: "RequestResponse",
      LogType: "Tail",
      Payload: textToBase64(event),
      ...(qualifier ? { Qualifier: qualifier } : {}),
    })
    const payload = output.Payload ? base64ToText(output.Payload) : ""
    return {
      statusCode: output.StatusCode,
      functionError: output.FunctionError ?? undefined,
      payload: payload ?? `(not UTF-8 text) ${output.Payload}`,
      logTail: output.LogResult ? base64ToText(output.LogResult) : undefined,
      executedVersion: output.ExecutedVersion ?? undefined,
    }
  },

  /** Every version of a function, $LATEST first, following NextMarker. */
  listVersions: async (instance: string, name: string): Promise<LambdaVersion[]> => {
    const versions: LambdaVersion[] = []
    let marker: string | undefined
    do {
      const output = await call<LambdaListVersionsOutput>(
        instance,
        lambdaService,
        "ListVersionsByFunction",
        { FunctionName: name, ...(marker ? { Marker: marker } : {}) },
      )
      for (const v of output.Versions ?? []) {
        versions.push({
          version: v.Version ?? "",
          description: v.Description ?? "",
          lastModified: v.LastModified ?? "",
          arn: v.FunctionArn,
        })
      }
      marker = output.NextMarker ?? undefined
    } while (marker)
    return versions
  },

  /** Publishes $LATEST's code and settings as a new, unchangeable version. */
  publishVersion: async (instance: string, name: string, description: string) => {
    const output = await call<LambdaFunctionJson>(instance, lambdaService, "PublishVersion", {
      FunctionName: name,
      ...(description ? { Description: description } : {}),
    })
    return output.Version ?? ""
  },

  /** Every alias of a function, following NextMarker. */
  listAliases: async (instance: string, name: string): Promise<LambdaAlias[]> => {
    const aliases: LambdaAlias[] = []
    let marker: string | undefined
    do {
      const output = await call<LambdaListAliasesOutput>(instance, lambdaService, "ListAliases", {
        FunctionName: name,
        ...(marker ? { Marker: marker } : {}),
      })
      for (const a of output.Aliases ?? []) {
        aliases.push({
          name: a.Name,
          version: a.FunctionVersion,
          description: a.Description ?? "",
          arn: a.AliasArn,
        })
      }
      marker = output.NextMarker ?? undefined
    } while (marker)
    return aliases.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an alias that points at one version. */
  createAlias: (
    instance: string,
    name: string,
    alias: { name: string; version: string; description: string },
  ) =>
    call(instance, lambdaService, "CreateAlias", {
      FunctionName: name,
      Name: alias.name,
      FunctionVersion: alias.version,
      ...(alias.description ? { Description: alias.description } : {}),
    }),

  deleteAlias: (instance: string, name: string, alias: string) =>
    call(instance, lambdaService, "DeleteAlias", { FunctionName: name, Name: alias }),

  /** The event source mappings that invoke a function, following NextMarker. */
  listEventSourceMappings: async (
    instance: string,
    name: string,
  ): Promise<LambdaEventSourceMapping[]> => {
    const mappings: LambdaEventSourceMapping[] = []
    let marker: string | undefined
    do {
      const output = await call<LambdaListEventSourceMappingsOutput>(
        instance,
        lambdaService,
        "ListEventSourceMappings",
        { FunctionName: name, ...(marker ? { Marker: marker } : {}) },
      )
      mappings.push(...(output.EventSourceMappings ?? []).map(toLambdaEventSourceMapping))
      marker = output.NextMarker ?? undefined
    } while (marker)
    return mappings
  },

  /** Makes an SQS queue (by URL) invoke a function with batches of up to batchSize messages. */
  createSqsMapping: async (instance: string, name: string, queueUrl: string, batchSize: number) => {
    const attributes = await call<{ Attributes: Record<string, string> | null }>(
      instance,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: queueUrl, AttributeNames: ["QueueArn"] },
    )
    const queueArn = attributes.Attributes?.QueueArn
    if (!queueArn) {
      throw new Error(`Couldn't find the ARN of queue ${queueUrl}`)
    }
    return call(instance, lambdaService, "CreateEventSourceMapping", {
      FunctionName: name,
      EventSourceArn: queueArn,
      BatchSize: batchSize,
    })
  },

  /** Pauses (false) or resumes (true) an event source mapping. */
  setMappingEnabled: (instance: string, uuid: string, enabled: boolean) =>
    call(instance, lambdaService, "UpdateEventSourceMapping", { UUID: uuid, Enabled: enabled }),

  deleteMapping: (instance: string, uuid: string) =>
    call(instance, lambdaService, "DeleteEventSourceMapping", { UUID: uuid }),

  /**
   * Creates the basic execution role: one Lambda may assume, with the AWS
   * managed policy that lets a function write its logs. Returns its ARN.
   */
  createBasicRole: async (instance: string): Promise<string> => {
    const output = await call<{ Role: { Arn: string } }>(instance, "iam", "CreateRole", {
      RoleName: lambdaBasicRoleName,
      AssumeRolePolicyDocument: lambdaTrustPolicy,
      Description: "Lets Lambda functions run and write their logs (made by Slipwork)",
    })
    await call(instance, "iam", "AttachRolePolicy", {
      RoleName: lambdaBasicRoleName,
      PolicyArn: lambdaBasicExecutionPolicy,
    })
    return output.Role.Arn
  },

  /** Attaches the AWS managed policy that lets Lambda read SQS queues to a function's role. */
  grantSqsAccess: (instance: string, roleArn: string) =>
    call(instance, "iam", "AttachRolePolicy", {
      RoleName: lambdaRoleName(roleArn),
      PolicyArn: lambdaSqsExecutionPolicy,
    }),
}

// --- CloudFront Functions and KeyValueStore ---

/** The runtimes a CloudFront function can use; only 2.0 can read a key value store. */
export const cfFunctionRuntimes = ["cloudfront-js-2.0", "cloudfront-js-1.0"] as const

export type CfFunctionRuntime = (typeof cfFunctionRuntimes)[number]

/** A function's two stages: the code being worked on, and the published code. */
export const cfFunctionStages = ["DEVELOPMENT", "LIVE"] as const

export type CfFunctionStage = (typeof cfFunctionStages)[number]

/** A function as the list shows it, with the stages it has. */
export type CfFunctionSummary = {
  name: string
  arn: string
  runtime: string
  comment: string
  /** UNPUBLISHED, UNASSOCIATED or ASSOCIATED: the LIVE stage's once published. */
  status: string
  stages: CfFunctionStage[]
  lastModified?: string
  keyValueStoreArns: string[]
}

/** One stage of a function, from DescribeFunction. */
export type CfFunctionStageDetails = {
  stage: CfFunctionStage
  status: string
  /** The stage's version, which every change and test must name (IfMatch). */
  etag: string
  lastModified?: string
  created?: string
}

/** A function's configuration and both of its stages (live is unset until published). */
export type CfFunctionDetails = {
  name: string
  arn: string
  runtime: string
  comment: string
  keyValueStoreArns: string[]
  development: CfFunctionStageDetails
  live?: CfFunctionStageDetails
}

/** A new function: its code and configuration. */
export type CfFunctionNew = {
  name: string
  comment: string
  runtime: CfFunctionRuntime
  code: string
  /** The key value store the function reads with cf.kvs(); none when unset. */
  keyValueStoreArn?: string
}

/** What a test run produced. */
export type CfFunctionTestResult = {
  /** The event object the function returned, pretty-printed when it's JSON. */
  output: string
  /** How much of the allowed run time the function used, as a percentage. */
  computeUtilization?: string
  logs: string[]
  errorMessage?: string
}

/** A key value store as the control plane (cloudfront) shows it. */
export type KvsStore = {
  name: string
  id: string
  arn: string
  comment: string
  /** PROVISIONING, READY or FAILED. */
  status: string
  lastModified?: string
}

/** A store's contents, from the data plane's (cloudfrontkeyvaluestore) DescribeKeyValueStore. */
export type KvsContents = {
  itemCount: number
  totalSizeInBytes: number
  status: string
  failureReason?: string
  created?: string
  lastModified?: string
}

/** One key and its value. */
export type KvsKey = { key: string; value: string }

// The parts of CloudFront's outputs the UI reads, as the engine encodes them.
type CfFunctionSummaryJson = {
  Name: string
  Status: string | null
  FunctionConfig: {
    Comment: string | null
    Runtime: string
    KeyValueStoreAssociations: { Items: { KeyValueStoreARN: string }[] | null } | null
  }
  FunctionMetadata: {
    FunctionARN: string
    Stage: CfFunctionStage | null
    LastModifiedTime: string | null
    CreatedTime: string | null
  }
}
type CfFunctionListJson = {
  FunctionList: { Items: CfFunctionSummaryJson[] | null; NextMarker: string | null } | null
}
type CfFunctionDescribeJson = { ETag: string | null; FunctionSummary: CfFunctionSummaryJson }
type CfFunctionTestJson = {
  TestResult: {
    ComputeUtilization: string | null
    FunctionErrorMessage: string | null
    FunctionExecutionLogs: string[] | null
    FunctionOutput: string | null
  } | null
}
type KvsStoreJson = {
  Name: string
  Id: string
  ARN: string
  Comment: string | null
  Status: string | null
  LastModifiedTime: string | null
}
type KvsStoreListJson = {
  KeyValueStoreList: { Items: KvsStoreJson[] | null; NextMarker: string | null } | null
}
type KvsStoreDescribeJson = { ETag: string; KeyValueStore: KvsStoreJson }
type KvsContentsJson = {
  ETag: string
  ItemCount: number | null
  TotalSizeInBytes: number | null
  Status: string | null
  FailureReason: string | null
  Created: string | null
  LastModified: string | null
}
type KvsListKeysJson = {
  Items: { Key: string; Value: string }[] | null
  NextToken: string | null
}

/** The control plane: functions, and creating and deleting key value stores. */
const cfService = "cloudfront"

/** The data plane: the keys inside a key value store. */
const kvsService = "cloudfrontkeyvaluestore"

/** The store ARNs a function's configuration associates. */
function cfFunctionStoreArns(summary: CfFunctionSummaryJson): string[] {
  const items = summary.FunctionConfig.KeyValueStoreAssociations?.Items ?? []
  return items.map((item) => item.KeyValueStoreARN)
}

/** A function's KeyValueStoreAssociations input: one store, or none. */
function cfFunctionAssociations(storeArns: string[]) {
  if (storeArns.length === 0) return undefined
  return {
    Quantity: storeArns.length,
    Items: storeArns.map((arn) => ({ KeyValueStoreARN: arn })),
  }
}

/** One stage's details, from DescribeFunction's output. */
function toCfFunctionStage(output: CfFunctionDescribeJson): CfFunctionStageDetails {
  const metadata = output.FunctionSummary.FunctionMetadata
  return {
    stage: metadata.Stage ?? "DEVELOPMENT",
    status: output.FunctionSummary.Status ?? "",
    etag: output.ETag ?? "",
    lastModified: metadata.LastModifiedTime ?? undefined,
    created: metadata.CreatedTime ?? undefined,
  }
}

/** Every function summary in one stage, following the list's pages. */
async function listCfFunctionStage(
  instance: string,
  stage: CfFunctionStage,
): Promise<CfFunctionSummaryJson[]> {
  const summaries: CfFunctionSummaryJson[] = []
  let marker: string | undefined
  do {
    const output: CfFunctionListJson = await call(instance, cfService, "ListFunctions", {
      Stage: stage,
      ...(marker ? { Marker: marker } : {}),
    })
    summaries.push(...(output.FunctionList?.Items ?? []))
    marker = output.FunctionList?.NextMarker ?? undefined
  } while (marker)
  return summaries
}

/** One stage of a function, or undefined when it has no such stage (LIVE before publishing). */
async function describeCfFunctionStage(
  instance: string,
  name: string,
  stage: CfFunctionStage,
): Promise<CfFunctionDescribeJson | undefined> {
  try {
    return await call<CfFunctionDescribeJson>(instance, cfService, "DescribeFunction", {
      Name: name,
      Stage: stage,
    })
  } catch (err) {
    if (stage === "LIVE" && hasCode(err, "NoSuchFunctionExists")) return undefined
    throw err
  }
}

/** A function's current DEVELOPMENT version, which deleting and publishing name. */
async function cfFunctionEtag(instance: string, name: string): Promise<string> {
  const output = await call<CfFunctionDescribeJson>(instance, cfService, "DescribeFunction", {
    Name: name,
    Stage: "DEVELOPMENT",
  })
  return output.ETag ?? ""
}

/** Text pretty-printed when it's JSON, as it is otherwise. */
function cfPrettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function toKvsStore(store: KvsStoreJson): KvsStore {
  return {
    name: store.Name,
    id: store.Id,
    arn: store.ARN,
    comment: store.Comment ?? "",
    status: store.Status ?? "",
    lastModified: store.LastModifiedTime ?? undefined,
  }
}

/** A store's current data-plane version, which every write to its keys must name. */
async function kvsEtag(instance: string, arn: string): Promise<string> {
  const output = await call<KvsContentsJson>(instance, kvsService, "DescribeKeyValueStore", {
    KvsARN: arn,
  })
  return output.ETag
}

export const cfFunctions = {
  /** Every function, with both of its stages merged into one row, sorted by name. */
  list: async (instance: string): Promise<CfFunctionSummary[]> => {
    const development = await listCfFunctionStage(instance, "DEVELOPMENT")
    const live = await listCfFunctionStage(instance, "LIVE")
    const liveByName = new Map(live.map((summary) => [summary.Name, summary]))
    const rows = development.map((summary): CfFunctionSummary => {
      const published = liveByName.get(summary.Name)
      return {
        name: summary.Name,
        arn: summary.FunctionMetadata.FunctionARN,
        runtime: summary.FunctionConfig.Runtime,
        comment: summary.FunctionConfig.Comment ?? "",
        status: (published ?? summary).Status ?? "",
        stages: published ? ["DEVELOPMENT", "LIVE"] : ["DEVELOPMENT"],
        lastModified: summary.FunctionMetadata.LastModifiedTime ?? undefined,
        keyValueStoreArns: cfFunctionStoreArns(summary),
      }
    })
    return rows.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A function's configuration (from DEVELOPMENT) and both stages' versions. */
  describe: async (instance: string, name: string): Promise<CfFunctionDetails> => {
    const development = await describeCfFunctionStage(instance, name, "DEVELOPMENT")
    if (!development) throw new Error(`No function ${name}`)
    const live = await describeCfFunctionStage(instance, name, "LIVE")
    const summary = development.FunctionSummary
    return {
      name: summary.Name,
      arn: summary.FunctionMetadata.FunctionARN,
      runtime: summary.FunctionConfig.Runtime,
      comment: summary.FunctionConfig.Comment ?? "",
      keyValueStoreArns: cfFunctionStoreArns(summary),
      development: toCfFunctionStage(development),
      live: live ? toCfFunctionStage(live) : undefined,
    }
  },

  /** A stage's code as text (the engine returns it as base64). */
  getCode: async (instance: string, name: string, stage: CfFunctionStage): Promise<string> => {
    const output = await call<{ FunctionCode: string | null }>(instance, cfService, "GetFunction", {
      Name: name,
      Stage: stage,
    })
    return base64ToText(output.FunctionCode ?? "") ?? ""
  },

  /** Creates a function in the DEVELOPMENT stage. */
  create: (instance: string, fn: CfFunctionNew) =>
    call(instance, cfService, "CreateFunction", {
      Name: fn.name,
      FunctionConfig: {
        Comment: fn.comment,
        Runtime: fn.runtime,
        KeyValueStoreAssociations: cfFunctionAssociations(
          fn.keyValueStoreArn ? [fn.keyValueStoreArn] : [],
        ),
      },
      FunctionCode: textToBase64(fn.code),
    }),

  /**
   * Replaces the DEVELOPMENT stage's code and store association, keeping the
   * comment and runtime. etag is the version the change was made from.
   */
  update: (
    instance: string,
    fn: CfFunctionDetails,
    change: { code: string; keyValueStoreArn?: string },
  ) =>
    call(instance, cfService, "UpdateFunction", {
      Name: fn.name,
      IfMatch: fn.development.etag,
      FunctionConfig: {
        Comment: fn.comment,
        Runtime: fn.runtime,
        KeyValueStoreAssociations: cfFunctionAssociations(
          change.keyValueStoreArn ? [change.keyValueStoreArn] : [],
        ),
      },
      FunctionCode: textToBase64(change.code),
    }),

  /** Copies the DEVELOPMENT stage at version etag to LIVE. */
  publish: (instance: string, name: string, etag: string) =>
    call(instance, cfService, "PublishFunction", { Name: name, IfMatch: etag }),

  /** Deletes a function at its current version; AWS refuses while a distribution uses it. */
  delete: async (instance: string, name: string) => {
    const etag = await cfFunctionEtag(instance, name)
    await call(instance, cfService, "DeleteFunction", { Name: name, IfMatch: etag })
  },

  /** Runs a stage's code over a test event (JSON text) and returns what it produced. */
  test: async (
    instance: string,
    name: string,
    stage: CfFunctionStage,
    event: string,
  ): Promise<CfFunctionTestResult> => {
    const described = await describeCfFunctionStage(instance, name, stage)
    if (!described) throw new Error(`Function ${name} has no ${stage} stage; publish it first`)
    const output = await call<CfFunctionTestJson>(instance, cfService, "TestFunction", {
      Name: name,
      Stage: stage,
      IfMatch: described.ETag,
      EventObject: textToBase64(event),
    })
    const result = output.TestResult
    return {
      output: cfPrettyJson(result?.FunctionOutput ?? ""),
      computeUtilization: result?.ComputeUtilization ?? undefined,
      logs: result?.FunctionExecutionLogs ?? [],
      errorMessage: result?.FunctionErrorMessage || undefined,
    }
  },
}

export const keyValueStores = {
  /** Every key value store, sorted by name. */
  list: async (instance: string): Promise<KvsStore[]> => {
    const stores: KvsStore[] = []
    let marker: string | undefined
    do {
      const output: KvsStoreListJson = await call(instance, cfService, "ListKeyValueStores", {
        ...(marker ? { Marker: marker } : {}),
      })
      for (const store of output.KeyValueStoreList?.Items ?? []) {
        stores.push(toKvsStore(store))
      }
      marker = output.KeyValueStoreList?.NextMarker ?? undefined
    } while (marker)
    return stores.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One store, by name, from the control plane. */
  describe: async (instance: string, name: string): Promise<KvsStore> => {
    const output = await call<KvsStoreDescribeJson>(instance, cfService, "DescribeKeyValueStore", {
      Name: name,
    })
    return toKvsStore(output.KeyValueStore)
  },

  /** Creates a store; it is PROVISIONING until it's READY. */
  create: (instance: string, store: { name: string; comment: string }) =>
    call(instance, cfService, "CreateKeyValueStore", {
      Name: store.name,
      ...(store.comment ? { Comment: store.comment } : {}),
    }),

  /** Deletes a store at its current control-plane version. */
  delete: async (instance: string, name: string) => {
    const described = await call<KvsStoreDescribeJson>(
      instance,
      cfService,
      "DescribeKeyValueStore",
      { Name: name },
    )
    await call(instance, cfService, "DeleteKeyValueStore", { Name: name, IfMatch: described.ETag })
  },

  /** How many keys a store holds and how big they are, from the data plane. */
  contents: async (instance: string, arn: string): Promise<KvsContents> => {
    const output = await call<KvsContentsJson>(instance, kvsService, "DescribeKeyValueStore", {
      KvsARN: arn,
    })
    return {
      itemCount: output.ItemCount ?? 0,
      totalSizeInBytes: output.TotalSizeInBytes ?? 0,
      status: output.Status ?? "",
      failureReason: output.FailureReason ?? undefined,
      created: output.Created ?? undefined,
      lastModified: output.LastModified ?? undefined,
    }
  },

  /** Every key in a store with its value, following the list's pages. */
  listKeys: async (instance: string, arn: string): Promise<KvsKey[]> => {
    const keys: KvsKey[] = []
    let token: string | undefined
    do {
      const output: KvsListKeysJson = await call(instance, kvsService, "ListKeys", {
        KvsARN: arn,
        ...(token ? { NextToken: token } : {}),
      })
      for (const item of output.Items ?? []) {
        keys.push({ key: item.Key, value: item.Value })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return keys
  },

  /** Adds a key or replaces its value, at the store's current version. */
  putKey: async (instance: string, arn: string, entry: KvsKey) => {
    const etag = await kvsEtag(instance, arn)
    await call(instance, kvsService, "PutKey", {
      KvsARN: arn,
      IfMatch: etag,
      Key: entry.key,
      Value: entry.value,
    })
  },

  /** Deletes a key, at the store's current version. */
  deleteKey: async (instance: string, arn: string, key: string) => {
    const etag = await kvsEtag(instance, arn)
    await call(instance, kvsService, "DeleteKey", { KvsARN: arn, IfMatch: etag, Key: key })
  },

  /** Puts and deletes several keys in one change, at the store's current version. */
  updateKeys: async (instance: string, arn: string, puts: KvsKey[], deletes: string[]) => {
    const etag = await kvsEtag(instance, arn)
    await call(instance, kvsService, "UpdateKeys", {
      KvsARN: arn,
      IfMatch: etag,
      Puts: puts.map((entry) => ({ Key: entry.key, Value: entry.value })),
      Deletes: deletes.map((key) => ({ Key: key })),
    })
  },
}

// --- WAF ---

/** AWS WAF (v2)'s service ID. */
const wafService = "wafv2"

/** Where a WAF resource lives: in front of regional resources, or of CloudFront. */
export type WafScope = "REGIONAL" | "CLOUDFRONT"

/** Both scopes, Regional first, with the names the app shows. */
export const wafScopes: { value: WafScope; label: string }[] = [
  { value: "REGIONAL", label: "Regional" },
  { value: "CLOUDFRONT", label: "CloudFront" },
]

/** What a web ACL does with a request no rule decided. */
export type WafDefaultAction = "Allow" | "Block"

/** Which web ACL, as every WAF call names one. */
export type WafWebAclRef = { scope: WafScope; name: string; id: string }

/** A web ACL as the list shows it. */
export type WafWebAclSummary = WafWebAclRef & {
  arn: string
  description: string
  /** Web ACL capacity units its rules use. */
  capacity: number
}

/**
 * One rule of a web ACL. raw is the rule as WAF returned it, without its
 * empty members, so an update can send it back unchanged.
 */
export type WafRule = {
  name: string
  priority: number
  raw: Record<string, unknown>
}

/** One web ACL, with its rules and the lock token it was read with. */
export type WafWebAcl = WafWebAclSummary & {
  defaultAction: WafDefaultAction
  labelNamespace: string
  rules: WafRule[]
  /** The metric name of the web ACL itself, for its default action's samples. */
  metricName: string
}

/** What the create form sends. */
export type WafNewWebAcl = {
  scope: WafScope
  name: string
  description: string
  defaultAction: WafDefaultAction
}

/** An IP set as the list shows it. */
export type WafIpSet = {
  scope: WafScope
  name: string
  id: string
  arn: string
  description: string
  version: WafIpVersion
  addresses: string[]
}

/** The IP version an IP set holds addresses of. */
export type WafIpVersion = "IPV4" | "IPV6"

/** What the IP set create form sends. */
export type WafNewIpSet = {
  scope: WafScope
  name: string
  description: string
  version: WafIpVersion
  addresses: string[]
}

/** A managed rule group a web ACL can run, such as AWSManagedRulesCommonRuleSet. */
export type WafManagedRuleGroup = { vendor: string; name: string; description: string }

/** One resource a web ACL is in front of. */
export type WafAssociation = { resourceType: WafResourceType; arn: string }

/** One request WAF sampled. */
export type WafSampledRequest = {
  time: string
  clientIp: string
  country: string
  method: string
  uri: string
  action: string
  /** The rule inside a rule group that decided it, if one did. */
  ruleInGroup: string
}

/**
 * The resource types AssociateWebACL takes that the emulator can look up,
 * with their names. CloudFront isn't one: a distribution names its web ACL itself.
 */
export const wafResourceTypes = [
  { value: "API_GATEWAY", label: "API Gateway REST API stage" },
  { value: "APPLICATION_LOAD_BALANCER", label: "Application Load Balancer" },
  { value: "APPSYNC", label: "AppSync GraphQL API" },
  { value: "COGNITO_USER_POOL", label: "Cognito user pool" },
  { value: "APP_RUNNER_SERVICE", label: "App Runner service" },
  { value: "VERIFIED_ACCESS_INSTANCE", label: "Verified Access instance" },
  { value: "AMPLIFY", label: "Amplify app" },
  { value: "AGENTCORE_GATEWAY", label: "Bedrock AgentCore gateway" },
] as const

export type WafResourceType = (typeof wafResourceTypes)[number]["value"]

/** How far back WAF keeps sampled requests. */
const wafSampleHours = 3

/** The most samples GetSampledRequests returns at once. */
const wafMaxSamples = 500

// The parts of WAF's outputs the UI reads, as the engine encodes them.
type WafSummaryJson = {
  ARN: string
  Description: string | null
  Id: string
  LockToken: string
  Name: string
}
type WafListWebAclsOutput = { WebACLs: WafSummaryJson[] | null; NextMarker: string | null }
type WafListIpSetsOutput = { IPSets: WafSummaryJson[] | null; NextMarker: string | null }
type WafWebAclJson = {
  ARN: string
  Id: string
  Name: string
  Description: string | null
  Capacity: number | null
  LabelNamespace: string | null
  DefaultAction: { Allow: object | null; Block: object | null }
  VisibilityConfig: { MetricName: string }
  Rules: Record<string, unknown>[] | null
}
type WafGetWebAclOutput = { WebACL: WafWebAclJson; LockToken: string }
type WafGetIpSetOutput = {
  IPSet: {
    ARN: string
    Id: string
    Name: string
    Description: string | null
    IPAddressVersion: WafIpVersion
    Addresses: string[] | null
  }
  LockToken: string
}
type WafSampledRequestJson = {
  Timestamp: string | null
  Action: string | null
  RuleNameWithinRuleGroup: string | null
  Request: {
    ClientIP: string | null
    Country: string | null
    URI: string | null
    Method: string | null
  }
}

/** The members of WebACL that UpdateWebACL takes back, besides the ones it names itself. */
const wafKeptWebAclMembers = [
  "Description",
  "DataProtectionConfig",
  "CustomResponseBodies",
  "CaptchaConfig",
  "ChallengeConfig",
  "TokenDomains",
  "AssociationConfig",
  "OnSourceDDoSProtectionConfig",
  "ApplicationConfig",
  "MonetizationConfig",
  "AnalyticsConfig",
] as const

/**
 * A value without its null members, at every depth. The engine writes each
 * member WAF left out as null, and a union's unused variants too, so a value
 * read from WAF is sent back without them.
 */
export function wafWithoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(wafWithoutNulls)
  }
  if (typeof value !== "object" || value === null) {
    return value
  }
  const kept: Record<string, unknown> = {}
  for (const [key, member] of Object.entries(value)) {
    if (member === null) continue
    kept[key] = wafWithoutNulls(member)
  }
  return kept
}

/** Every page of a WAF list, following NextMarker until a page comes back empty. */
async function wafListAll(
  instance: string,
  operation: "ListWebACLs" | "ListIPSets",
  scope: WafScope,
): Promise<WafSummaryJson[]> {
  const items: WafSummaryJson[] = []
  let marker: string | undefined
  do {
    const output = await call<WafListWebAclsOutput & WafListIpSetsOutput>(
      instance,
      wafService,
      operation,
      { Scope: scope, ...(marker ? { NextMarker: marker } : {}) },
    )
    const page = (operation === "ListWebACLs" ? output.WebACLs : output.IPSets) ?? []
    items.push(...page)
    // WAF hands back a marker even on the last page, so an empty page ends the list.
    marker = page.length > 0 ? (output.NextMarker ?? undefined) : undefined
  } while (marker)
  return items
}

/** One web ACL as WAF holds it now, with a fresh lock token. */
function wafGetWebAclJson(instance: string, ref: WafWebAclRef) {
  return call<WafGetWebAclOutput>(instance, wafService, "GetWebACL", {
    Scope: ref.scope,
    Name: ref.name,
    Id: ref.id,
  })
}

function toWafWebAcl(scope: WafScope, output: WafGetWebAclOutput): WafWebAcl {
  const acl = output.WebACL
  const rules = (acl.Rules ?? []).map((rule) => {
    const raw = wafWithoutNulls(rule) as Record<string, unknown>
    return { name: String(raw.Name), priority: Number(raw.Priority), raw }
  })
  return {
    scope,
    name: acl.Name,
    id: acl.Id,
    arn: acl.ARN,
    description: acl.Description ?? "",
    capacity: acl.Capacity ?? 0,
    defaultAction: acl.DefaultAction.Block ? "Block" : "Allow",
    labelNamespace: acl.LabelNamespace ?? "",
    metricName: acl.VisibilityConfig.MetricName,
    rules: rules.sort((a, b) => a.priority - b.priority),
  }
}

/**
 * Replaces a web ACL's rules. It reads the web ACL first, for a fresh lock
 * token and the rest of its configuration, which UpdateWebACL replaces too.
 * change gets the current rules and returns the new ones.
 */
async function wafUpdateRules(
  instance: string,
  ref: WafWebAclRef,
  change: (rules: Record<string, unknown>[]) => Record<string, unknown>[],
) {
  const current = await wafGetWebAclJson(instance, ref)
  const acl = wafWithoutNulls(current.WebACL) as Record<string, unknown>
  const rules = (acl.Rules as Record<string, unknown>[] | undefined) ?? []
  const kept: Record<string, unknown> = {}
  for (const member of wafKeptWebAclMembers) {
    const value = acl[member]
    // An empty description reads back as "", which UpdateWebACL refuses.
    if (value === undefined || value === "") continue
    kept[member] = value
  }
  return call(instance, wafService, "UpdateWebACL", {
    ...kept,
    Scope: ref.scope,
    Name: ref.name,
    Id: ref.id,
    LockToken: current.LockToken,
    DefaultAction: acl.DefaultAction,
    VisibilityConfig: acl.VisibilityConfig,
    Rules: change(rules),
  })
}

/** The visibility settings the app gives a new web ACL or rule: metrics and samples on. */
export function wafVisibility(metricName: string) {
  return {
    MetricName: metricName,
    SampledRequestsEnabled: true,
    CloudWatchMetricsEnabled: true,
  }
}

/** One IP set as WAF holds it now, with a fresh lock token. */
function wafGetIpSetJson(instance: string, ipSet: { scope: WafScope; name: string; id: string }) {
  return call<WafGetIpSetOutput>(instance, wafService, "GetIPSet", {
    Scope: ipSet.scope,
    Name: ipSet.name,
    Id: ipSet.id,
  })
}

export const waf = {
  /** Every web ACL in a scope, with the capacity each one's rules use, sorted by name. */
  listWebAcls: async (instance: string, scope: WafScope): Promise<WafWebAclSummary[]> => {
    const summaries = await wafListAll(instance, "ListWebACLs", scope)
    // The list leaves out capacity, so each web ACL is read too.
    const acls = await Promise.all(
      summaries.map(async (s) => {
        const output = await wafGetWebAclJson(instance, { scope, name: s.Name, id: s.Id })
        return toWafWebAcl(scope, output)
      }),
    )
    return acls.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One web ACL by its ID, looked for in the Regional scope first, then CloudFront. */
  getWebAcl: async (instance: string, id: string): Promise<WafWebAcl> => {
    for (const { value: scope } of wafScopes) {
      const summaries = await wafListAll(instance, "ListWebACLs", scope)
      const found = summaries.find((s) => s.Id === id)
      if (!found) continue
      const output = await wafGetWebAclJson(instance, { scope, name: found.Name, id })
      return toWafWebAcl(scope, output)
    }
    throw new Error(`No web ACL with ID ${id} on ${instance}.`)
  },

  /** Creates a web ACL with no rules and returns its ID. */
  createWebAcl: async (instance: string, acl: WafNewWebAcl): Promise<string> => {
    const output = await call<{ Summary: WafSummaryJson }>(instance, wafService, "CreateWebACL", {
      Scope: acl.scope,
      Name: acl.name,
      ...(acl.description ? { Description: acl.description } : {}),
      DefaultAction: { [acl.defaultAction]: {} },
      VisibilityConfig: wafVisibility(acl.name),
    })
    return output.Summary.Id
  },

  /** Deletes a web ACL, with the lock token it has now. */
  deleteWebAcl: async (instance: string, ref: WafWebAclRef) => {
    const current = await wafGetWebAclJson(instance, ref)
    await call(instance, wafService, "DeleteWebACL", {
      Scope: ref.scope,
      Name: ref.name,
      Id: ref.id,
      LockToken: current.LockToken,
    })
  },

  /**
   * Adds a rule to a web ACL, or with replacing set, puts it in place of the
   * rule of that name. rule is a whole WAF Rule.
   */
  putRule: (
    instance: string,
    ref: WafWebAclRef,
    rule: Record<string, unknown>,
    replacing?: string,
  ) =>
    wafUpdateRules(instance, ref, (rules) => {
      const others = rules.filter((r) => r.Name !== replacing)
      return [...others, rule]
    }),

  /** Removes the rule of that name from a web ACL. */
  deleteRule: (instance: string, ref: WafWebAclRef, name: string) =>
    wafUpdateRules(instance, ref, (rules) => rules.filter((r) => r.Name !== name)),

  /** The managed rule groups a web ACL in a scope can run. */
  listManagedRuleGroups: async (
    instance: string,
    scope: WafScope,
  ): Promise<WafManagedRuleGroup[]> => {
    const groups: WafManagedRuleGroup[] = []
    let marker: string | undefined
    do {
      const output = await call<{
        ManagedRuleGroups: { VendorName: string; Name: string; Description: string | null }[] | null
        NextMarker: string | null
      }>(instance, wafService, "ListAvailableManagedRuleGroups", {
        Scope: scope,
        ...(marker ? { NextMarker: marker } : {}),
      })
      const page = output.ManagedRuleGroups ?? []
      for (const g of page) {
        groups.push({ vendor: g.VendorName, name: g.Name, description: g.Description ?? "" })
      }
      marker = page.length > 0 ? (output.NextMarker ?? undefined) : undefined
    } while (marker)
    return groups
  },

  /** Every resource a web ACL is in front of, one ListResourcesForWebACL per resource type. */
  listAssociations: async (instance: string, arn: string): Promise<WafAssociation[]> => {
    const perType = await Promise.all(
      wafResourceTypes.map(async ({ value }) => {
        const output = await call<{ ResourceArns: string[] | null }>(
          instance,
          wafService,
          "ListResourcesForWebACL",
          { WebACLArn: arn, ResourceType: value },
        )
        return (output.ResourceArns ?? []).map((resource) => ({
          resourceType: value,
          arn: resource,
        }))
      }),
    )
    return perType.flat()
  },

  /** Puts a web ACL in front of a resource, by the resource's ARN. */
  associate: (instance: string, aclArn: string, resourceArn: string) =>
    call(instance, wafService, "AssociateWebACL", {
      WebACLArn: aclArn,
      ResourceArn: resourceArn,
    }),

  /** Takes whatever web ACL is in front of a resource away from it. */
  disassociate: (instance: string, resourceArn: string) =>
    call(instance, wafService, "DisassociateWebACL", { ResourceArn: resourceArn }),

  /**
   * The requests WAF sampled for one rule's (or the web ACL's own) metric
   * name over the last three hours, newest first.
   */
  sampledRequests: async (
    instance: string,
    acl: { scope: WafScope; arn: string },
    metricName: string,
  ): Promise<WafSampledRequest[]> => {
    const end = new Date()
    // A minute inside the window, since WAF refuses a start that is three hours old.
    const start = new Date(end.getTime() - wafSampleHours * 3600_000 + 60_000)
    const output = await call<{ SampledRequests: WafSampledRequestJson[] | null }>(
      instance,
      wafService,
      "GetSampledRequests",
      {
        WebAclArn: acl.arn,
        Scope: acl.scope,
        RuleMetricName: metricName,
        MaxItems: wafMaxSamples,
        TimeWindow: { StartTime: start.toISOString(), EndTime: end.toISOString() },
      },
    )
    const samples = (output.SampledRequests ?? []).map((s) => ({
      time: s.Timestamp ?? "",
      clientIp: s.Request.ClientIP ?? "",
      country: s.Request.Country ?? "",
      method: s.Request.Method ?? "",
      uri: s.Request.URI ?? "",
      action: s.Action ?? "",
      ruleInGroup: s.RuleNameWithinRuleGroup ?? "",
    }))
    return samples.sort((a, b) => b.time.localeCompare(a.time))
  },

  /** Every IP set in a scope, with its addresses, sorted by name. */
  listIpSets: async (instance: string, scope: WafScope): Promise<WafIpSet[]> => {
    const summaries = await wafListAll(instance, "ListIPSets", scope)
    // The list leaves out the addresses, so each IP set is read too.
    const ipSets = await Promise.all(
      summaries.map(async (s) => {
        const output = await wafGetIpSetJson(instance, { scope, name: s.Name, id: s.Id })
        const ipSet = output.IPSet
        return {
          scope,
          name: ipSet.Name,
          id: ipSet.Id,
          arn: ipSet.ARN,
          description: ipSet.Description ?? "",
          version: ipSet.IPAddressVersion,
          addresses: ipSet.Addresses ?? [],
        }
      }),
    )
    return ipSets.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an IP set and returns its ID. */
  createIpSet: async (instance: string, ipSet: WafNewIpSet): Promise<string> => {
    const output = await call<{ Summary: WafSummaryJson }>(instance, wafService, "CreateIPSet", {
      Scope: ipSet.scope,
      Name: ipSet.name,
      ...(ipSet.description ? { Description: ipSet.description } : {}),
      IPAddressVersion: ipSet.version,
      Addresses: ipSet.addresses,
    })
    return output.Summary.Id
  },

  /** Replaces an IP set's addresses, with the lock token it has now; its description stays. */
  setIpSetAddresses: async (instance: string, ipSet: WafIpSet, addresses: string[]) => {
    const current = await wafGetIpSetJson(instance, ipSet)
    const description = current.IPSet.Description
    await call(instance, wafService, "UpdateIPSet", {
      Scope: ipSet.scope,
      Name: ipSet.name,
      Id: ipSet.id,
      ...(description ? { Description: description } : {}),
      Addresses: addresses,
      LockToken: current.LockToken,
    })
  },

  /** Deletes an IP set, with the lock token it has now. */
  deleteIpSet: async (instance: string, ipSet: WafIpSet) => {
    const current = await wafGetIpSetJson(instance, ipSet)
    await call(instance, wafService, "DeleteIPSet", {
      Scope: ipSet.scope,
      Name: ipSet.name,
      Id: ipSet.id,
      LockToken: current.LockToken,
    })
  },
}

// --- CloudFront ---

/** The managed cache policies a new distribution can use, by their names. */
export const distributionCachePolicies = {
  optimized: "Managed-CachingOptimized",
  disabled: "Managed-CachingDisabled",
} as const

/** Which managed cache policy a new distribution uses. */
export type DistributionCaching = keyof typeof distributionCachePolicies

/** How a cache behavior answers viewers' HTTP and HTTPS requests. */
export const distributionViewerProtocolPolicies = [
  "redirect-to-https",
  "https-only",
  "allow-all",
] as const

export type DistributionViewerProtocolPolicy = (typeof distributionViewerProtocolPolicies)[number]

/** The events a CloudFront Function can run on. */
export const distributionFunctionEvents = ["viewer-request", "viewer-response"] as const

export type DistributionFunctionEvent = (typeof distributionFunctionEvents)[number]

/** A distribution as the list shows it. */
export type DistributionSummary = {
  id: string
  arn: string
  /** Where viewers reach it. On an instance, the host:port of the distribution's own listener. */
  domainName: string
  /** InProgress while a change propagates, then Deployed. */
  status: string
  enabled: boolean
  comment: string
  /** Each origin's domain name. */
  originDomains: string[]
}

/** One origin: where the distribution fetches what viewers ask for. */
export type DistributionOrigin = {
  id: string
  domainName: string
  /** S3, Custom or VPC. */
  type: string
  path: string
  originAccessControlId?: string
}

/** A function that runs on one event of a cache behavior. */
export type DistributionFunctionAssociation = { event: string; functionArn: string }

/** One cache behavior: how the requests it matches are answered. */
export type DistributionCacheBehavior = {
  /** The path pattern it matches; undefined for the default behavior, which matches the rest. */
  pathPattern?: string
  targetOriginId: string
  viewerProtocolPolicy: string
  cachePolicyId?: string
  allowedMethods: string[]
  functions: DistributionFunctionAssociation[]
}

/** A distribution as its page shows it. */
export type DistributionDetails = DistributionSummary & {
  priceClass: string
  aliases: string[]
  defaultRootObject: string
  /** The web ACL that protects it; empty when there's none. */
  webAclId: string
  lastModified: string
  origins: DistributionOrigin[]
  /** The default behavior first, then the others in the order they're matched. */
  behaviors: DistributionCacheBehavior[]
}

/** Where a new distribution fetches from: an S3 bucket, or any other domain. */
export type NewDistributionOrigin =
  | {
      type: "s3"
      bucket: string
      /** Adds the bucket policy statement that lets the distribution read the bucket. */
      allowRead: boolean
    }
  | { type: "custom"; domainName: string }

/** What creating a distribution takes. */
export type NewDistribution = {
  origin: NewDistributionOrigin
  defaultRootObject: string
  viewerProtocolPolicy: DistributionViewerProtocolPolicy
  caching: DistributionCaching
  comment: string
}

/** A created distribution: its ID, and why the bucket policy couldn't be added, if it couldn't. */
export type CreatedDistribution = { id: string; policyError?: string }

/** Where deleting a distribution is: it must be disabled and deployed before it can go. */
export type DistributionDeleteStep = "disabling" | "deploying" | "deleting"

/** An invalidation: paths removed from the distribution's edge caches. */
export type DistributionInvalidation = { id: string; status: string; created: string }

/** A CloudFront Function's LIVE stage, which a cache behavior can run. */
export type DistributionFunction = { name: string; arn: string }

/** A cache policy: how long the edge caches answers, and what it caches them by. */
export type DistributionCachePolicy = { id: string; name: string; managed: boolean }

// The parts of CloudFront's outputs the UI reads, as the engine encodes them.
// CloudFront writes each list as Quantity plus Items.
type DistributionItems<T> = { Quantity: number; Items: T[] | null }
type DistributionOriginShape = {
  Id: string
  DomainName: string
  OriginPath: string | null
  OriginAccessControlId: string | null
  S3OriginConfig: object | null
  CustomOriginConfig: object | null
  VpcOriginConfig: object | null
}
type DistributionBehaviorShape = {
  PathPattern?: string
  TargetOriginId: string
  ViewerProtocolPolicy: string
  CachePolicyId: string | null
  AllowedMethods: DistributionItems<string> | null
  FunctionAssociations: DistributionItems<{ EventType: string; FunctionARN: string }> | null
}
/** A distribution's configuration; the members the UI doesn't read are sent back as they came. */
type DistributionConfigShape = Record<string, unknown> & {
  Comment: string
  Enabled: boolean
  DefaultRootObject: string | null
  PriceClass: string | null
  WebACLId: string | null
  Aliases: DistributionItems<string> | null
  Origins: DistributionItems<DistributionOriginShape>
  DefaultCacheBehavior: DistributionBehaviorShape
  CacheBehaviors: DistributionItems<DistributionBehaviorShape> | null
}
type DistributionShape = {
  Id: string
  ARN: string
  DomainName: string
  Status: string
  LastModifiedTime: string
  DistributionConfig: DistributionConfigShape
}
type DistributionGetOutput = { Distribution: DistributionShape; ETag: string }
type DistributionConfigOutput = { DistributionConfig: DistributionConfigShape; ETag: string }
type DistributionListOutput = {
  DistributionList: {
    Items:
      | {
          Id: string
          ARN: string
          DomainName: string
          Status: string
          Enabled: boolean
          Comment: string
          Origins: DistributionItems<{ DomainName: string }>
        }[]
      | null
    NextMarker: string | null
  }
}
type DistributionInvalidationsOutput = {
  InvalidationList: {
    Items: { Id: string; Status: string; CreateTime: string }[] | null
    NextMarker: string | null
  }
}
type DistributionFunctionsOutput = {
  FunctionList: {
    Items: { Name: string; FunctionMetadata: { FunctionARN: string } }[] | null
    NextMarker: string | null
  }
}
type DistributionCachePoliciesOutput = {
  CachePolicyList: {
    Items:
      | { Type: string; CachePolicy: { Id: string; CachePolicyConfig: { Name: string } } }[]
      | null
    NextMarker: string | null
  }
}
type DistributionAccessControlsOutput = {
  OriginAccessControlList: {
    Items: { Id: string; Name: string }[] | null
    NextMarker: string | null
  }
}

const cloudFrontService = "cloudfront"

/** How often deleting a distribution checks whether it is deployed yet. */
const distributionDeployPollMs = 1_000

/** How long deleting waits for a disabled distribution to deploy; AWS can take minutes. */
const distributionDeployTimeoutMs = 30 * 60_000

/** The items of a CloudFront list; null when it has none. */
function distributionItems<T>(list: DistributionItems<T> | null | undefined): T[] {
  return list?.Items ?? []
}

/** A CloudFront list as the engine takes it: its items and how many there are. */
function toDistributionItems<T>(items: T[]): DistributionItems<T> {
  return { Quantity: items.length, Items: items }
}

/** The type of an origin, from which of its configurations is set. */
function distributionOriginType(origin: DistributionOriginShape): string {
  if (origin.S3OriginConfig) {
    return "S3"
  }
  if (origin.VpcOriginConfig) {
    return "VPC"
  }
  return "Custom"
}

function toDistributionBehavior(behavior: DistributionBehaviorShape): DistributionCacheBehavior {
  return {
    pathPattern: behavior.PathPattern,
    targetOriginId: behavior.TargetOriginId,
    viewerProtocolPolicy: behavior.ViewerProtocolPolicy,
    cachePolicyId: behavior.CachePolicyId || undefined,
    allowedMethods: distributionItems(behavior.AllowedMethods),
    functions: distributionItems(behavior.FunctionAssociations).map((f) => ({
      event: f.EventType,
      functionArn: f.FunctionARN,
    })),
  }
}

function toDistributionDetails(distribution: DistributionShape): DistributionDetails {
  const config = distribution.DistributionConfig
  const origins = distributionItems(config.Origins)
  const behaviors = [config.DefaultCacheBehavior, ...distributionItems(config.CacheBehaviors)]
  return {
    id: distribution.Id,
    arn: distribution.ARN,
    domainName: distribution.DomainName,
    status: distribution.Status,
    enabled: config.Enabled,
    comment: config.Comment,
    originDomains: origins.map((o) => o.DomainName),
    priceClass: config.PriceClass ?? "",
    aliases: distributionItems(config.Aliases),
    defaultRootObject: config.DefaultRootObject ?? "",
    webAclId: config.WebACLId ?? "",
    lastModified: distribution.LastModifiedTime,
    origins: origins.map((o) => ({
      id: o.Id,
      domainName: o.DomainName,
      type: distributionOriginType(o),
      path: o.OriginPath ?? "",
      originAccessControlId: o.OriginAccessControlId || undefined,
    })),
    behaviors: behaviors.map(toDistributionBehavior),
  }
}

/** A distribution, with its status and configuration. */
function getDistributionShape(instance: string, id: string) {
  return call<DistributionGetOutput>(instance, cloudFrontService, "GetDistribution", { Id: id })
}

/** A distribution's configuration and the ETag an update must name. */
function getDistributionConfig(instance: string, id: string) {
  return call<DistributionConfigOutput>(instance, cloudFrontService, "GetDistributionConfig", {
    Id: id,
  })
}

/** Reads a distribution's configuration, changes it and writes it back. */
async function changeDistributionConfig(
  instance: string,
  id: string,
  change: (config: DistributionConfigShape) => DistributionConfigShape,
) {
  const current = await getDistributionConfig(instance, id)
  await call(instance, cloudFrontService, "UpdateDistribution", {
    Id: id,
    IfMatch: current.ETag,
    DistributionConfig: change(current.DistributionConfig),
  })
}

/** Waits until a distribution's last change has propagated, so it reports Deployed. */
async function waitUntilDistributionDeployed(instance: string, id: string) {
  const deadline = Date.now() + distributionDeployTimeoutMs
  while (Date.now() < deadline) {
    const output = await getDistributionShape(instance, id)
    if (output.Distribution.Status === "Deployed") {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, distributionDeployPollMs))
  }
  throw new Error(`Distribution ${id} didn't finish deploying in 30 minutes`)
}

/** The ID of a managed cache policy, by its name. */
async function managedCachePolicyId(instance: string, name: string): Promise<string> {
  const policies = await cloudFront.listCachePolicies(instance)
  const policy = policies.find((p) => p.managed && p.name === name)
  if (!policy) {
    throw new Error(`The instance has no managed cache policy ${name}`)
  }
  return policy.id
}

/** A bucket's regional domain name, which a distribution fetches its objects from. */
async function bucketOriginDomain(instance: string, bucket: string): Promise<string> {
  const output = await call<{ LocationConstraint: string | null }>(
    instance,
    "s3",
    "GetBucketLocation",
    { Bucket: bucket },
  )
  // A bucket in us-east-1 has no location constraint.
  const region = output.LocationConstraint || "us-east-1"
  return `${bucket}.s3.${region}.amazonaws.com`
}

/**
 * The ID of the origin access control named after an origin's domain, created
 * when there's none yet. It makes the distribution sign its requests to the bucket.
 */
async function originAccessControlFor(instance: string, originDomain: string): Promise<string> {
  let marker: string | undefined
  do {
    const output = await call<DistributionAccessControlsOutput>(
      instance,
      cloudFrontService,
      "ListOriginAccessControls",
      marker ? { Marker: marker } : {},
    )
    const list = output.OriginAccessControlList
    const match = (list.Items ?? []).find((c) => c.Name === originDomain)
    if (match) {
      return match.Id
    }
    marker = list.NextMarker ?? undefined
  } while (marker)
  const created = await call<{ OriginAccessControl: { Id: string } }>(
    instance,
    cloudFrontService,
    "CreateOriginAccessControl",
    {
      OriginAccessControlConfig: {
        Name: originDomain,
        Description: "Lets CloudFront read the bucket (made by Slipwork)",
        OriginAccessControlOriginType: "s3",
        SigningBehavior: "always",
        SigningProtocol: "sigv4",
      },
    },
  )
  return created.OriginAccessControl.Id
}

/** The origin a new distribution fetches from, as CreateDistribution takes it. */
async function newDistributionOriginShape(instance: string, origin: NewDistributionOrigin) {
  if (origin.type === "custom") {
    const domainName = origin.domainName.trim()
    return {
      Id: `custom-${domainName}`,
      DomainName: domainName,
      CustomOriginConfig: { HTTPPort: 80, HTTPSPort: 443, OriginProtocolPolicy: "https-only" },
    }
  }
  const domainName = await bucketOriginDomain(instance, origin.bucket)
  return {
    Id: `s3-${origin.bucket}`,
    DomainName: domainName,
    OriginAccessControlId: await originAccessControlFor(instance, domainName),
    // Empty: the origin access control signs the requests, not a legacy identity.
    S3OriginConfig: { OriginAccessIdentity: "" },
  }
}

export const cloudFront = {
  /** Every distribution, following NextMarker through the pages. */
  listDistributions: async (instance: string): Promise<DistributionSummary[]> => {
    const distributions: DistributionSummary[] = []
    let marker: string | undefined
    do {
      const output = await call<DistributionListOutput>(
        instance,
        cloudFrontService,
        "ListDistributions",
        marker ? { Marker: marker } : {},
      )
      const list = output.DistributionList
      for (const d of list.Items ?? []) {
        distributions.push({
          id: d.Id,
          arn: d.ARN,
          domainName: d.DomainName,
          status: d.Status,
          enabled: d.Enabled,
          comment: d.Comment,
          originDomains: distributionItems(d.Origins).map((o) => o.DomainName),
        })
      }
      marker = list.NextMarker ?? undefined
    } while (marker)
    return distributions
  },

  /** One distribution, with its origins and cache behaviors. */
  getDistribution: async (instance: string, id: string): Promise<DistributionDetails> => {
    const output = await getDistributionShape(instance, id)
    return toDistributionDetails(output.Distribution)
  },

  /**
   * Creates an enabled distribution with one origin and a default cache
   * behavior. An S3 origin gets an origin access control; with allowRead, the
   * bucket's policy then lets the distribution read it, which needs the
   * distribution's ARN, so it comes after the create.
   */
  createDistribution: async (
    instance: string,
    distribution: NewDistribution,
  ): Promise<CreatedDistribution> => {
    const origin = await newDistributionOriginShape(instance, distribution.origin)
    const cachePolicyName = distributionCachePolicies[distribution.caching]
    const cachePolicyId = await managedCachePolicyId(instance, cachePolicyName)
    const output = await call<DistributionGetOutput>(
      instance,
      cloudFrontService,
      "CreateDistribution",
      {
        DistributionConfig: {
          CallerReference: `slipwork-${crypto.randomUUID()}`,
          Comment: distribution.comment.trim(),
          Enabled: true,
          DefaultRootObject: distribution.defaultRootObject.trim(),
          Origins: toDistributionItems([origin]),
          DefaultCacheBehavior: {
            TargetOriginId: origin.Id,
            ViewerProtocolPolicy: distribution.viewerProtocolPolicy,
            CachePolicyId: cachePolicyId,
          },
        },
      },
    )
    const created = output.Distribution
    if (distribution.origin.type !== "s3" || !distribution.origin.allowRead) {
      return { id: created.Id }
    }
    try {
      await cloudFront.allowDistributionRead(instance, distribution.origin.bucket, created.ARN)
    } catch (err) {
      const policyError = err instanceof Error ? err.message : String(err)
      return { id: created.Id, policyError }
    }
    return { id: created.Id }
  },

  /**
   * Adds the statement that lets one distribution read a bucket's objects:
   * cloudfront.amazonaws.com may call s3:GetObject when AWS:SourceArn is the
   * distribution. Added only once; the policy's other statements are kept.
   */
  allowDistributionRead: async (instance: string, bucket: string, distributionArn: string) => {
    let current: string | null = null
    try {
      const output = await call<{ Policy: string | null }>(instance, "s3", "GetBucketPolicy", {
        Bucket: bucket,
      })
      current = output.Policy
    } catch (err) {
      if (!hasCode(err, "NoSuchBucketPolicy")) {
        throw err
      }
    }
    const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
    const statements = [policy.Statement ?? []].flat()
    const wanted: PolicyStatement = {
      Effect: "Allow",
      Principal: { Service: "cloudfront.amazonaws.com" },
      Action: "s3:GetObject",
      Resource: `arn:aws:s3:::${bucket}/*`,
      Condition: { StringEquals: { "AWS:SourceArn": distributionArn } },
    }
    const present = statements.some((s) => JSON.stringify(s) === JSON.stringify(wanted))
    if (present) {
      return
    }
    await call(instance, "s3", "PutBucketPolicy", {
      Bucket: bucket,
      Policy: JSON.stringify({ ...policy, Statement: [...statements, wanted] }),
    })
  },

  /** Enables or disables a distribution; a disabled one serves nothing. */
  setEnabled: (instance: string, id: string, enabled: boolean) =>
    changeDistributionConfig(instance, id, (config) => ({ ...config, Enabled: enabled })),

  /** Replaces the functions the default cache behavior runs. */
  setDefaultBehaviorFunctions: (
    instance: string,
    id: string,
    functions: DistributionFunctionAssociation[],
  ) =>
    changeDistributionConfig(instance, id, (config) => {
      const associations = functions.map((f) => ({
        EventType: f.event,
        FunctionARN: f.functionArn,
      }))
      const behavior = { ...config.DefaultCacheBehavior }
      behavior.FunctionAssociations = toDistributionItems(associations)
      return { ...config, DefaultCacheBehavior: behavior }
    }),

  /** Sets the web ACL that protects a distribution; empty removes it. */
  setWebAcl: (instance: string, id: string, webAclId: string) =>
    changeDistributionConfig(instance, id, (config) => ({ ...config, WebACLId: webAclId.trim() })),

  /**
   * Deletes a distribution. CloudFront deletes only a disabled, deployed one,
   * so an enabled one is disabled first, then waited for. onStep tells where it is.
   */
  deleteDistribution: async (
    instance: string,
    id: string,
    onStep: (step: DistributionDeleteStep) => void,
  ) => {
    const current = await getDistributionConfig(instance, id)
    if (current.DistributionConfig.Enabled) {
      onStep("disabling")
      await call(instance, cloudFrontService, "UpdateDistribution", {
        Id: id,
        IfMatch: current.ETag,
        DistributionConfig: { ...current.DistributionConfig, Enabled: false },
      })
    }
    onStep("deploying")
    await waitUntilDistributionDeployed(instance, id)
    onStep("deleting")
    // The disable changed the ETag, so the delete names the latest one.
    const latest = await getDistributionConfig(instance, id)
    await call(instance, cloudFrontService, "DeleteDistribution", { Id: id, IfMatch: latest.ETag })
  },

  /** A distribution's invalidations, newest first. */
  listInvalidations: async (instance: string, id: string): Promise<DistributionInvalidation[]> => {
    const invalidations: DistributionInvalidation[] = []
    let marker: string | undefined
    do {
      const output = await call<DistributionInvalidationsOutput>(
        instance,
        cloudFrontService,
        "ListInvalidations",
        { DistributionId: id, ...(marker ? { Marker: marker } : {}) },
      )
      const list = output.InvalidationList
      for (const i of list.Items ?? []) {
        invalidations.push({ id: i.Id, status: i.Status, created: i.CreateTime })
      }
      marker = list.NextMarker ?? undefined
    } while (marker)
    return invalidations.sort((a, b) => b.created.localeCompare(a.created))
  },

  /** Removes the objects the paths match from the distribution's edge caches. */
  createInvalidation: (instance: string, id: string, paths: string[]) =>
    call(instance, cloudFrontService, "CreateInvalidation", {
      DistributionId: id,
      InvalidationBatch: {
        CallerReference: `slipwork-${crypto.randomUUID()}`,
        Paths: toDistributionItems(paths),
      },
    }),

  /** Every CloudFront Function's LIVE stage, which is what a cache behavior can run. */
  listLiveFunctions: async (instance: string): Promise<DistributionFunction[]> => {
    const functions: DistributionFunction[] = []
    let marker: string | undefined
    do {
      const output = await call<DistributionFunctionsOutput>(
        instance,
        cloudFrontService,
        "ListFunctions",
        { Stage: "LIVE", ...(marker ? { Marker: marker } : {}) },
      )
      const list = output.FunctionList
      for (const f of list.Items ?? []) {
        functions.push({ name: f.Name, arn: f.FunctionMetadata.FunctionARN })
      }
      marker = list.NextMarker ?? undefined
    } while (marker)
    return functions.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Every cache policy, managed and custom. */
  listCachePolicies: async (instance: string): Promise<DistributionCachePolicy[]> => {
    const policies: DistributionCachePolicy[] = []
    let marker: string | undefined
    do {
      const output = await call<DistributionCachePoliciesOutput>(
        instance,
        cloudFrontService,
        "ListCachePolicies",
        marker ? { Marker: marker } : {},
      )
      const list = output.CachePolicyList
      for (const p of list.Items ?? []) {
        policies.push({
          id: p.CachePolicy.Id,
          name: p.CachePolicy.CachePolicyConfig.Name,
          managed: p.Type === "managed",
        })
      }
      marker = list.NextMarker ?? undefined
    } while (marker)
    return policies
  },
}

/** Whether a distribution's domain name is one this machine can't reach (CloudFront's own zone). */
function isCloudFrontZoneName(domainName: string): boolean {
  return domainName.endsWith(".cloudfront.net")
}

/**
 * The base URLs at which an instance serves a distribution: its domain name,
 * which on an instance is the host:port of the distribution's own listener,
 * and the reserved path /_aws/cloudfront/<id> under the instance's endpoint.
 */
export function distributionUrls(
  distribution: { id: string; domainName: string },
  endpoint: string | undefined,
): string[] {
  const urls: string[] = []
  if (distribution.domainName && !isCloudFrontZoneName(distribution.domainName)) {
    urls.push(`https://${distribution.domainName}`)
  }
  if (endpoint) {
    urls.push(`${endpoint}/_aws/cloudfront/${distribution.id}`)
  }
  return urls
}

/** A curl command that fetches one path from a distribution, skipping the certificate check. */
export function distributionCurlExample(baseUrl: string, path: string): string {
  return `curl -k ${baseUrl}${path}`
}

// --- VPC ---

/** EC2's service ID; VPC networking is part of EC2's API. */
const ec2Service = "ec2"

/** A VPC as the list and its page show it. dnsHostnames and dnsSupport come from DescribeVpcAttribute. */
export type Vpc = {
  id: string
  name: string
  /** The primary IPv4 CIDR block. */
  cidr: string
  /** Every associated IPv4 CIDR block, the primary one first. */
  cidrs: string[]
  isDefault: boolean
  state: string
  dnsHostnames: boolean
  dnsSupport: boolean
}

/** A subnet: a range of a VPC's addresses in one availability zone. */
export type VpcSubnet = {
  id: string
  name: string
  cidr: string
  availabilityZone: string
  availableIps: number
  /** Whether network interfaces launched in it get a public IPv4 address. */
  mapPublicIp: boolean
}

/** One route: where traffic for a destination goes next. */
export type VpcRoute = {
  /** An IPv4 or IPv6 CIDR block, or a prefix list ID. */
  destination: string
  /** What the route sends traffic to: "local", a gateway ID, and so on. */
  nextHop: string
  state: string
  origin: string
  /** Only a route someone created can be deleted; the VPC's local route can't. */
  deletable: boolean
}

/** A route table's link to a subnet, or the main mark that makes it the VPC's default. */
export type VpcRouteTableAssociation = {
  id: string
  /** Missing on the main association, which applies to every subnet without its own. */
  subnetId?: string
  main: boolean
}

/** A route table and its routes. */
export type VpcRouteTable = {
  id: string
  name: string
  main: boolean
  associations: VpcRouteTableAssociation[]
  routes: VpcRoute[]
}

/** An internet gateway and the VPCs it's attached to. */
export type VpcInternetGateway = {
  id: string
  name: string
  attachedVpcs: string[]
}

/** A security group, with how many inbound and outbound rules it has. */
export type VpcSecurityGroup = {
  id: string
  name: string
  description: string
  vpcId: string
  /** The group named "default" that every VPC has; EC2 won't delete it. */
  isDefault: boolean
  inboundRules: number
  outboundRules: number
}

/** One security group rule, inbound or outbound. */
export type VpcSecurityGroupRule = {
  id: string
  egress: boolean
  /** tcp, udp, icmp, or -1 for every protocol. */
  protocol: string
  /** -1 for icmp's every type, and for every protocol. */
  fromPort: number
  toPort: number
  /** The source (inbound) or destination (outbound): a CIDR block, a group or a prefix list. */
  peer: string
  description: string
}

/** The protocols a new rule offers; "-1" is every protocol. */
export const vpcRuleProtocols = ["tcp", "udp", "icmp", "-1"] as const

export type VpcRuleProtocol = (typeof vpcRuleProtocols)[number]

/** What the add rule form writes. icmp and every protocol take no ports. */
export type VpcNewRule = {
  egress: boolean
  protocol: VpcRuleProtocol
  fromPort?: number
  toPort?: number
  /** A CIDR block, or with peerIsGroup a security group ID. */
  peer: string
  peerIsGroup: boolean
  description?: string
}

/** What the VPC delete is doing while it removes the VPC's contents first. */
export type VpcDeleteStep =
  | "subnets"
  | "routeTables"
  | "internetGateways"
  | "securityGroups"
  | "vpc"

// The parts of EC2's outputs the UI reads, as the engine encodes them: member
// names as keys.
type Ec2Tag = { Key: string; Value: string }
type Ec2Filter = { Name: string; Values: string[] }
type Ec2VpcJson = {
  VpcId: string
  CidrBlock: string
  CidrBlockAssociationSet: { CidrBlock: string; CidrBlockState: { State: string } }[] | null
  IsDefault: boolean
  State: string
  Tags: Ec2Tag[] | null
}
type Ec2VpcAttributeJson = {
  EnableDnsHostnames: { Value: boolean } | null
  EnableDnsSupport: { Value: boolean } | null
}
type Ec2SubnetJson = {
  SubnetId: string
  CidrBlock: string
  AvailabilityZone: string
  AvailableIpAddressCount: number
  MapPublicIpOnLaunch: boolean
  Tags: Ec2Tag[] | null
}
type Ec2RouteJson = {
  DestinationCidrBlock: string | null
  DestinationIpv6CidrBlock: string | null
  DestinationPrefixListId: string | null
  GatewayId: string | null
  NatGatewayId: string | null
  TransitGatewayId: string | null
  VpcPeeringConnectionId: string | null
  NetworkInterfaceId: string | null
  InstanceId: string | null
  EgressOnlyInternetGatewayId: string | null
  CarrierGatewayId: string | null
  LocalGatewayId: string | null
  State: string | null
  Origin: string | null
}
type Ec2RouteTableJson = {
  RouteTableId: string
  Associations: { RouteTableAssociationId: string; SubnetId: string | null; Main: boolean }[] | null
  Routes: Ec2RouteJson[] | null
  Tags: Ec2Tag[] | null
}
type Ec2InternetGatewayJson = {
  InternetGatewayId: string
  Attachments: { VpcId: string; State: string }[] | null
  Tags: Ec2Tag[] | null
}
type Ec2IpPermissionJson = {
  IpRanges: unknown[] | null
  Ipv6Ranges: unknown[] | null
  PrefixListIds: unknown[] | null
  UserIdGroupPairs: unknown[] | null
}
type Ec2SecurityGroupJson = {
  GroupId: string
  GroupName: string
  Description: string
  VpcId: string
  IpPermissions: Ec2IpPermissionJson[] | null
  IpPermissionsEgress: Ec2IpPermissionJson[] | null
}
type Ec2SecurityGroupRuleJson = {
  SecurityGroupRuleId: string
  IsEgress: boolean
  IpProtocol: string
  FromPort: number | null
  ToPort: number | null
  CidrIpv4: string | null
  CidrIpv6: string | null
  PrefixListId: string | null
  ReferencedGroupInfo: { GroupId: string | null } | null
  Description: string | null
}

/** The value of a resource's Name tag, or "" without one. */
function nameTag(tags: Ec2Tag[] | null): string {
  const tag = (tags ?? []).find((t) => t.Key === "Name")
  return tag?.Value ?? ""
}

/** A TagSpecifications entry that names a new resource, or nothing for an empty name. */
function nameTagSpecifications(resourceType: string, name: string) {
  if (!name) return {}
  const tags = [{ Key: "Name", Value: name }]
  return { TagSpecifications: [{ ResourceType: resourceType, Tags: tags }] }
}

/** A filter on one field, e.g. vpc-id. */
function ec2Filter(name: string, value: string): Ec2Filter {
  return { Name: name, Values: [value] }
}

/**
 * Calls an EC2 Describe operation until its last page and returns every item
 * of its list, which EC2 names after the operation: DescribeVpcs returns Vpcs.
 */
async function describeAll<T>(instance: string, operation: string, input: object): Promise<T[]> {
  const listMember = operation.replace(/^Describe/, "")
  const items: T[] = []
  let token: string | undefined
  do {
    const page = await call<Record<string, unknown>>(instance, ec2Service, operation, {
      ...input,
      ...(token ? { NextToken: token } : {}),
    })
    const list = (page[listMember] as T[] | null) ?? []
    items.push(...list)
    token = (page.NextToken as string | null) ?? undefined
  } while (token)
  return items
}

/** Reads one boolean attribute of a VPC: enableDnsHostnames or enableDnsSupport. */
async function vpcAttribute(
  instance: string,
  vpcId: string,
  attribute: "enableDnsHostnames" | "enableDnsSupport",
): Promise<boolean> {
  const output = await call<Ec2VpcAttributeJson>(instance, ec2Service, "DescribeVpcAttribute", {
    VpcId: vpcId,
    Attribute: attribute,
  })
  const value = output.EnableDnsHostnames ?? output.EnableDnsSupport
  return value?.Value ?? false
}

async function toVpc(instance: string, v: Ec2VpcJson): Promise<Vpc> {
  const associated = (v.CidrBlockAssociationSet ?? []).filter(
    (a) => a.CidrBlockState.State === "associated",
  )
  const secondary = associated.map((a) => a.CidrBlock).filter((c) => c !== v.CidrBlock)
  const [dnsHostnames, dnsSupport] = await Promise.all([
    vpcAttribute(instance, v.VpcId, "enableDnsHostnames"),
    vpcAttribute(instance, v.VpcId, "enableDnsSupport"),
  ])
  return {
    id: v.VpcId,
    name: nameTag(v.Tags),
    cidr: v.CidrBlock,
    cidrs: [v.CidrBlock, ...secondary],
    isDefault: v.IsDefault,
    state: v.State,
    dnsHostnames,
    dnsSupport,
  }
}

function toVpcSubnet(s: Ec2SubnetJson): VpcSubnet {
  return {
    id: s.SubnetId,
    name: nameTag(s.Tags),
    cidr: s.CidrBlock,
    availabilityZone: s.AvailabilityZone,
    availableIps: s.AvailableIpAddressCount,
    mapPublicIp: s.MapPublicIpOnLaunch,
  }
}

/** Where a route sends traffic: the first of its next-hop members that is set. */
function routeNextHop(r: Ec2RouteJson): string {
  const hops = [
    r.GatewayId,
    r.NatGatewayId,
    r.TransitGatewayId,
    r.VpcPeeringConnectionId,
    r.NetworkInterfaceId,
    r.InstanceId,
    r.EgressOnlyInternetGatewayId,
    r.CarrierGatewayId,
    r.LocalGatewayId,
  ]
  return hops.find((hop) => hop) ?? "—"
}

function toVpcRoute(r: Ec2RouteJson): VpcRoute {
  const destination = r.DestinationCidrBlock ?? r.DestinationIpv6CidrBlock
  const nextHop = routeNextHop(r)
  return {
    destination: destination ?? r.DestinationPrefixListId ?? "—",
    nextHop,
    state: r.State ?? "",
    origin: r.Origin ?? "",
    // DeleteRoute takes a CIDR block; the local route and propagated ones aren't ours to delete.
    deletable: destination !== null && nextHop !== "local" && r.Origin === "CreateRoute",
  }
}

function toVpcRouteTable(t: Ec2RouteTableJson): VpcRouteTable {
  const associations = (t.Associations ?? []).map((a) => ({
    id: a.RouteTableAssociationId,
    subnetId: a.SubnetId ?? undefined,
    main: a.Main,
  }))
  return {
    id: t.RouteTableId,
    name: nameTag(t.Tags),
    main: associations.some((a) => a.main),
    associations,
    routes: (t.Routes ?? []).map(toVpcRoute),
  }
}

function toVpcInternetGateway(g: Ec2InternetGatewayJson): VpcInternetGateway {
  return {
    id: g.InternetGatewayId,
    name: nameTag(g.Tags),
    attachedVpcs: (g.Attachments ?? []).map((a) => a.VpcId),
  }
}

/** How many rules a list of permissions holds: one per CIDR block, group or prefix list. */
function countRules(permissions: Ec2IpPermissionJson[] | null): number {
  let count = 0
  for (const p of permissions ?? []) {
    count += (p.IpRanges ?? []).length
    count += (p.Ipv6Ranges ?? []).length
    count += (p.PrefixListIds ?? []).length
    count += (p.UserIdGroupPairs ?? []).length
  }
  return count
}

function toVpcSecurityGroup(g: Ec2SecurityGroupJson): VpcSecurityGroup {
  return {
    id: g.GroupId,
    name: g.GroupName,
    description: g.Description,
    vpcId: g.VpcId,
    isDefault: g.GroupName === "default",
    inboundRules: countRules(g.IpPermissions),
    outboundRules: countRules(g.IpPermissionsEgress),
  }
}

function toVpcSecurityGroupRule(r: Ec2SecurityGroupRuleJson): VpcSecurityGroupRule {
  const group = r.ReferencedGroupInfo?.GroupId
  const peer = r.CidrIpv4 ?? r.CidrIpv6 ?? r.PrefixListId ?? group ?? "—"
  return {
    id: r.SecurityGroupRuleId,
    egress: r.IsEgress,
    protocol: r.IpProtocol,
    fromPort: r.FromPort ?? -1,
    toPort: r.ToPort ?? -1,
    peer,
    description: r.Description ?? "",
  }
}

/** A new rule as one EC2 IpPermission. */
function toIpPermission(rule: VpcNewRule) {
  const description = rule.description ? { Description: rule.description } : {}
  const withPorts = rule.protocol === "tcp" || rule.protocol === "udp"
  return {
    IpProtocol: rule.protocol,
    // icmp's -1 means every type and code; every protocol takes no ports.
    ...(withPorts ? { FromPort: rule.fromPort, ToPort: rule.toPort } : {}),
    ...(rule.protocol === "icmp" ? { FromPort: -1, ToPort: -1 } : {}),
    ...(rule.peerIsGroup
      ? { UserIdGroupPairs: [{ GroupId: rule.peer, ...description }] }
      : { IpRanges: [{ CidrIp: rule.peer, ...description }] }),
  }
}

export const vpc = {
  /** Every VPC, sorted by name then ID. */
  listVpcs: async (instance: string): Promise<Vpc[]> => {
    const items = await describeAll<Ec2VpcJson>(instance, "DescribeVpcs", {})
    const vpcs = await Promise.all(items.map((v) => toVpc(instance, v)))
    return vpcs.sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id))
  },

  /** One VPC, by ID. */
  getVpc: async (instance: string, vpcId: string): Promise<Vpc> => {
    const output = await call<{ Vpcs: Ec2VpcJson[] | null }>(instance, ec2Service, "DescribeVpcs", {
      VpcIds: [vpcId],
    })
    const found = output.Vpcs?.[0]
    if (!found) {
      throw new Error(`VPC ${vpcId} doesn't exist.`)
    }
    return toVpc(instance, found)
  },

  /** Creates a VPC, optionally named and with DNS hostnames on, and returns its ID. */
  createVpc: async (
    instance: string,
    input: { cidr: string; name: string; dnsHostnames: boolean },
  ): Promise<string> => {
    const output = await call<{ Vpc: Ec2VpcJson }>(instance, ec2Service, "CreateVpc", {
      CidrBlock: input.cidr,
      ...nameTagSpecifications("vpc", input.name),
    })
    const vpcId = output.Vpc.VpcId
    if (input.dnsHostnames) {
      await vpc.setDnsHostnames(instance, vpcId, true)
    }
    return vpcId
  },

  /** Turns a VPC's DNS hostnames on or off. */
  setDnsHostnames: (instance: string, vpcId: string, enabled: boolean) =>
    call(instance, ec2Service, "ModifyVpcAttribute", {
      VpcId: vpcId,
      EnableDnsHostnames: { Value: enabled },
    }),

  /** Sets any EC2 resource's Name tag, or removes it when name is empty. */
  setName: (instance: string, resourceId: string, name: string) => {
    if (!name) {
      return call(instance, ec2Service, "DeleteTags", {
        Resources: [resourceId],
        Tags: [{ Key: "Name" }],
      })
    }
    return call(instance, ec2Service, "CreateTags", {
      Resources: [resourceId],
      Tags: [{ Key: "Name", Value: name }],
    })
  },

  /**
   * Deletes a VPC. EC2 refuses while it has subnets, internet gateways,
   * route tables besides the main one, or security groups besides the
   * default one; with cleanup, those are deleted first, reporting each step.
   */
  deleteVpc: async (
    instance: string,
    vpcId: string,
    cleanup: boolean,
    onStep: (step: VpcDeleteStep) => void,
  ): Promise<void> => {
    if (cleanup) {
      // Deleting a subnet also ends its route table associations.
      onStep("subnets")
      for (const subnet of await vpc.listSubnets(instance, vpcId)) {
        await vpc.deleteSubnet(instance, subnet.id)
      }
      onStep("routeTables")
      for (const table of await vpc.listRouteTables(instance, vpcId)) {
        if (table.main) continue
        await vpc.deleteRouteTable(instance, table.id)
      }
      onStep("internetGateways")
      for (const gateway of await vpc.listInternetGateways(instance, vpcId)) {
        await vpc.deleteInternetGateway(instance, gateway.id, vpcId)
      }
      onStep("securityGroups")
      await deleteSecurityGroupsOf(instance, vpcId)
    }
    onStep("vpc")
    await call(instance, ec2Service, "DeleteVpc", { VpcId: vpcId })
  },

  /** A VPC's subnets, sorted by CIDR block. */
  listSubnets: async (instance: string, vpcId: string): Promise<VpcSubnet[]> => {
    const items = await describeAll<Ec2SubnetJson>(instance, "DescribeSubnets", {
      Filters: [ec2Filter("vpc-id", vpcId)],
    })
    return items.map(toVpcSubnet).sort((a, b) => a.cidr.localeCompare(b.cidr))
  },

  /** Creates a subnet in a VPC and returns its ID. An empty zone lets EC2 pick one. */
  createSubnet: async (
    instance: string,
    input: { vpcId: string; cidr: string; availabilityZone: string; name: string },
  ): Promise<string> => {
    const output = await call<{ Subnet: Ec2SubnetJson }>(instance, ec2Service, "CreateSubnet", {
      VpcId: input.vpcId,
      CidrBlock: input.cidr,
      ...(input.availabilityZone ? { AvailabilityZone: input.availabilityZone } : {}),
      ...nameTagSpecifications("subnet", input.name),
    })
    return output.Subnet.SubnetId
  },

  /** Deletes a subnet. */
  deleteSubnet: (instance: string, subnetId: string) =>
    call(instance, ec2Service, "DeleteSubnet", { SubnetId: subnetId }),

  /** The names of the availability zones a subnet can be in. */
  listAvailabilityZones: async (instance: string): Promise<string[]> => {
    const output = await call<{ AvailabilityZones: { ZoneName: string }[] | null }>(
      instance,
      ec2Service,
      "DescribeAvailabilityZones",
      {},
    )
    return (output.AvailabilityZones ?? []).map((z) => z.ZoneName).sort()
  },

  /** A VPC's route tables, the main one first. */
  listRouteTables: async (instance: string, vpcId: string): Promise<VpcRouteTable[]> => {
    const items = await describeAll<Ec2RouteTableJson>(instance, "DescribeRouteTables", {
      Filters: [ec2Filter("vpc-id", vpcId)],
    })
    const tables = items.map(toVpcRouteTable)
    return tables.sort((a, b) => Number(b.main) - Number(a.main) || a.id.localeCompare(b.id))
  },

  /** Creates a route table in a VPC and returns its ID. */
  createRouteTable: async (instance: string, vpcId: string, name: string): Promise<string> => {
    const output = await call<{ RouteTable: Ec2RouteTableJson }>(
      instance,
      ec2Service,
      "CreateRouteTable",
      { VpcId: vpcId, ...nameTagSpecifications("route-table", name) },
    )
    return output.RouteTable.RouteTableId
  },

  /** Deletes a route table; EC2 refuses the main one and one still associated with a subnet. */
  deleteRouteTable: (instance: string, routeTableId: string) =>
    call(instance, ec2Service, "DeleteRouteTable", { RouteTableId: routeTableId }),

  /** Adds a route sending an IPv4 destination to an internet gateway. */
  createRoute: (
    instance: string,
    input: { routeTableId: string; destination: string; gatewayId: string },
  ) =>
    call(instance, ec2Service, "CreateRoute", {
      RouteTableId: input.routeTableId,
      DestinationCidrBlock: input.destination,
      GatewayId: input.gatewayId,
    }),

  /** Deletes the route for an IPv4 destination. */
  deleteRoute: (instance: string, routeTableId: string, destination: string) =>
    call(instance, ec2Service, "DeleteRoute", {
      RouteTableId: routeTableId,
      DestinationCidrBlock: destination,
    }),

  /** Associates a subnet with a route table, replacing the main table for that subnet. */
  associateRouteTable: (instance: string, routeTableId: string, subnetId: string) =>
    call(instance, ec2Service, "AssociateRouteTable", {
      RouteTableId: routeTableId,
      SubnetId: subnetId,
    }),

  /** Ends a subnet's association; the subnet goes back to the main route table. */
  disassociateRouteTable: (instance: string, associationId: string) =>
    call(instance, ec2Service, "DisassociateRouteTable", { AssociationId: associationId }),

  /** The internet gateways attached to a VPC. */
  listInternetGateways: async (instance: string, vpcId: string): Promise<VpcInternetGateway[]> => {
    const items = await describeAll<Ec2InternetGatewayJson>(instance, "DescribeInternetGateways", {
      Filters: [ec2Filter("attachment.vpc-id", vpcId)],
    })
    return items.map(toVpcInternetGateway)
  },

  /** Creates an internet gateway and attaches it to a VPC; returns its ID. */
  createInternetGateway: async (instance: string, vpcId: string, name: string) => {
    const output = await call<{ InternetGateway: Ec2InternetGatewayJson }>(
      instance,
      ec2Service,
      "CreateInternetGateway",
      nameTagSpecifications("internet-gateway", name),
    )
    const gatewayId = output.InternetGateway.InternetGatewayId
    try {
      await call(instance, ec2Service, "AttachInternetGateway", {
        InternetGatewayId: gatewayId,
        VpcId: vpcId,
      })
    } catch (err) {
      // A gateway that couldn't be attached would only be left behind, so it goes too.
      await call(instance, ec2Service, "DeleteInternetGateway", { InternetGatewayId: gatewayId })
      throw err
    }
    return gatewayId
  },

  /** Detaches an internet gateway from a VPC, then deletes it. */
  deleteInternetGateway: async (instance: string, gatewayId: string, vpcId: string) => {
    await call(instance, ec2Service, "DetachInternetGateway", {
      InternetGatewayId: gatewayId,
      VpcId: vpcId,
    })
    await call(instance, ec2Service, "DeleteInternetGateway", { InternetGatewayId: gatewayId })
  },

  /** Every security group, or with vpcId only that VPC's; sorted by name. */
  listSecurityGroups: async (instance: string, vpcId?: string): Promise<VpcSecurityGroup[]> => {
    const filters = vpcId ? { Filters: [ec2Filter("vpc-id", vpcId)] } : {}
    const items = await describeAll<Ec2SecurityGroupJson>(
      instance,
      "DescribeSecurityGroups",
      filters,
    )
    const groups = items.map(toVpcSecurityGroup)
    return groups.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  },

  /** One security group, by ID. */
  getSecurityGroup: async (instance: string, groupId: string): Promise<VpcSecurityGroup> => {
    const output = await call<{ SecurityGroups: Ec2SecurityGroupJson[] | null }>(
      instance,
      ec2Service,
      "DescribeSecurityGroups",
      { GroupIds: [groupId] },
    )
    const found = output.SecurityGroups?.[0]
    if (!found) {
      throw new Error(`Security group ${groupId} doesn't exist.`)
    }
    return toVpcSecurityGroup(found)
  },

  /** Creates a security group in a VPC and returns its ID. */
  createSecurityGroup: async (
    instance: string,
    input: { name: string; description: string; vpcId: string },
  ): Promise<string> => {
    const output = await call<{ GroupId: string }>(instance, ec2Service, "CreateSecurityGroup", {
      GroupName: input.name,
      Description: input.description,
      VpcId: input.vpcId,
    })
    return output.GroupId
  },

  /** Deletes a security group; EC2 refuses the default one and one another group's rule names. */
  deleteSecurityGroup: (instance: string, groupId: string) =>
    call(instance, ec2Service, "DeleteSecurityGroup", { GroupId: groupId }),

  /** A security group's rules, inbound and outbound. */
  listSecurityGroupRules: async (
    instance: string,
    groupId: string,
  ): Promise<VpcSecurityGroupRule[]> => {
    const items = await describeAll<Ec2SecurityGroupRuleJson>(
      instance,
      "DescribeSecurityGroupRules",
      { Filters: [ec2Filter("group-id", groupId)] },
    )
    return items.map(toVpcSecurityGroupRule)
  },

  /** Adds an inbound or outbound rule to a security group. */
  authorizeRule: (instance: string, groupId: string, rule: VpcNewRule) => {
    const operation = rule.egress ? "AuthorizeSecurityGroupEgress" : "AuthorizeSecurityGroupIngress"
    return call(instance, ec2Service, operation, {
      GroupId: groupId,
      IpPermissions: [toIpPermission(rule)],
    })
  },

  /** Removes one rule from a security group, by its rule ID. */
  revokeRule: (instance: string, groupId: string, rule: { id: string; egress: boolean }) => {
    const operation = rule.egress ? "RevokeSecurityGroupEgress" : "RevokeSecurityGroupIngress"
    return call(instance, ec2Service, operation, {
      GroupId: groupId,
      SecurityGroupRuleIds: [rule.id],
    })
  },
}

/**
 * Deletes a VPC's security groups other than the default one. EC2 won't
 * delete a group another group's rule names, so those rules go first.
 */
async function deleteSecurityGroupsOf(instance: string, vpcId: string) {
  const groups = await vpc.listSecurityGroups(instance, vpcId)
  const removable = groups.filter((g) => !g.isDefault)
  const removableIds = new Set(removable.map((g) => g.id))
  for (const group of groups) {
    const rules = await vpc.listSecurityGroupRules(instance, group.id)
    for (const rule of rules) {
      if (removableIds.has(rule.peer)) {
        await vpc.revokeRule(instance, group.id, rule)
      }
    }
  }
  for (const group of removable) {
    await vpc.deleteSecurityGroup(instance, group.id)
  }
}

// --- RDS ---

/** Amazon RDS's service ID. */
const rdsService = "rds"

/** The engines the emulator runs a real endpoint for: PostgreSQL, MySQL and MariaDB. */
export const rdsEngines = ["postgres", "mysql", "mariadb"] as const

export type RdsEngine = (typeof rdsEngines)[number]

/** A few common DB instance classes, smallest first; db.t3.micro is the default. */
export const dbInstanceClasses = [
  "db.t3.micro",
  "db.t3.small",
  "db.t3.medium",
  "db.t4g.micro",
  "db.t4g.small",
  "db.m5.large",
  "db.r5.large",
] as const

/** DB instance statuses that last until nothing more is happening. Any other one is a change. */
const dbSettledStatuses = [
  "available",
  "stopped",
  "failed",
  "storage-full",
  "inaccessible-encryption-credentials",
  "incompatible-network",
  "incompatible-option-group",
  "incompatible-parameters",
  "incompatible-restore",
  "restore-error",
]

/** A DB instance (a database), as the list and its page show it. */
export type DbInstance = {
  identifier: string
  arn: string
  engine: string
  engineVersion: string
  instanceClass: string
  status: string
  storageGb: number
  storageType?: string
  /** Set once the DB instance has an endpoint (not while it's being created). */
  endpointHost?: string
  endpointPort?: number
  masterUsername: string
  /** The database created with the DB instance, when one was named. */
  databaseName?: string
  /** The Secrets Manager secret holding the master password, when RDS manages it. */
  masterSecretArn?: string
  masterSecretStatus?: string
  vpcId?: string
  subnetGroup?: string
  securityGroups: string[]
  availabilityZone?: string
  publiclyAccessible: boolean
  deletionProtection: boolean
  backupRetentionDays: number
  created?: string
  /** Changes waiting for the next maintenance window, as "Member: value". */
  pendingChanges: string[]
}

/** The master password: generated and kept in Secrets Manager, or one typed in. */
export type DbMasterPassword = { managed: true } | { managed: false; password: string }

/** What the create form sends. */
export type DbNewInstance = {
  identifier: string
  engine: RdsEngine
  /** Empty for the engine's default version. */
  engineVersion: string
  instanceClass: string
  storageGb: number
  masterUsername: string
  password: DbMasterPassword
  /** Empty for none. */
  databaseName: string
  publiclyAccessible: boolean
}

/** What the modify form sends. */
export type DbModification = {
  instanceClass: string
  storageGb: number
  backupRetentionDays: number
  deletionProtection: boolean
  /** Now, rather than in the next maintenance window. */
  applyImmediately: boolean
}

/** How a DB instance is deleted: with no final snapshot, or with one of this name. */
export type DbDeletion =
  | { skipFinalSnapshot: true }
  | { skipFinalSnapshot: false; finalSnapshot: string }

/** One snapshot of a DB instance. */
export type DbSnapshot = {
  identifier: string
  arn: string
  /** manual, or automated (RDS's own, which only it deletes). */
  type: string
  status: string
  created?: string
  engine: string
  engineVersion: string
  storageGb: number
  progress?: number
}

/** One event RDS recorded for a source. */
export type DbEvent = {
  date: string
  message: string
  categories: string[]
}

// The parts of RDS's outputs the UI reads, as the engine encodes them.
type RdsDbInstanceJson = {
  DBInstanceIdentifier: string
  DBInstanceArn: string | null
  Engine: string | null
  EngineVersion: string | null
  DBInstanceClass: string | null
  DBInstanceStatus: string | null
  AllocatedStorage: number | null
  StorageType: string | null
  Endpoint: { Address: string | null; Port: number | null } | null
  MasterUsername: string | null
  DBName: string | null
  MasterUserSecret: { SecretArn: string | null; SecretStatus: string | null } | null
  DBSubnetGroup: { DBSubnetGroupName: string | null; VpcId: string | null } | null
  VpcSecurityGroups: { VpcSecurityGroupId: string | null }[] | null
  AvailabilityZone: string | null
  PubliclyAccessible: boolean | null
  DeletionProtection: boolean | null
  BackupRetentionPeriod: number | null
  InstanceCreateTime: string | null
  PendingModifiedValues: Record<string, unknown> | null
}
type RdsDescribeDbInstancesOutput = {
  DBInstances: RdsDbInstanceJson[] | null
  Marker: string | null
}
type RdsDbSnapshotJson = {
  DBSnapshotIdentifier: string
  DBSnapshotArn: string | null
  SnapshotType: string | null
  Status: string | null
  SnapshotCreateTime: string | null
  Engine: string | null
  EngineVersion: string | null
  AllocatedStorage: number | null
  PercentProgress: number | null
}
type RdsDescribeDbSnapshotsOutput = {
  DBSnapshots: RdsDbSnapshotJson[] | null
  Marker: string | null
}
type RdsDescribeEventsOutput = {
  Events: { Date: string | null; Message: string | null; EventCategories: string[] | null }[] | null
  Marker: string | null
}
type RdsDescribeEngineVersionsOutput = {
  DBEngineVersions: { EngineVersion: string }[] | null
  Marker: string | null
}

/** A pending value worth showing: set, and not an empty string. */
function isPendingValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== ""
}

function toDbInstance(d: RdsDbInstanceJson): DbInstance {
  const pending = Object.entries(d.PendingModifiedValues ?? {}).filter(([, v]) => isPendingValue(v))
  return {
    identifier: d.DBInstanceIdentifier,
    arn: d.DBInstanceArn ?? "",
    engine: d.Engine ?? "",
    engineVersion: d.EngineVersion ?? "",
    instanceClass: d.DBInstanceClass ?? "",
    status: d.DBInstanceStatus ?? "",
    storageGb: d.AllocatedStorage ?? 0,
    storageType: d.StorageType ?? undefined,
    endpointHost: d.Endpoint?.Address ?? undefined,
    endpointPort: d.Endpoint?.Port ?? undefined,
    masterUsername: d.MasterUsername ?? "",
    databaseName: d.DBName ?? undefined,
    masterSecretArn: d.MasterUserSecret?.SecretArn ?? undefined,
    masterSecretStatus: d.MasterUserSecret?.SecretStatus ?? undefined,
    vpcId: d.DBSubnetGroup?.VpcId ?? undefined,
    subnetGroup: d.DBSubnetGroup?.DBSubnetGroupName ?? undefined,
    securityGroups: (d.VpcSecurityGroups ?? []).map((g) => g.VpcSecurityGroupId ?? ""),
    availabilityZone: d.AvailabilityZone ?? undefined,
    publiclyAccessible: d.PubliclyAccessible ?? false,
    deletionProtection: d.DeletionProtection ?? false,
    backupRetentionDays: d.BackupRetentionPeriod ?? 0,
    created: d.InstanceCreateTime ?? undefined,
    pendingChanges: pending.map(([member, value]) => `${member}: ${JSON.stringify(value)}`),
  }
}

function toDbSnapshot(s: RdsDbSnapshotJson): DbSnapshot {
  return {
    identifier: s.DBSnapshotIdentifier,
    arn: s.DBSnapshotArn ?? "",
    type: s.SnapshotType ?? "",
    status: s.Status ?? "",
    created: s.SnapshotCreateTime ?? undefined,
    engine: s.Engine ?? "",
    engineVersion: s.EngineVersion ?? "",
    storageGb: s.AllocatedStorage ?? 0,
    progress: s.PercentProgress ?? undefined,
  }
}

/** Whether a DB instance is in the middle of a change (creating, stopping, modifying…). */
export function dbIsSettling(db: DbInstance): boolean {
  return !dbSettledStatuses.includes(db.status)
}

/** Whether a snapshot is still being taken or copied. */
export function dbSnapshotIsSettling(snapshot: DbSnapshot): boolean {
  return snapshot.status !== "available" && snapshot.status !== "failed"
}

/** The DB instances of one DescribeDBInstances request, following Marker. */
async function describeDbInstances(instance: string, input: object): Promise<DbInstance[]> {
  const databases: DbInstance[] = []
  let marker: string | undefined
  do {
    const output = await call<RdsDescribeDbInstancesOutput>(
      instance,
      rdsService,
      "DescribeDBInstances",
      { ...input, ...(marker ? { Marker: marker } : {}) },
    )
    databases.push(...(output.DBInstances ?? []).map(toDbInstance))
    marker = output.Marker ?? undefined
  } while (marker)
  return databases
}

/** The CreateDBInstance input for a new DB instance; the password only when typed. */
function createDbInstanceInput(db: DbNewInstance): Record<string, unknown> {
  const input: Record<string, unknown> = {
    DBInstanceIdentifier: db.identifier,
    Engine: db.engine,
    DBInstanceClass: db.instanceClass,
    AllocatedStorage: db.storageGb,
    MasterUsername: db.masterUsername,
    PubliclyAccessible: db.publiclyAccessible,
  }
  if (db.engineVersion) {
    input.EngineVersion = db.engineVersion
  }
  if (db.databaseName) {
    input.DBName = db.databaseName
  }
  if (db.password.managed) {
    input.ManageMasterUserPassword = true
  } else {
    input.MasterUserPassword = db.password.password
  }
  return input
}

export const rds = {
  /** Every DB instance, following Marker. */
  listDbInstances: (instance: string): Promise<DbInstance[]> => describeDbInstances(instance, {}),

  /** One DB instance, by identifier. */
  getDbInstance: async (instance: string, identifier: string): Promise<DbInstance> => {
    const [found] = await describeDbInstances(instance, { DBInstanceIdentifier: identifier })
    if (!found) {
      throw new Error(`No database named ${identifier}`)
    }
    return found
  },

  /** An engine's versions, newest first. */
  listEngineVersions: async (instance: string, engine: RdsEngine): Promise<string[]> => {
    const versions: string[] = []
    let marker: string | undefined
    do {
      const output = await call<RdsDescribeEngineVersionsOutput>(
        instance,
        rdsService,
        "DescribeDBEngineVersions",
        { Engine: engine, ...(marker ? { Marker: marker } : {}) },
      )
      versions.push(...(output.DBEngineVersions ?? []).map((v) => v.EngineVersion))
      marker = output.Marker ?? undefined
    } while (marker)
    return versions.reverse()
  },

  /** Creates a DB instance. RDS answers at once; the DB instance is "creating" until ready. */
  createDbInstance: (instance: string, db: DbNewInstance) =>
    call(instance, rdsService, "CreateDBInstance", createDbInstanceInput(db)),

  /** Changes a DB instance's class, storage, backup retention and deletion protection. */
  modifyDbInstance: (instance: string, identifier: string, change: DbModification) =>
    call(instance, rdsService, "ModifyDBInstance", {
      DBInstanceIdentifier: identifier,
      DBInstanceClass: change.instanceClass,
      AllocatedStorage: change.storageGb,
      BackupRetentionPeriod: change.backupRetentionDays,
      DeletionProtection: change.deletionProtection,
      ApplyImmediately: change.applyImmediately,
    }),

  /** Turns deletion protection off at once, so the DB instance can be deleted. */
  turnOffDeletionProtection: (instance: string, identifier: string) =>
    call(instance, rdsService, "ModifyDBInstance", {
      DBInstanceIdentifier: identifier,
      DeletionProtection: false,
      ApplyImmediately: true,
    }),

  /** Deletes a DB instance, with or without a final snapshot. */
  deleteDbInstance: (instance: string, identifier: string, deletion: DbDeletion) => {
    if (deletion.skipFinalSnapshot) {
      return call(instance, rdsService, "DeleteDBInstance", {
        DBInstanceIdentifier: identifier,
        SkipFinalSnapshot: true,
      })
    }
    return call(instance, rdsService, "DeleteDBInstance", {
      DBInstanceIdentifier: identifier,
      SkipFinalSnapshot: false,
      FinalDBSnapshotIdentifier: deletion.finalSnapshot,
    })
  },

  /** Stops a DB instance; RDS keeps its endpoint. */
  stopDbInstance: (instance: string, identifier: string) =>
    call(instance, rdsService, "StopDBInstance", { DBInstanceIdentifier: identifier }),

  /** Starts a stopped DB instance. */
  startDbInstance: (instance: string, identifier: string) =>
    call(instance, rdsService, "StartDBInstance", { DBInstanceIdentifier: identifier }),

  /** Reboots a DB instance, ending its sessions. */
  rebootDbInstance: (instance: string, identifier: string) =>
    call(instance, rdsService, "RebootDBInstance", { DBInstanceIdentifier: identifier }),

  /** Every snapshot of one DB instance, manual and automated, newest first. */
  listSnapshots: async (instance: string, identifier: string): Promise<DbSnapshot[]> => {
    const snapshots: DbSnapshot[] = []
    let marker: string | undefined
    do {
      const output = await call<RdsDescribeDbSnapshotsOutput>(
        instance,
        rdsService,
        "DescribeDBSnapshots",
        { DBInstanceIdentifier: identifier, ...(marker ? { Marker: marker } : {}) },
      )
      snapshots.push(...(output.DBSnapshots ?? []).map(toDbSnapshot))
      marker = output.Marker ?? undefined
    } while (marker)
    return snapshots.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  },

  /** Takes a manual snapshot of a DB instance. */
  createSnapshot: (instance: string, identifier: string, snapshot: string) =>
    call(instance, rdsService, "CreateDBSnapshot", {
      DBInstanceIdentifier: identifier,
      DBSnapshotIdentifier: snapshot,
    }),

  /** Deletes a manual snapshot. */
  deleteSnapshot: (instance: string, snapshot: string) =>
    call(instance, rdsService, "DeleteDBSnapshot", { DBSnapshotIdentifier: snapshot }),

  /** Restores a snapshot to a new DB instance with its own identifier. */
  restoreSnapshot: (instance: string, snapshot: string, identifier: string) =>
    call(instance, rdsService, "RestoreDBInstanceFromDBSnapshot", {
      DBSnapshotIdentifier: snapshot,
      DBInstanceIdentifier: identifier,
    }),

  /** The events of one DB instance over the last day, newest first. */
  listEvents: async (instance: string, identifier: string): Promise<DbEvent[]> => {
    const events: DbEvent[] = []
    let marker: string | undefined
    do {
      const output = await call<RdsDescribeEventsOutput>(instance, rdsService, "DescribeEvents", {
        SourceIdentifier: identifier,
        SourceType: "db-instance",
        Duration: 24 * 60,
        ...(marker ? { Marker: marker } : {}),
      })
      for (const e of output.Events ?? []) {
        events.push({
          date: e.Date ?? "",
          message: e.Message ?? "",
          categories: e.EventCategories ?? [],
        })
      }
      marker = output.Marker ?? undefined
    } while (marker)
    return events.sort((a, b) => b.date.localeCompare(a.date))
  },
}

/** The database a client connects to: the one created with the DB instance, or the engine's own. */
function dbConnectDatabase(db: DbInstance): string {
  if (db.databaseName) return db.databaseName
  return db.engine === "postgres" ? "postgres" : ""
}

/**
 * The command line that opens a session on a DB instance's endpoint: psql for
 * PostgreSQL (TLS required, as RDS for PostgreSQL 15 and later requires it),
 * mysql otherwise. It prompts for the password.
 */
export function dbClientCommand(db: DbInstance): string {
  const host = db.endpointHost ?? "<host>"
  const port = db.endpointPort ?? "<port>"
  const database = dbConnectDatabase(db)
  if (db.engine === "postgres") {
    return `psql "host=${host} port=${port} user=${db.masterUsername} dbname=${database} sslmode=require"`
  }
  return `mysql --host=${host} --port=${port} --user=${db.masterUsername} --password ${database}`.trim()
}

/** A connection URI for a DB instance's endpoint, with a placeholder for the password. */
export function dbConnectionUri(db: DbInstance): string {
  const host = db.endpointHost ?? "<host>"
  const port = db.endpointPort ?? "<port>"
  const database = dbConnectDatabase(db)
  const user = encodeURIComponent(db.masterUsername)
  if (db.engine === "postgres") {
    return `postgresql://${user}:<password>@${host}:${port}/${database}?sslmode=require`
  }
  return `mysql://${user}:<password>@${host}:${port}/${database}`
}

// --- CloudFormation ---

/** AWS CloudFormation's service ID. */
const cfnService = "cloudformation"

/** A stack, as the stack list shows it. */
export type StackSummary = {
  name: string
  /** The stack's ARN; the only way to address a deleted stack. */
  id: string
  status: string
  statusReason?: string
  description?: string
  created: string
  updated?: string
  deleted?: string
}

/** One output a stack publishes. */
export type StackOutput = {
  key: string
  value: string
  description?: string
  exportName?: string
}

/** One parameter value a stack was given. */
export type StackParameter = { key: string; value: string }

/** A stack with its outputs, parameters and capabilities. */
export type StackDetails = StackSummary & {
  outputs: StackOutput[]
  parameters: StackParameter[]
  capabilities: string[]
  /** IN_SYNC, DRIFTED or NOT_CHECKED, from the last drift detection. */
  driftStatus: string
}

/** One event in a stack's history: a status change of the stack or one of its resources. */
export type StackEvent = {
  id: string
  time: string
  logicalId: string
  physicalId: string
  type: string
  status: string
  reason?: string
}

/** One resource a stack manages. */
export type StackResource = {
  logicalId: string
  physicalId: string
  type: string
  status: string
  reason?: string
  updated: string
}

/** A stack's template: what was sent, and CloudFormation's processed form when it has one. */
export type StackTemplate = { original: string; processed?: string }

/** One parameter a template declares, as ValidateTemplate reports it. */
export type CfnTemplateParameter = {
  key: string
  defaultValue?: string
  description?: string
  noEcho: boolean
}

/** What ValidateTemplate says about a template. */
export type CfnValidation = {
  description?: string
  parameters: CfnTemplateParameter[]
  /** The capabilities CreateStack needs to be given for this template. */
  capabilities: string[]
  capabilitiesReason?: string
}

/** The capabilities a template can need, so CreateStack can be told it may use them. */
export const stackCapabilities = [
  "CAPABILITY_IAM",
  "CAPABILITY_NAMED_IAM",
  "CAPABILITY_AUTO_EXPAND",
] as const

/** A stack to create. */
export type StackNew = {
  name: string
  templateBody: string
  parameters: StackParameter[]
  capabilities: string[]
}

/** A new template for an existing stack, as a change set to review first. */
export type StackChangeSetNew = {
  stack: string
  changeSetName: string
  templateBody: string
  /** A value for every parameter the new template declares. */
  parameters: StackParameter[]
  capabilities: string[]
}

/** A change set, as the list shows it. */
export type StackChangeSet = {
  name: string
  id: string
  /** CREATE_PENDING, CREATE_IN_PROGRESS, CREATE_COMPLETE or FAILED. */
  status: string
  /** AVAILABLE when it can be executed. */
  executionStatus: string
  statusReason?: string
  created: string
}

/** One resource a change set would change. */
export type StackChange = {
  /** Add, Modify, Remove, Import or Dynamic. */
  action: string
  logicalId: string
  physicalId?: string
  type: string
  /** True, False or Conditional; only for Modify. */
  replacement?: string
  /** The properties or attributes that change. */
  details: string[]
}

/** A change set with the changes it would make. */
export type StackChangeSetDetails = StackChangeSet & { changes: StackChange[] }

/** One property that differs between the template and the resource. */
export type StackPropertyDifference = {
  path: string
  expected: string
  actual: string
  /** ADD, REMOVE or NOT_EQUAL. */
  type: string
}

/** What a drift detection found for one resource. */
export type StackResourceDrift = {
  logicalId: string
  physicalId: string
  type: string
  /** IN_SYNC, MODIFIED, DELETED or NOT_CHECKED. */
  status: string
  differences: StackPropertyDifference[]
}

/** How a drift detection is going, and what it found. */
export type StackDriftDetection = {
  /** DETECTION_IN_PROGRESS, DETECTION_COMPLETE or DETECTION_FAILED. */
  status: string
  reason?: string
  /** DRIFTED, IN_SYNC, UNKNOWN or NOT_CHECKED. */
  stackDriftStatus?: string
  driftedResources: number
}

/**
 * How well the instance's release supports one resource type (docs/ontology.md,
 * rule 14), shaped like the engine's catalog.ResourceTypeCoverage.
 */
export type StackResourceTypeCoverage = {
  resourceType: string
  level: import("./types").Level
  notes?: string
  issues?: { id: string; title: string }[]
}

// The parts of CloudFormation's outputs the UI reads, as the engine encodes them.
type CfnStackSummaryJson = {
  StackName: string
  StackId: string
  StackStatus: string
  StackStatusReason: string | null
  TemplateDescription: string | null
  CreationTime: string
  LastUpdatedTime: string | null
  DeletionTime: string | null
}
type CfnListStacksOutput = {
  StackSummaries: CfnStackSummaryJson[] | null
  NextToken: string | null
}
type CfnStackJson = {
  StackName: string
  StackId: string
  StackStatus: string
  StackStatusReason: string | null
  Description: string | null
  CreationTime: string
  LastUpdatedTime: string | null
  DeletionTime: string | null
  Capabilities: string[] | null
  DriftInformation: { StackDriftStatus: string | null } | null
  Outputs:
    | {
        OutputKey: string | null
        OutputValue: string | null
        Description: string | null
        ExportName: string | null
      }[]
    | null
  Parameters: { ParameterKey: string | null; ParameterValue: string | null }[] | null
}
type CfnDescribeStacksOutput = { Stacks: CfnStackJson[] | null }
type CfnStackEventsOutput = {
  StackEvents:
    | {
        EventId: string
        Timestamp: string
        LogicalResourceId: string | null
        PhysicalResourceId: string | null
        ResourceType: string | null
        ResourceStatus: string | null
        ResourceStatusReason: string | null
      }[]
    | null
  NextToken: string | null
}
type CfnStackResourcesOutput = {
  StackResourceSummaries:
    | {
        LogicalResourceId: string
        PhysicalResourceId: string | null
        ResourceType: string
        ResourceStatus: string
        ResourceStatusReason: string | null
        LastUpdatedTimestamp: string
      }[]
    | null
  NextToken: string | null
}
type CfnGetTemplateOutput = { TemplateBody: string | null; StagesAvailable: string[] | null }
type CfnValidateTemplateOutput = {
  Description: string | null
  Capabilities: string[] | null
  CapabilitiesReason: string | null
  Parameters:
    | {
        ParameterKey: string | null
        DefaultValue: string | null
        Description: string | null
        NoEcho: boolean | null
      }[]
    | null
}
type CfnChangeSetSummaryJson = {
  ChangeSetName: string
  ChangeSetId: string
  Status: string | null
  ExecutionStatus: string | null
  StatusReason: string | null
  CreationTime: string
}
type CfnListChangeSetsOutput = {
  Summaries: CfnChangeSetSummaryJson[] | null
  NextToken: string | null
}
type CfnDescribeChangeSetOutput = CfnChangeSetSummaryJson & {
  Changes:
    | {
        ResourceChange: {
          Action: string | null
          LogicalResourceId: string | null
          PhysicalResourceId: string | null
          ResourceType: string | null
          Replacement: string | null
          Details: { Target: { Attribute: string | null; Name: string | null } | null }[] | null
        } | null
      }[]
    | null
  NextToken: string | null
}
type CfnResourceDriftsOutput = {
  StackResourceDrifts:
    | {
        LogicalResourceId: string
        PhysicalResourceId: string | null
        ResourceType: string
        StackResourceDriftStatus: string
        PropertyDifferences:
          | {
              PropertyPath: string
              ExpectedValue: string
              ActualValue: string
              DifferenceType: string
            }[]
          | null
      }[]
    | null
  NextToken: string | null
}
type CfnDriftDetectionStatusOutput = {
  DetectionStatus: string
  DetectionStatusReason: string | null
  StackDriftStatus: string | null
  DriftedStackResourceCount: number | null
}

function toStackSummary(s: CfnStackSummaryJson): StackSummary {
  return {
    name: s.StackName,
    id: s.StackId,
    status: s.StackStatus,
    statusReason: s.StackStatusReason ?? undefined,
    description: s.TemplateDescription ?? undefined,
    created: s.CreationTime,
    updated: s.LastUpdatedTime ?? undefined,
    deleted: s.DeletionTime ?? undefined,
  }
}

function toStackDetails(s: CfnStackJson): StackDetails {
  return {
    name: s.StackName,
    id: s.StackId,
    status: s.StackStatus,
    statusReason: s.StackStatusReason ?? undefined,
    description: s.Description ?? undefined,
    created: s.CreationTime,
    updated: s.LastUpdatedTime ?? undefined,
    deleted: s.DeletionTime ?? undefined,
    capabilities: s.Capabilities ?? [],
    driftStatus: s.DriftInformation?.StackDriftStatus ?? "NOT_CHECKED",
    outputs: (s.Outputs ?? []).map((o) => ({
      key: o.OutputKey ?? "",
      value: o.OutputValue ?? "",
      description: o.Description ?? undefined,
      exportName: o.ExportName ?? undefined,
    })),
    parameters: (s.Parameters ?? []).map((p) => ({
      key: p.ParameterKey ?? "",
      value: p.ParameterValue ?? "",
    })),
  }
}

function toChangeSet(c: CfnChangeSetSummaryJson): StackChangeSet {
  return {
    name: c.ChangeSetName,
    id: c.ChangeSetId,
    status: c.Status ?? "",
    executionStatus: c.ExecutionStatus ?? "",
    statusReason: c.StatusReason ?? undefined,
    created: c.CreationTime,
  }
}

/** CloudFormation's Parameters input. */
function parametersInput(parameters: StackParameter[]) {
  return parameters.map((p) => ({ ParameterKey: p.key, ParameterValue: p.value }))
}

export const cloudFormation = {
  /** Every stack, deleted ones included (CloudFormation keeps them for 90 days), newest first. */
  listStacks: async (instance: string): Promise<StackSummary[]> => {
    const stacks: StackSummary[] = []
    let token: string | undefined
    do {
      const output = await call<CfnListStacksOutput>(instance, cfnService, "ListStacks", {
        ...(token ? { NextToken: token } : {}),
      })
      stacks.push(...(output.StackSummaries ?? []).map(toStackSummary))
      token = output.NextToken ?? undefined
    } while (token)
    return stacks.sort((a, b) => b.created.localeCompare(a.created))
  },

  /** One stack, by name, or by ID for a deleted one. */
  describeStack: async (instance: string, stack: string): Promise<StackDetails> => {
    const output = await call<CfnDescribeStacksOutput>(instance, cfnService, "DescribeStacks", {
      StackName: stack,
    })
    const found = output.Stacks?.[0]
    if (!found) {
      throw new Error(`Stack ${stack} does not exist`)
    }
    return toStackDetails(found)
  },

  /** What CloudFormation makes of a template: its parameters and the capabilities it needs. */
  validateTemplate: async (instance: string, templateBody: string): Promise<CfnValidation> => {
    const output = await call<CfnValidateTemplateOutput>(instance, cfnService, "ValidateTemplate", {
      TemplateBody: templateBody,
    })
    return {
      description: output.Description ?? undefined,
      capabilities: output.Capabilities ?? [],
      capabilitiesReason: output.CapabilitiesReason ?? undefined,
      parameters: (output.Parameters ?? []).map((p) => ({
        key: p.ParameterKey ?? "",
        defaultValue: p.DefaultValue ?? undefined,
        description: p.Description ?? undefined,
        noEcho: p.NoEcho ?? false,
      })),
    }
  },

  /** Starts creating a stack; it settles later (watch its status and events). */
  createStack: (instance: string, stack: StackNew) =>
    call(instance, cfnService, "CreateStack", {
      StackName: stack.name,
      TemplateBody: stack.templateBody,
      Parameters: parametersInput(stack.parameters),
      Capabilities: stack.capabilities,
    }),

  /**
   * Starts deleting a stack. Retained resources are only for a stack whose
   * delete failed: CloudFormation leaves them in place and deletes the rest.
   */
  deleteStack: (instance: string, stack: string, retainResources: string[] = []) =>
    call(instance, cfnService, "DeleteStack", {
      StackName: stack,
      ...(retainResources.length > 0 ? { RetainResources: retainResources } : {}),
    }),

  /** Every event of a stack, newest first. */
  listEvents: async (instance: string, stack: string): Promise<StackEvent[]> => {
    const events: StackEvent[] = []
    let token: string | undefined
    do {
      const output = await call<CfnStackEventsOutput>(instance, cfnService, "DescribeStackEvents", {
        StackName: stack,
        ...(token ? { NextToken: token } : {}),
      })
      for (const e of output.StackEvents ?? []) {
        events.push({
          id: e.EventId,
          time: e.Timestamp,
          logicalId: e.LogicalResourceId ?? "",
          physicalId: e.PhysicalResourceId ?? "",
          type: e.ResourceType ?? "",
          status: e.ResourceStatus ?? "",
          reason: e.ResourceStatusReason ?? undefined,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return events.sort((a, b) => b.time.localeCompare(a.time))
  },

  /** Every resource a stack manages. */
  listResources: async (instance: string, stack: string): Promise<StackResource[]> => {
    const resources: StackResource[] = []
    let token: string | undefined
    do {
      const output = await call<CfnStackResourcesOutput>(
        instance,
        cfnService,
        "ListStackResources",
        { StackName: stack, ...(token ? { NextToken: token } : {}) },
      )
      for (const r of output.StackResourceSummaries ?? []) {
        resources.push({
          logicalId: r.LogicalResourceId,
          physicalId: r.PhysicalResourceId ?? "",
          type: r.ResourceType,
          status: r.ResourceStatus,
          reason: r.ResourceStatusReason ?? undefined,
          updated: r.LastUpdatedTimestamp,
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return resources.sort((a, b) => a.logicalId.localeCompare(b.logicalId))
  },

  /** A stack's template as sent, and as CloudFormation processed it when that stage exists. */
  getTemplate: async (instance: string, stack: string): Promise<StackTemplate> => {
    const original = await call<CfnGetTemplateOutput>(instance, cfnService, "GetTemplate", {
      StackName: stack,
      TemplateStage: "Original",
    })
    const stages = original.StagesAvailable ?? []
    if (!stages.includes("Processed")) {
      return { original: original.TemplateBody ?? "" }
    }
    const processed = await call<CfnGetTemplateOutput>(instance, cfnService, "GetTemplate", {
      StackName: stack,
      TemplateStage: "Processed",
    })
    return { original: original.TemplateBody ?? "", processed: processed.TemplateBody ?? "" }
  },

  /** Every change set of a stack, newest first. */
  listChangeSets: async (instance: string, stack: string): Promise<StackChangeSet[]> => {
    const changeSets: StackChangeSet[] = []
    let token: string | undefined
    do {
      const output = await call<CfnListChangeSetsOutput>(instance, cfnService, "ListChangeSets", {
        StackName: stack,
        ...(token ? { NextToken: token } : {}),
      })
      changeSets.push(...(output.Summaries ?? []).map(toChangeSet))
      token = output.NextToken ?? undefined
    } while (token)
    return changeSets.sort((a, b) => b.created.localeCompare(a.created))
  },

  /** Creates a change set that would update a stack to a new template. */
  createChangeSet: (instance: string, changeSet: StackChangeSetNew) =>
    call(instance, cfnService, "CreateChangeSet", {
      StackName: changeSet.stack,
      ChangeSetName: changeSet.changeSetName,
      ChangeSetType: "UPDATE",
      TemplateBody: changeSet.templateBody,
      Parameters: parametersInput(changeSet.parameters),
      Capabilities: changeSet.capabilities,
    }),

  /** One change set, with every change it would make. */
  describeChangeSet: async (
    instance: string,
    stack: string,
    changeSet: string,
  ): Promise<StackChangeSetDetails> => {
    const changes: StackChange[] = []
    let first: CfnDescribeChangeSetOutput | undefined
    let token: string | undefined
    do {
      const output = await call<CfnDescribeChangeSetOutput>(
        instance,
        cfnService,
        "DescribeChangeSet",
        { StackName: stack, ChangeSetName: changeSet, ...(token ? { NextToken: token } : {}) },
      )
      first ??= output
      for (const c of output.Changes ?? []) {
        const r = c.ResourceChange
        if (!r) continue
        changes.push({
          action: r.Action ?? "",
          logicalId: r.LogicalResourceId ?? "",
          physicalId: r.PhysicalResourceId || undefined,
          type: r.ResourceType ?? "",
          replacement: r.Replacement || undefined,
          details: (r.Details ?? []).map((d) =>
            [d.Target?.Attribute, d.Target?.Name].filter((part) => part).join(" "),
          ),
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    if (!first) {
      throw new Error(`Change set ${changeSet} has no description`)
    }
    return { ...toChangeSet(first), changes }
  },

  /** Applies a change set to its stack, which then updates. */
  executeChangeSet: (instance: string, stack: string, changeSet: string) =>
    call(instance, cfnService, "ExecuteChangeSet", { StackName: stack, ChangeSetName: changeSet }),

  /** Discards a change set without applying it. */
  deleteChangeSet: (instance: string, stack: string, changeSet: string) =>
    call(instance, cfnService, "DeleteChangeSet", { StackName: stack, ChangeSetName: changeSet }),

  /** Starts a drift detection and returns its ID. */
  detectDrift: async (instance: string, stack: string): Promise<string> => {
    const output = await call<{ StackDriftDetectionId: string }>(
      instance,
      cfnService,
      "DetectStackDrift",
      { StackName: stack },
    )
    return output.StackDriftDetectionId
  },

  /** How a drift detection is going. */
  driftDetection: async (instance: string, detectionId: string): Promise<StackDriftDetection> => {
    const output = await call<CfnDriftDetectionStatusOutput>(
      instance,
      cfnService,
      "DescribeStackDriftDetectionStatus",
      { StackDriftDetectionId: detectionId },
    )
    return {
      status: output.DetectionStatus,
      reason: output.DetectionStatusReason ?? undefined,
      stackDriftStatus: output.StackDriftStatus ?? undefined,
      driftedResources: output.DriftedStackResourceCount ?? 0,
    }
  },

  /** What the last drift detection found for each resource it checked. */
  resourceDrifts: async (instance: string, stack: string): Promise<StackResourceDrift[]> => {
    const drifts: StackResourceDrift[] = []
    let token: string | undefined
    do {
      const output = await call<CfnResourceDriftsOutput>(
        instance,
        cfnService,
        "DescribeStackResourceDrifts",
        { StackName: stack, ...(token ? { NextToken: token } : {}) },
      )
      for (const d of output.StackResourceDrifts ?? []) {
        drifts.push({
          logicalId: d.LogicalResourceId,
          physicalId: d.PhysicalResourceId ?? "",
          type: d.ResourceType,
          status: d.StackResourceDriftStatus,
          differences: (d.PropertyDifferences ?? []).map((p) => ({
            path: p.PropertyPath,
            expected: p.ExpectedValue,
            actual: p.ActualValue,
            type: p.DifferenceType,
          })),
        })
      }
      token = output.NextToken ?? undefined
    } while (token)
    return drifts.sort((a, b) => a.logicalId.localeCompare(b.logicalId))
  },

  /**
   * The release's coverage of each resource type, or null when the engine
   * doesn't report it. The catalog has it (catalog.ResourceTypeCoverage), but
   * no engine method returns it to the app yet, so this is null for now.
   */
  resourceTypeCoverage: async (_instance: string): Promise<StackResourceTypeCoverage[] | null> =>
    null,
}

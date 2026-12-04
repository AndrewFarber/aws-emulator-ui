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

// S3's bucket settings, as data: for each one, the operations that read,
// set and remove it, how its value sits in their output and input, and the
// kind of view that edits it. The views (./views) are generic; adding a
// setting is adding an entry here, plus its round-trip case in
// src/engine/invoke/aws/settings_test.go (a test checks every put below has
// one).
//
// Every call names the bucket; `write` returns the rest of the Put's input.

import type { SchemaID } from "@/api/types"

/** An operation's output, keyed by member name. */
export type Output = Record<string, unknown>

/** A tag, or any key and value pair. */
export type Pair = { Key: string; Value: string }

export type Group = "Access" | "Data" | "Website and sharing" | "Events and logs" | "Analytics"

type Base = {
  /** Unique among the settings; it names the setting in the page's URL. */
  id: string
  title: string
  group: Group
  description: string
  /** Reads the setting. For a collection, lists its configurations. */
  get: string
  /** Sets it. */
  put: string
  /** Removes it, when S3 has an operation for that. */
  remove?: string
}

/** On or off: a member that holds one of two values. */
export type ToggleSpec = Base & {
  kind: "toggle"
  on: string
  off: string
  read: (output: Output) => string | undefined
  write: (value: string) => object
}

/** A JSON document, such as a bucket policy, kept as text. */
export type DocumentSpec = Base & {
  kind: "document"
  read: (output: Output) => string | undefined
  write: (text: string) => object
}

/** Key and value pairs, such as tags. */
export type KeyValueSpec = Base & {
  kind: "keyValue"
  read: (output: Output) => Pair[]
  write: (pairs: Pair[]) => object
}

/** An ordered list of rules, each edited with a form built from `rule`. */
export type RuleListSpec = Base & {
  kind: "ruleList"
  rule: SchemaID
  read: (output: Output) => unknown[]
  write: (rules: unknown[]) => object
}

/** Configurations kept by ID, each edited with a form built from `schema`. */
export type CollectionSpec = Base & {
  kind: "collection"
  schema: SchemaID
  /** Reads the list `get` returns. */
  read: (output: Output) => unknown[]
  write: (configuration: { Id: string }) => object
}

/** Anything else: one structure, edited with a form built from `schema`. */
export type FormSpec = Base & {
  kind: "form"
  schema: SchemaID
  read: (output: Output) => unknown
  write: (value: unknown) => object
}

export type SettingSpec =
  | ToggleSpec
  | DocumentSpec
  | KeyValueSpec
  | RuleListSpec
  | CollectionSpec
  | FormSpec

/** The operations a setting calls, for its coverage. */
export function operationsOf(spec: SettingSpec): string[] {
  return [spec.get, spec.put, ...(spec.remove ? [spec.remove] : [])]
}

const s3 = (name: string): SchemaID => `com.amazonaws.s3#${name}`

/** A member of an output that holds a structure, or undefined. */
function member(output: Output, name: string): unknown {
  return output[name] ?? undefined
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Removes members that are null, as S3's outputs carry unset members. */
function present(value: Output): Output | undefined {
  const kept = Object.fromEntries(Object.entries(value).filter(([, v]) => v != null))
  return Object.keys(kept).length === 0 ? undefined : kept
}

export const settings: SettingSpec[] = [
  // Access
  {
    id: "policy",
    title: "Bucket policy",
    group: "Access",
    description: "An IAM policy document that grants or denies access to the bucket.",
    kind: "document",
    get: "GetBucketPolicy",
    put: "PutBucketPolicy",
    remove: "DeleteBucketPolicy",
    read: (o) => (typeof o.Policy === "string" ? o.Policy : undefined),
    write: (text) => ({ Policy: text }),
  },
  {
    id: "public-access-block",
    title: "Block public access",
    group: "Access",
    description: "Blocks public ACLs and public policies on the bucket. New buckets block both.",
    kind: "form",
    schema: s3("PublicAccessBlockConfiguration"),
    get: "GetPublicAccessBlock",
    put: "PutPublicAccessBlock",
    remove: "DeletePublicAccessBlock",
    read: (o) => member(o, "PublicAccessBlockConfiguration"),
    write: (value) => ({ PublicAccessBlockConfiguration: value }),
  },
  {
    id: "ownership",
    title: "Object ownership",
    group: "Access",
    description: "Who owns uploaded objects, and whether ACLs apply at all.",
    kind: "form",
    schema: s3("OwnershipControls"),
    get: "GetBucketOwnershipControls",
    put: "PutBucketOwnershipControls",
    remove: "DeleteBucketOwnershipControls",
    read: (o) => member(o, "OwnershipControls"),
    write: (value) => ({ OwnershipControls: value }),
  },
  {
    id: "acl",
    title: "Access control list",
    group: "Access",
    description: "The bucket's owner and grants. Needs object ownership that allows ACLs.",
    kind: "form",
    schema: s3("AccessControlPolicy"),
    get: "GetBucketAcl",
    put: "PutBucketAcl",
    read: (o) => present({ Owner: o.Owner, Grants: o.Grants }),
    write: (value) => ({ AccessControlPolicy: value }),
  },
  {
    id: "abac",
    title: "Attribute-based access control",
    group: "Access",
    description: "Whether tag-based (ABAC) conditions apply to the bucket.",
    kind: "toggle",
    on: "Enabled",
    off: "Disabled",
    get: "GetBucketAbac",
    put: "PutBucketAbac",
    read: (o) => (member(o, "AbacStatus") as { Status?: string } | undefined)?.Status ?? undefined,
    write: (value) => ({ AbacStatus: { Status: value } }),
  },

  // Data
  {
    id: "versioning",
    title: "Versioning",
    group: "Data",
    description: "Keeps every version of each object. Once enabled, it can only be suspended.",
    kind: "toggle",
    on: "Enabled",
    off: "Suspended",
    get: "GetBucketVersioning",
    put: "PutBucketVersioning",
    read: (o) => (typeof o.Status === "string" ? o.Status : undefined),
    write: (value) => ({ VersioningConfiguration: { Status: value } }),
  },
  {
    id: "encryption",
    title: "Default encryption",
    group: "Data",
    description: "How objects are encrypted when an upload doesn't say.",
    kind: "form",
    schema: s3("ServerSideEncryptionConfiguration"),
    get: "GetBucketEncryption",
    put: "PutBucketEncryption",
    remove: "DeleteBucketEncryption",
    read: (o) => member(o, "ServerSideEncryptionConfiguration"),
    write: (value) => ({ ServerSideEncryptionConfiguration: value }),
  },
  {
    id: "lifecycle",
    title: "Lifecycle rules",
    group: "Data",
    description: "Rules that expire objects or move them to other storage classes over time.",
    kind: "ruleList",
    rule: s3("LifecycleRule"),
    get: "GetBucketLifecycleConfiguration",
    put: "PutBucketLifecycleConfiguration",
    remove: "DeleteBucketLifecycle",
    read: (o) => list(o.Rules),
    write: (rules) => ({ LifecycleConfiguration: { Rules: rules } }),
  },
  {
    id: "replication",
    title: "Replication",
    group: "Data",
    description: "Copies new objects to other buckets. Needs versioning here and there.",
    kind: "form",
    schema: s3("ReplicationConfiguration"),
    get: "GetBucketReplication",
    put: "PutBucketReplication",
    remove: "DeleteBucketReplication",
    read: (o) => member(o, "ReplicationConfiguration"),
    write: (value) => ({ ReplicationConfiguration: value }),
  },
  {
    id: "object-lock",
    title: "Object Lock",
    group: "Data",
    description:
      "Default retention for new objects. Only buckets created with Object Lock have it.",
    kind: "form",
    schema: s3("ObjectLockConfiguration"),
    get: "GetObjectLockConfiguration",
    put: "PutObjectLockConfiguration",
    read: (o) => member(o, "ObjectLockConfiguration"),
    write: (value) => ({ ObjectLockConfiguration: value }),
  },
  {
    id: "default-storage-class",
    title: "Default storage class",
    group: "Data",
    description: "The storage class of objects uploaded without one.",
    kind: "form",
    schema: s3("DefaultStorageClassConfiguration"),
    get: "GetBucketDefaultStorageClass",
    put: "PutBucketDefaultStorageClass",
    read: (o) => member(o, "DefaultStorageClassConfiguration"),
    write: (value) => ({ DefaultStorageClassConfiguration: value }),
  },
  {
    id: "accelerate",
    title: "Transfer acceleration",
    group: "Data",
    description: "Routes transfers through edge locations.",
    kind: "toggle",
    on: "Enabled",
    off: "Suspended",
    get: "GetBucketAccelerateConfiguration",
    put: "PutBucketAccelerateConfiguration",
    read: (o) => (typeof o.Status === "string" ? o.Status : undefined),
    write: (value) => ({ AccelerateConfiguration: { Status: value } }),
  },
  {
    id: "request-payment",
    title: "Requester pays",
    group: "Data",
    description: "Makes whoever downloads pay for requests and transfer, instead of the owner.",
    kind: "toggle",
    on: "Requester",
    off: "BucketOwner",
    get: "GetBucketRequestPayment",
    put: "PutBucketRequestPayment",
    read: (o) => (typeof o.Payer === "string" ? o.Payer : undefined),
    write: (value) => ({ RequestPaymentConfiguration: { Payer: value } }),
  },
  {
    id: "tags",
    title: "Tags",
    group: "Data",
    description: "Key and value labels on the bucket.",
    kind: "keyValue",
    get: "GetBucketTagging",
    put: "PutBucketTagging",
    remove: "DeleteBucketTagging",
    read: (o) => list(o.TagSet) as Pair[],
    write: (pairs) => ({ Tagging: { TagSet: pairs } }),
  },

  // Website and sharing
  {
    id: "cors",
    title: "CORS rules",
    group: "Website and sharing",
    description: "Which web origins may call the bucket from a browser, and how.",
    kind: "ruleList",
    rule: s3("CORSRule"),
    get: "GetBucketCors",
    put: "PutBucketCors",
    remove: "DeleteBucketCors",
    read: (o) => list(o.CORSRules),
    write: (rules) => ({ CORSConfiguration: { CORSRules: rules } }),
  },
  {
    id: "website",
    title: "Static website",
    group: "Website and sharing",
    description: "Serves the bucket as a website: index and error documents, or a redirect.",
    kind: "form",
    schema: s3("WebsiteConfiguration"),
    get: "GetBucketWebsite",
    put: "PutBucketWebsite",
    remove: "DeleteBucketWebsite",
    read: (o) =>
      present({
        IndexDocument: o.IndexDocument,
        ErrorDocument: o.ErrorDocument,
        RedirectAllRequestsTo: o.RedirectAllRequestsTo,
        RoutingRules: o.RoutingRules,
      }),
    write: (value) => ({ WebsiteConfiguration: value }),
  },

  // Events and logs
  {
    id: "notifications",
    title: "Event notifications",
    group: "Events and logs",
    description:
      "Where S3 sends events about the bucket's objects. Save an empty form to clear it.",
    kind: "form",
    schema: s3("NotificationConfiguration"),
    get: "GetBucketNotificationConfiguration",
    put: "PutBucketNotificationConfiguration",
    read: (o) =>
      present({
        TopicConfigurations: o.TopicConfigurations,
        QueueConfigurations: o.QueueConfigurations,
        LambdaFunctionConfigurations: o.LambdaFunctionConfigurations,
        EventBridgeConfiguration: o.EventBridgeConfiguration,
      }),
    write: (value) => ({ NotificationConfiguration: value ?? {} }),
  },
  {
    id: "logging",
    title: "Server access logging",
    group: "Events and logs",
    description: "Writes a log of requests into another bucket. Save an empty form to stop it.",
    kind: "form",
    schema: s3("BucketLoggingStatus"),
    get: "GetBucketLogging",
    put: "PutBucketLogging",
    read: (o) => present({ LoggingEnabled: o.LoggingEnabled }),
    write: (value) => ({ BucketLoggingStatus: value ?? {} }),
  },

  // Analytics: configurations kept by ID
  {
    id: "analytics",
    title: "Storage class analysis",
    group: "Analytics",
    description: "Analyses access patterns, for choosing storage classes.",
    kind: "collection",
    schema: s3("AnalyticsConfiguration"),
    get: "ListBucketAnalyticsConfigurations",
    put: "PutBucketAnalyticsConfiguration",
    remove: "DeleteBucketAnalyticsConfiguration",
    read: (o) => list(o.AnalyticsConfigurationList),
    write: (c) => ({ Id: c.Id, AnalyticsConfiguration: c }),
  },
  {
    id: "inventory",
    title: "Inventory",
    group: "Analytics",
    description: "Scheduled reports listing the bucket's objects, written to a bucket.",
    kind: "collection",
    schema: s3("InventoryConfiguration"),
    get: "ListBucketInventoryConfigurations",
    put: "PutBucketInventoryConfiguration",
    remove: "DeleteBucketInventoryConfiguration",
    read: (o) => list(o.InventoryConfigurationList),
    write: (c) => ({ Id: c.Id, InventoryConfiguration: c }),
  },
  {
    id: "metrics",
    title: "Request metrics",
    group: "Analytics",
    description: "CloudWatch request metrics for the whole bucket or a filtered part of it.",
    kind: "collection",
    schema: s3("MetricsConfiguration"),
    get: "ListBucketMetricsConfigurations",
    put: "PutBucketMetricsConfiguration",
    remove: "DeleteBucketMetricsConfiguration",
    read: (o) => list(o.MetricsConfigurationList),
    write: (c) => ({ Id: c.Id, MetricsConfiguration: c }),
  },
  {
    id: "intelligent-tiering",
    title: "Intelligent-Tiering archive",
    group: "Analytics",
    description: "When Intelligent-Tiering moves rarely used objects to archive tiers.",
    kind: "collection",
    schema: s3("IntelligentTieringConfiguration"),
    get: "ListBucketIntelligentTieringConfigurations",
    put: "PutBucketIntelligentTieringConfiguration",
    remove: "DeleteBucketIntelligentTieringConfiguration",
    read: (o) => list(o.IntelligentTieringConfigurationList),
    write: (c) => ({ Id: c.Id, IntelligentTieringConfiguration: c }),
  },
]

export const groups: Group[] = [
  "Access",
  "Data",
  "Website and sharing",
  "Events and logs",
  "Analytics",
]

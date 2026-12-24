// SNS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { whereText } from "@/lib/region-choice"
import { sdkCall } from "../client"
import { type PolicyStatement, withStatements } from "../iam/policies"
import type { SNS } from "../sdk"
import { sqs } from "../sqs/client"
import type { AttributeRow } from "./attributes"
import { subscription, subscriptionSettings, topic, topicDetails, topicSendStatement } from "./map"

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
  /** PassThrough or Active (X-Ray). */
  tracing: string
  kmsKeyId?: string
  /** The access policy: who may publish and subscribe. */
  policy: string
  /** The delivery policy in effect, as JSON. */
  deliveryPolicy?: string
  owner: string
}

/** A subscription's own settings, from GetSubscriptionAttributes. */
export type SubscriptionSettings = {
  filterPolicy?: string
  /** MessageAttributes or MessageBody: what the filter policy reads. */
  filterPolicyScope: string
  rawMessageDelivery: boolean
  /** The queue undeliverable messages go to (its RedrivePolicy). */
  deadLetterArn?: string
}

/** The topic settings the console edits, by SNS's attribute names. */
export type TopicSetting = "DisplayName" | "TracingConfig" | "Policy"

/** The subscription settings the console edits, by SNS's attribute names. */
export type SubscriptionSetting =
  | "FilterPolicy"
  | "FilterPolicyScope"
  | "RawMessageDelivery"
  | "RedrivePolicy"

/** A message to publish: typed attributes, and optionally a message per protocol. */
export type OutgoingMessage = {
  body: string
  subject?: string
  attributes: AttributeRow[]
  /** The body is a JSON object with a message per protocol (MessageStructure json). */
  perProtocol: boolean
  groupId?: string
  deduplicationId?: string
}

/** One subscription of a topic. Its ARN is "PendingConfirmation" until confirmed. */
export type Subscription = { arn: string; protocol: string; endpoint: string; topicArn: string }

/** A topic to create. */
export type NewTopic = {
  name: string
  displayName: string
  fifo: boolean
  contentBasedDeduplication: boolean
}

/** A subscription to make: its endpoint, and settings it starts with. */
export type NewSubscription = {
  protocol: string
  endpoint: string
  rawMessageDelivery?: boolean
  filterPolicy?: string
  filterPolicyScope?: string
}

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

export const sns = {
  listTopics: async (where: RegionParams): Promise<Topic[]> => {
    const topics: Topic[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SNS.ListTopicsInput, SNS.ListTopicsResponse>(
        where,
        "sns",
        "ListTopics",
        { ...(token ? { NextToken: token } : {}) },
      )
      for (const t of output.Topics ?? []) topics.push(topic(t))
      token = output.NextToken
    } while (token)
    return topics.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** A topic's ARN, by name, from the list; SNS has no call that looks one up. */
  topicArn: async (where: RegionParams, name: string): Promise<string> => {
    const topics = await sns.listTopics(where)
    const topic = topics.find((t) => t.name === name)
    if (!topic) {
      throw new Error(`No topic named ${name} in ${whereText(where)}`)
    }
    return topic.arn
  },

  /**
   * Adds statements to a topic's policy, each only once; the policy's other
   * statements are kept (see withStatements).
   */
  addPolicyStatements: async (where: RegionParams, arn: string, statements: PolicyStatement[]) => {
    const output = await sdkCall<SNS.GetTopicAttributesInput, SNS.GetTopicAttributesResponse>(
      where,
      "sns",
      "GetTopicAttributes",
      { TopicArn: arn },
    )
    const policy = withStatements(output.Attributes?.Policy, statements)
    if (policy !== undefined) await sns.setTopicAttribute(where, arn, "Policy", policy)
  },

  details: async (where: RegionParams, arn: string): Promise<TopicDetails> => {
    const output = await sdkCall<SNS.GetTopicAttributesInput, SNS.GetTopicAttributesResponse>(
      where,
      "sns",
      "GetTopicAttributes",
      { TopicArn: arn },
    )
    return topicDetails(arn, output.Attributes ?? {})
  },

  /** Creates a topic; a FIFO topic's name must end in ".fifo". */
  createTopic: (where: RegionParams, topic: NewTopic) => {
    const attributes: Record<string, string> = {}
    if (topic.displayName) attributes.DisplayName = topic.displayName
    if (topic.fifo) {
      attributes.FifoTopic = "true"
      attributes.ContentBasedDeduplication = String(topic.contentBasedDeduplication)
    }
    return sdkCall<SNS.CreateTopicInput, SNS.CreateTopicResponse>(where, "sns", "CreateTopic", {
      Name: topic.name,
      ...(Object.keys(attributes).length > 0 ? { Attributes: attributes } : {}),
    })
  },

  deleteTopic: (where: RegionParams, arn: string) =>
    sdkCall<SNS.DeleteTopicInput, object>(where, "sns", "DeleteTopic", { TopicArn: arn }),

  listSubscriptions: async (where: RegionParams, arn: string): Promise<Subscription[]> => {
    const subscriptions: Subscription[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SNS.ListSubscriptionsByTopicInput,
        SNS.ListSubscriptionsByTopicResponse
      >(where, "sns", "ListSubscriptionsByTopic", {
        TopicArn: arn,
        ...(token ? { NextToken: token } : {}),
      })
      for (const s of output.Subscriptions ?? []) subscriptions.push(subscription(s))
      token = output.NextToken
    } while (token)
    return subscriptions
  },

  /** Subscribes an endpoint; rawMessageDelivery sends the bare message, without SNS's envelope. */
  subscribe: (where: RegionParams, arn: string, subscription: NewSubscription) => {
    const attributes: Record<string, string> = {}
    if (subscription.rawMessageDelivery) attributes.RawMessageDelivery = "true"
    if (subscription.filterPolicy) {
      attributes.FilterPolicy = subscription.filterPolicy
      attributes.FilterPolicyScope = subscription.filterPolicyScope ?? "MessageAttributes"
    }
    return sdkCall<SNS.SubscribeInput, SNS.SubscribeResponse>(where, "sns", "Subscribe", {
      TopicArn: arn,
      Protocol: subscription.protocol,
      Endpoint: subscription.endpoint,
      ReturnSubscriptionArn: true,
      ...(Object.keys(attributes).length > 0 ? { Attributes: attributes } : {}),
    })
  },

  /**
   * Adds a statement to a queue's policy that lets a topic send to it, as the
   * AWS console does when it subscribes a queue. Without it SNS withholds the
   * topic's messages from the queue. The statement's Sid names the topic, so
   * it is added only once; the policy's other statements are kept.
   */
  allowTopicToSendToQueue: async (
    where: RegionParams,
    topicArn: string,
    queue: { url: string; arn: string },
  ) => {
    await sqs.addPolicyStatements(where, queue.url, [topicSendStatement(topicArn, queue.arn)])
  },

  unsubscribe: (where: RegionParams, subscriptionArn: string) =>
    sdkCall<SNS.UnsubscribeInput, object>(where, "sns", "Unsubscribe", {
      SubscriptionArn: subscriptionArn,
    }),

  /**
   * Publishes one message to every subscription. A FIFO topic needs a message
   * group, and a deduplication ID unless it deduplicates by content.
   */
  publish: (where: RegionParams, arn: string, message: OutgoingMessage) => {
    const named = message.attributes.filter((row) => row.name.trim() !== "")
    return sdkCall<SNS.PublishInput, SNS.PublishResponse>(where, "sns", "Publish", {
      TopicArn: arn,
      Message: message.body,
      ...(message.perProtocol ? { MessageStructure: "json" } : {}),
      ...(message.subject ? { Subject: message.subject } : {}),
      ...(named.length > 0
        ? {
            MessageAttributes: Object.fromEntries(
              named.map((row) => [
                row.name.trim(),
                row.type === "Binary"
                  ? { DataType: row.type, BinaryValue: row.value.trim() }
                  : { DataType: row.type, StringValue: row.value },
              ]),
            ),
          }
        : {}),
      ...(message.groupId ? { MessageGroupId: message.groupId } : {}),
      ...(message.deduplicationId ? { MessageDeduplicationId: message.deduplicationId } : {}),
    })
  },

  /** Changes one of a topic's settings. */
  setTopicAttribute: (where: RegionParams, arn: string, name: TopicSetting, value: string) =>
    sdkCall<SNS.SetTopicAttributesInput, object>(where, "sns", "SetTopicAttributes", {
      TopicArn: arn,
      AttributeName: name,
      AttributeValue: value,
    }),

  /** A subscription's filter policy, raw delivery and dead-letter queue. */
  subscriptionSettings: async (
    where: RegionParams,
    subscriptionArn: string,
  ): Promise<SubscriptionSettings> => {
    const output = await sdkCall<
      SNS.GetSubscriptionAttributesInput,
      SNS.GetSubscriptionAttributesResponse
    >(where, "sns", "GetSubscriptionAttributes", { SubscriptionArn: subscriptionArn })
    return subscriptionSettings(output.Attributes ?? {})
  },

  /** Changes one of a subscription's settings; an empty FilterPolicy removes it. */
  setSubscriptionAttribute: (
    where: RegionParams,
    subscriptionArn: string,
    name: SubscriptionSetting,
    value: string,
  ) =>
    sdkCall<SNS.SetSubscriptionAttributesInput, object>(where, "sns", "SetSubscriptionAttributes", {
      SubscriptionArn: subscriptionArn,
      AttributeName: name,
      AttributeValue: value,
    }),

  /** Every subscription of every topic (ListSubscriptions, all pages). */
  listAllSubscriptions: async (where: RegionParams): Promise<Subscription[]> => {
    const subscriptions: Subscription[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SNS.ListSubscriptionsInput, SNS.ListSubscriptionsResponse>(
        where,
        "sns",
        "ListSubscriptions",
        { ...(token ? { NextToken: token } : {}) },
      )
      for (const s of output.Subscriptions ?? []) subscriptions.push(subscription(s))
      token = output.NextToken
    } while (token)
    return subscriptions
  },

  listTags: async (where: RegionParams, arn: string): Promise<Pair[]> => {
    const output = await sdkCall<SNS.ListTagsForResourceRequest, SNS.ListTagsForResourceResponse>(
      where,
      "sns",
      "ListTagsForResource",
      { ResourceArn: arn },
    )
    return (output.Tags ?? []).map((tag) => ({ key: tag.Key ?? "", value: tag.Value ?? "" }))
  },

  /** Replaces a topic's tags: removes the keys that went, then sets the rest. */
  saveTags: async (where: RegionParams, arn: string, saved: Pair[], next: Pair[]) => {
    const kept = new Set(next.map((tag) => tag.key.trim()))
    const removed = saved.map((tag) => tag.key).filter((key) => !kept.has(key))
    if (removed.length > 0) {
      await sdkCall<SNS.UntagResourceRequest, object>(where, "sns", "UntagResource", {
        ResourceArn: arn,
        TagKeys: removed,
      })
    }
    if (next.length > 0) {
      await sdkCall<SNS.TagResourceRequest, object>(where, "sns", "TagResource", {
        ResourceArn: arn,
        Tags: next.map((tag) => ({ Key: tag.key.trim(), Value: tag.value })),
      })
    }
  },
}

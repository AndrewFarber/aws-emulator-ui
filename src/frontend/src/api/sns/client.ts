// SNS: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import { sdkCall } from "../client"
import type { SNS, SQS } from "../sdk"
import { queuePolicyAllowingTopic, subscription, topic, topicDetails } from "./map"

export { topicName } from "./map"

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

export const sns = {
  listTopics: async (instance: string): Promise<Topic[]> => {
    const topics: Topic[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<SNS.ListTopicsInput, SNS.ListTopicsResponse>(
        instance,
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
  topicArn: async (instance: string, name: string): Promise<string> => {
    const topics = await sns.listTopics(instance)
    const topic = topics.find((t) => t.name === name)
    if (!topic) {
      throw new Error(`No topic named ${name} in ${instance}`)
    }
    return topic.arn
  },

  details: async (instance: string, arn: string): Promise<TopicDetails> => {
    const output = await sdkCall<SNS.GetTopicAttributesInput, SNS.GetTopicAttributesResponse>(
      instance,
      "sns",
      "GetTopicAttributes",
      { TopicArn: arn },
    )
    return topicDetails(arn, output.Attributes ?? {})
  },

  /** Creates a topic; a FIFO topic's name must end in ".fifo". */
  createTopic: (
    instance: string,
    topic: { name: string; fifo: boolean; contentBasedDeduplication: boolean },
  ) =>
    sdkCall<SNS.CreateTopicInput, SNS.CreateTopicResponse>(instance, "sns", "CreateTopic", {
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
    sdkCall<SNS.DeleteTopicInput, object>(instance, "sns", "DeleteTopic", { TopicArn: arn }),

  listSubscriptions: async (instance: string, arn: string): Promise<Subscription[]> => {
    const subscriptions: Subscription[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<
        SNS.ListSubscriptionsByTopicInput,
        SNS.ListSubscriptionsByTopicResponse
      >(instance, "sns", "ListSubscriptionsByTopic", {
        TopicArn: arn,
        ...(token ? { NextToken: token } : {}),
      })
      for (const s of output.Subscriptions ?? []) subscriptions.push(subscription(s))
      token = output.NextToken
    } while (token)
    return subscriptions
  },

  /** Subscribes an endpoint; rawMessageDelivery sends the bare message, without SNS's envelope. */
  subscribe: (
    instance: string,
    arn: string,
    subscription: { protocol: string; endpoint: string; rawMessageDelivery?: boolean },
  ) =>
    sdkCall<SNS.SubscribeInput, SNS.SubscribeResponse>(instance, "sns", "Subscribe", {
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
    const output = await sdkCall<SQS.GetQueueAttributesRequest, SQS.GetQueueAttributesResult>(
      instance,
      "sqs",
      "GetQueueAttributes",
      { QueueUrl: queue.url, AttributeNames: ["Policy"] },
    )
    const policy = queuePolicyAllowingTopic(output.Attributes?.Policy, topicArn, queue.arn)
    if (policy === undefined) {
      return
    }
    await sdkCall<SQS.SetQueueAttributesRequest, object>(instance, "sqs", "SetQueueAttributes", {
      QueueUrl: queue.url,
      Attributes: { Policy: policy },
    })
  },

  unsubscribe: (instance: string, subscriptionArn: string) =>
    sdkCall<SNS.UnsubscribeInput, object>(instance, "sns", "Unsubscribe", {
      SubscriptionArn: subscriptionArn,
    }),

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
    sdkCall<SNS.PublishInput, SNS.PublishResponse>(instance, "sns", "Publish", {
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

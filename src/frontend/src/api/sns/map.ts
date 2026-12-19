// SNS: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-web` tests them under plain Node.

import type { PolicyDocument } from "../client"
import type { Jsonified, SNS } from "../sdk"
import type { Subscription, SubscriptionSettings, Topic, TopicDetails } from "./client"

/** A topic's (or a queue's) name is the last part of its ARN. */
export function topicName(arn: string): string {
  return arn.slice(arn.lastIndexOf(":") + 1)
}

/** One topic of ListTopics. */
export function topic(t: Jsonified<SNS.Topic>): Topic {
  const arn = t.TopicArn ?? ""
  return { name: topicName(arn), arn }
}

/** A topic's settings and subscription counts, from the attributes GetTopicAttributes returns. */
export function topicDetails(arn: string, attributes: Record<string, string>): TopicDetails {
  return {
    arn,
    displayName: attributes.DisplayName ?? "",
    fifo: attributes.FifoTopic === "true",
    contentBasedDeduplication: attributes.ContentBasedDeduplication === "true",
    confirmed: Number(attributes.SubscriptionsConfirmed ?? 0),
    pending: Number(attributes.SubscriptionsPending ?? 0),
    tracing: attributes.TracingConfig ?? "PassThrough",
    kmsKeyId: attributes.KmsMasterKeyId || undefined,
    policy: attributes.Policy ?? "",
    deliveryPolicy: attributes.EffectiveDeliveryPolicy || attributes.DeliveryPolicy || undefined,
    owner: attributes.Owner ?? "",
  }
}

/** A subscription's settings, from the attributes GetSubscriptionAttributes returns. */
export function subscriptionSettings(attributes: Record<string, string>): SubscriptionSettings {
  let deadLetterArn: string | undefined
  try {
    deadLetterArn = attributes.RedrivePolicy
      ? (JSON.parse(attributes.RedrivePolicy) as { deadLetterTargetArn?: string })
          .deadLetterTargetArn
      : undefined
  } catch {
    deadLetterArn = undefined
  }
  return {
    filterPolicy: attributes.FilterPolicy || undefined,
    // SNS reads message attributes unless the scope says the body.
    filterPolicyScope: attributes.FilterPolicyScope || "MessageAttributes",
    rawMessageDelivery: attributes.RawMessageDelivery === "true",
    deadLetterArn,
  }
}

/** One subscription of ListSubscriptionsByTopic or ListSubscriptions. */
export function subscription(s: Jsonified<SNS.Subscription>): Subscription {
  return {
    arn: s.SubscriptionArn ?? "",
    protocol: s.Protocol ?? "",
    endpoint: s.Endpoint ?? "",
    topicArn: s.TopicArn ?? "",
  }
}

/**
 * A queue's policy (its Policy attribute, if it has one) with a statement that
 * lets a topic send to the queue, as JSON text; undefined when the policy has
 * that statement already. The statement's Sid names the topic.
 */
export function queuePolicyAllowingTopic(
  current: string | undefined,
  topicArn: string,
  queueArn: string,
): string | undefined {
  const policy: PolicyDocument = current ? JSON.parse(current) : { Version: "2012-10-17" }
  const statements = [policy.Statement ?? []].flat()
  const sid = `topic-subscription-${topicArn}`
  if (statements.some((s) => s.Sid === sid)) {
    return undefined
  }
  statements.push({
    Sid: sid,
    Effect: "Allow",
    Principal: { Service: "sns.amazonaws.com" },
    Action: "sqs:SendMessage",
    Resource: queueArn,
    Condition: { ArnLike: { "aws:SourceArn": topicArn } },
  })
  return JSON.stringify({ ...policy, Statement: statements })
}

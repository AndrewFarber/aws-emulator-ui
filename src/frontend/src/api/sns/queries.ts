// SNS: TanStack Query hooks for its console, and their query keys.

import { useQueries, useQuery } from "@tanstack/react-query"
import { subscriptionRedrivePolicy } from "@/api/sns/subscription-settings"
import type { RegionParams } from "@/api/types"
import type { Pair } from "@/components/pairs"
import { useChange } from "../queries"
import { sqs } from "../sqs/client"
import { sqsKeys } from "../sqs/queries"
import {
  type NewSubscription,
  type NewTopic,
  type OutgoingMessage,
  type SubscriptionSetting,
  type SubscriptionSettings,
  sns,
  type Topic,
  type TopicSetting,
} from "./client"

const snsKeys = {
  all: (where: RegionParams) => ["sns", where] as const,
  topics: (where: RegionParams) => ["sns", where, "topics"] as const,
  topic: (where: RegionParams, name: string) => ["sns", where, "topic", name] as const,
  subscriptions: (where: RegionParams, arn: string) =>
    ["sns", where, "subscriptions", arn] as const,
  allSubscriptions: (where: RegionParams) => ["sns", where, "all-subscriptions"] as const,
  subscription: (where: RegionParams, arn: string) => ["sns", where, "subscription", arn] as const,
  details: (where: RegionParams, arn: string) => ["sns", where, "details", arn] as const,
  tags: (where: RegionParams, arn: string) => ["sns", where, "tags", arn] as const,
}

export function useTopics(where: RegionParams) {
  return useQuery({ queryKey: snsKeys.topics(where), queryFn: () => sns.listTopics(where) })
}

/** A topic's ARN and details, by name. */
export function useTopic(where: RegionParams, name: string) {
  return useQuery({
    queryKey: snsKeys.topic(where, name),
    queryFn: async () => sns.details(where, await sns.topicArn(where, name)),
  })
}

/** Each topic's settings and counts, for the topic list's columns. */
export function useTopicsDetails(where: RegionParams, topics: Topic[]) {
  return useQueries({
    queries: topics.map((t) => ({
      queryKey: snsKeys.details(where, t.arn),
      queryFn: () => sns.details(where, t.arn),
    })),
  })
}

/** Every subscription of every topic. */
export function useAllSubscriptions(where: RegionParams) {
  return useQuery({
    queryKey: snsKeys.allSubscriptions(where),
    queryFn: () => sns.listAllSubscriptions(where),
  })
}

/** A confirmed subscription's settings; a pending one has none to read. */
export function useSubscriptionSettings(
  where: RegionParams,
  subscriptionArn: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: snsKeys.subscription(where, subscriptionArn),
    queryFn: () => sns.subscriptionSettings(where, subscriptionArn),
    enabled,
  })
}

export function useTopicTags(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: snsKeys.tags(where, arn),
    queryFn: () => sns.listTags(where, arn),
  })
}

export function useSubscriptions(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: snsKeys.subscriptions(where, arn),
    queryFn: () => sns.listSubscriptions(where, arn),
  })
}

export function useCreateTopic(where: RegionParams) {
  return useChange((topic: NewTopic) => sns.createTopic(where, topic), snsKeys.all(where))
}

export function useDeleteTopic(where: RegionParams) {
  return useChange((arn: string) => sns.deleteTopic(where, arn), snsKeys.all(where))
}

/** Subscribes an endpoint that isn't a queue: an address, a URL or a function's ARN. */
export function useSubscribe(where: RegionParams, arn: string) {
  return useChange(
    (subscription: NewSubscription) => sns.subscribe(where, arn, subscription),
    snsKeys.all(where),
  )
}

export function useSetTopicAttribute(where: RegionParams, arn: string) {
  return useChange(
    ({ name, value }: { name: TopicSetting; value: string }) =>
      sns.setTopicAttribute(where, arn, name, value),
    snsKeys.all(where),
  )
}

/** A subscription's settings as its Edit dialog saves them. */
export type SubscriptionEdit = {
  /** Empty removes the filter policy, and its scope with it. */
  filterPolicy: string
  filterPolicyScope: string
  rawMessageDelivery: boolean
  /** The dead-letter queue's URL, to set or change it; undefined keeps it as it is. */
  deadLetterQueueUrl?: string
}

/**
 * Saves what changed of a subscription's filter policy, scope, raw delivery
 * and dead-letter queue, one SetSubscriptionAttributes each; the queue's ARN
 * is looked up from its URL. The release refuses an empty RedrivePolicy, so a
 * dead-letter queue can be changed but not removed here.
 */
export function useEditSubscription(where: RegionParams, subscriptionArn: string) {
  return useChange(
    async ({ edit, current }: { edit: SubscriptionEdit; current: SubscriptionSettings }) => {
      const changes: { name: SubscriptionSetting; value: string }[] = []
      if (edit.filterPolicy !== (current.filterPolicy ?? "")) {
        changes.push({ name: "FilterPolicy", value: edit.filterPolicy })
      }
      const scopeChanged = edit.filterPolicyScope !== current.filterPolicyScope
      if (edit.filterPolicy !== "" && (scopeChanged || changes.length > 0)) {
        changes.push({ name: "FilterPolicyScope", value: edit.filterPolicyScope })
      }
      if (edit.rawMessageDelivery !== current.rawMessageDelivery) {
        changes.push({ name: "RawMessageDelivery", value: String(edit.rawMessageDelivery) })
      }
      if (edit.deadLetterQueueUrl) {
        const { arn } = await sqs.details(where, edit.deadLetterQueueUrl)
        if (arn !== current.deadLetterArn) {
          changes.push({ name: "RedrivePolicy", value: subscriptionRedrivePolicy(arn) })
        }
      }
      for (const change of changes) {
        await sns.setSubscriptionAttribute(where, subscriptionArn, change.name, change.value)
      }
    },
    snsKeys.all(where),
  )
}

export function useSaveTopicTags(where: RegionParams, arn: string) {
  return useChange(
    ({ saved, next }: { saved: Pair[]; next: Pair[] }) => sns.saveTags(where, arn, saved, next),
    snsKeys.all(where),
  )
}

/**
 * Subscribes a queue, by its URL: looks up its ARN and, if allowSend, first
 * lets the topic send to it through the queue's policy.
 */
export function useSubscribeQueue(where: RegionParams, arn: string) {
  return useChange(
    async (queue: {
      url: string
      allowSend: boolean
      rawMessageDelivery: boolean
      filterPolicy?: string
      filterPolicyScope?: string
    }) => {
      const { arn: queueArn } = await sqs.details(where, queue.url)
      if (queue.allowSend) {
        await sns.allowTopicToSendToQueue(where, arn, { url: queue.url, arn: queueArn })
      }
      return sns.subscribe(where, arn, {
        protocol: "sqs",
        endpoint: queueArn,
        rawMessageDelivery: queue.rawMessageDelivery,
        filterPolicy: queue.filterPolicy,
        filterPolicyScope: queue.filterPolicyScope,
      })
    },
    snsKeys.all(where),
  )
}

export function useUnsubscribe(where: RegionParams) {
  return useChange(
    (subscriptionArn: string) => sns.unsubscribe(where, subscriptionArn),
    snsKeys.all(where),
  )
}

/** Publishing reaches subscribed queues, so it refreshes their views too. */
export function usePublish(where: RegionParams, arn: string) {
  return useChange(
    (message: OutgoingMessage) => sns.publish(where, arn, message),
    sqsKeys.all(where),
  )
}

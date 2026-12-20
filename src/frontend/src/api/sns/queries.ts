// SNS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Pair } from "@/components/pairs"
import { subscriptionRedrivePolicy } from "@/features/sns/subscription-settings"
import { sqs } from "../sqs/client"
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
  all: (instance: string) => ["sns", instance] as const,
  topics: (instance: string) => ["sns", instance, "topics"] as const,
  topic: (instance: string, name: string) => ["sns", instance, "topic", name] as const,
  subscriptions: (instance: string, arn: string) =>
    ["sns", instance, "subscriptions", arn] as const,
  allSubscriptions: (instance: string) => ["sns", instance, "all-subscriptions"] as const,
  subscription: (instance: string, arn: string) => ["sns", instance, "subscription", arn] as const,
  details: (instance: string, arn: string) => ["sns", instance, "details", arn] as const,
  tags: (instance: string, arn: string) => ["sns", instance, "tags", arn] as const,
}

export function useTopics(instance: string) {
  return useQuery({ queryKey: snsKeys.topics(instance), queryFn: () => sns.listTopics(instance) })
}

/** A topic's ARN and details, by name. */
export function useTopic(instance: string, name: string) {
  return useQuery({
    queryKey: snsKeys.topic(instance, name),
    queryFn: async () => sns.details(instance, await sns.topicArn(instance, name)),
  })
}

/** Each topic's settings and counts, for the topic list's columns. */
export function useTopicsDetails(instance: string, topics: Topic[]) {
  return useQueries({
    queries: topics.map((t) => ({
      queryKey: snsKeys.details(instance, t.arn),
      queryFn: () => sns.details(instance, t.arn),
    })),
  })
}

/** Every subscription of every topic. */
export function useAllSubscriptions(instance: string) {
  return useQuery({
    queryKey: snsKeys.allSubscriptions(instance),
    queryFn: () => sns.listAllSubscriptions(instance),
  })
}

/** A confirmed subscription's settings; a pending one has none to read. */
export function useSubscriptionSettings(
  instance: string,
  subscriptionArn: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: snsKeys.subscription(instance, subscriptionArn),
    queryFn: () => sns.subscriptionSettings(instance, subscriptionArn),
    enabled,
  })
}

export function useTopicTags(instance: string, arn: string) {
  return useQuery({
    queryKey: snsKeys.tags(instance, arn),
    queryFn: () => sns.listTags(instance, arn),
  })
}

export function useSubscriptions(instance: string, arn: string) {
  return useQuery({
    queryKey: snsKeys.subscriptions(instance, arn),
    queryFn: () => sns.listSubscriptions(instance, arn),
  })
}

/** Any change to a topic refreshes every topic view of the instance. */
function useSnsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: snsKeys.all(instance) }),
  })
}

export function useCreateTopic(instance: string) {
  return useSnsMutation(instance, (topic: NewTopic) => sns.createTopic(instance, topic))
}

export function useDeleteTopic(instance: string) {
  return useSnsMutation(instance, (arn: string) => sns.deleteTopic(instance, arn))
}

/** Subscribes an endpoint that isn't a queue: an address, a URL or a function's ARN. */
export function useSubscribe(instance: string, arn: string) {
  return useSnsMutation(instance, (subscription: NewSubscription) =>
    sns.subscribe(instance, arn, subscription),
  )
}

export function useSetTopicAttribute(instance: string, arn: string) {
  return useSnsMutation(instance, ({ name, value }: { name: TopicSetting; value: string }) =>
    sns.setTopicAttribute(instance, arn, name, value),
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
export function useEditSubscription(instance: string, subscriptionArn: string) {
  return useSnsMutation(
    instance,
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
        const { arn } = await sqs.details(instance, edit.deadLetterQueueUrl)
        if (arn !== current.deadLetterArn) {
          changes.push({ name: "RedrivePolicy", value: subscriptionRedrivePolicy(arn) })
        }
      }
      for (const change of changes) {
        await sns.setSubscriptionAttribute(instance, subscriptionArn, change.name, change.value)
      }
    },
  )
}

export function useSaveTopicTags(instance: string, arn: string) {
  return useSnsMutation(instance, ({ saved, next }: { saved: Pair[]; next: Pair[] }) =>
    sns.saveTags(instance, arn, saved, next),
  )
}

/**
 * Subscribes a queue, by its URL: looks up its ARN and, if allowSend, first
 * lets the topic send to it through the queue's policy.
 */
export function useSubscribeQueue(instance: string, arn: string) {
  return useSnsMutation(
    instance,
    async (queue: {
      url: string
      allowSend: boolean
      rawMessageDelivery: boolean
      filterPolicy?: string
      filterPolicyScope?: string
    }) => {
      const { arn: queueArn } = await sqs.details(instance, queue.url)
      if (queue.allowSend) {
        await sns.allowTopicToSendToQueue(instance, arn, { url: queue.url, arn: queueArn })
      }
      return sns.subscribe(instance, arn, {
        protocol: "sqs",
        endpoint: queueArn,
        rawMessageDelivery: queue.rawMessageDelivery,
        filterPolicy: queue.filterPolicy,
        filterPolicyScope: queue.filterPolicyScope,
      })
    },
  )
}

export function useUnsubscribe(instance: string) {
  return useSnsMutation(instance, (subscriptionArn: string) =>
    sns.unsubscribe(instance, subscriptionArn),
  )
}

/** Publishing reaches subscribed queues, so it refreshes their views too. */
export function usePublish(instance: string, arn: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (message: OutgoingMessage) => sns.publish(instance, arn, message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["sqs", instance] }),
  })
}

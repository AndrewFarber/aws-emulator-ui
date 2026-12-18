// SNS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { sqs } from "../sqs/client"
import { sns } from "./client"

const snsKeys = {
  all: (instance: string) => ["sns", instance] as const,
  topics: (instance: string) => ["sns", instance, "topics"] as const,
  topic: (instance: string, name: string) => ["sns", instance, "topic", name] as const,
  subscriptions: (instance: string, arn: string) =>
    ["sns", instance, "subscriptions", arn] as const,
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
  return useSnsMutation(
    instance,
    (topic: { name: string; fifo: boolean; contentBasedDeduplication: boolean }) =>
      sns.createTopic(instance, topic),
  )
}

export function useDeleteTopic(instance: string) {
  return useSnsMutation(instance, (arn: string) => sns.deleteTopic(instance, arn))
}

/** Subscribes an endpoint that isn't a queue: an address, a URL or a function's ARN. */
export function useSubscribe(instance: string, arn: string) {
  return useSnsMutation(instance, (subscription: { protocol: string; endpoint: string }) =>
    sns.subscribe(instance, arn, subscription),
  )
}

/**
 * Subscribes a queue, by its URL: looks up its ARN and, if allowSend, first
 * lets the topic send to it through the queue's policy.
 */
export function useSubscribeQueue(instance: string, arn: string) {
  return useSnsMutation(
    instance,
    async (queue: { url: string; allowSend: boolean; rawMessageDelivery: boolean }) => {
      const { arn: queueArn } = await sqs.details(instance, queue.url)
      if (queue.allowSend) {
        await sns.allowTopicToSendToQueue(instance, arn, { url: queue.url, arn: queueArn })
      }
      return sns.subscribe(instance, arn, {
        protocol: "sqs",
        endpoint: queueArn,
        rawMessageDelivery: queue.rawMessageDelivery,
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
    mutationFn: (message: {
      body: string
      subject?: string
      attributes?: Record<string, string>
      groupId?: string
      deduplicationId?: string
    }) => sns.publish(instance, arn, message),
    onSettled: () => qc.invalidateQueries({ queryKey: ["sqs", instance] }),
  })
}

// SQS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { sqs } from "./client"

const sqsKeys = {
  all: (instance: string) => ["sqs", instance] as const,
  queues: (instance: string) => ["sqs", instance, "queues"] as const,
  queue: (instance: string, name: string) => ["sqs", instance, "queue", name] as const,
}

export function useQueues(instance: string) {
  return useQuery({ queryKey: sqsKeys.queues(instance), queryFn: () => sqs.listQueues(instance) })
}

/** A queue's URL and details, by name; polled, since messages come and go. */
export function useQueue(instance: string, name: string) {
  return useQuery({
    queryKey: sqsKeys.queue(instance, name),
    queryFn: async () => {
      const url = await sqs.queueUrl(instance, name)
      return { url, ...(await sqs.details(instance, url)) }
    },
    refetchInterval: 5_000,
  })
}

/** Any change to a queue refreshes every queue view of the instance. */
function useSqsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: sqsKeys.all(instance) }),
  })
}

export function useCreateQueue(instance: string) {
  return useSqsMutation(instance, ({ name, fifo }: { name: string; fifo: boolean }) =>
    sqs.createQueue(instance, name, fifo),
  )
}

export function useDeleteQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.deleteQueue(instance, url))
}

export function usePurgeQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.purgeQueue(instance, url))
}

export function useSendMessage(instance: string, url: string) {
  return useSqsMutation(
    instance,
    (message: { body: string; delaySeconds?: number; groupId?: string }) =>
      sqs.sendMessage(instance, url, message),
  )
}

export function useReceiveMessages(instance: string, url: string) {
  return useSqsMutation(instance, (visibilitySeconds: number) =>
    sqs.receiveMessages(instance, url, visibilitySeconds),
  )
}

export function useDeleteMessage(instance: string, url: string) {
  return useSqsMutation(instance, (receiptHandle: string) =>
    sqs.deleteMessage(instance, url, receiptHandle),
  )
}

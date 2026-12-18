// SQS: TanStack Query hooks for its console, and their query keys.

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { type QueueState, type ReceivedMessage, type Receiving, type Redrive, sqs } from "./client"
import { moveTaskIsActive, queueDetails, queueSettings } from "./map"
import type { OutgoingMessage } from "./send"
import {
  changedAttributes,
  createAttributes,
  deadLetterChanged,
  type Pair,
  type SettingsForm,
  tagChanges,
  tagRecord,
} from "./settings"

const sqsKeys = {
  all: (instance: string) => ["sqs", instance] as const,
  queues: (instance: string) => ["sqs", instance, "queues"] as const,
  queue: (instance: string, name: string) => ["sqs", instance, "queue", name] as const,
  attributes: (instance: string, url: string) => ["sqs", instance, "attributes", url] as const,
  tags: (instance: string, url: string) => ["sqs", instance, "tags", url] as const,
  deadLetterSources: (instance: string, url: string) =>
    ["sqs", instance, "dead-letter-sources", url] as const,
  moveTasks: (instance: string, arn: string) => ["sqs", instance, "move-tasks", arn] as const,
  triggers: (instance: string, arn: string) => ["sqs", instance, "triggers", arn] as const,
  subscriptions: (instance: string, arn: string) =>
    ["sqs", instance, "subscriptions", arn] as const,
}

/** How often a queue's counts are read again while its page or the list is open. */
const countsPollMs = 5_000

/** How often a running redrive's status is read again. */
const moveTaskPollMs = 2_000

export function useQueues(instance: string) {
  return useQuery({ queryKey: sqsKeys.queues(instance), queryFn: () => sqs.listQueues(instance) })
}

/** A queue's URL, counts and settings, by name; polled, since messages come and go. */
export function useQueue(instance: string, name: string) {
  return useQuery({
    queryKey: sqsKeys.queue(instance, name),
    queryFn: async (): Promise<QueueState> => {
      const url = await sqs.queueUrl(instance, name)
      const attributes = await sqs.attributes(instance, url)
      return { url, ...queueDetails(attributes), settings: queueSettings(attributes), attributes }
    },
    refetchInterval: countsPollMs,
  })
}

/**
 * Each listed queue's counts and settings, one GetQueueAttributes per queue.
 * Polled while poll is set; otherwise read once loaded is set, and on refresh.
 */
export function useQueueAttributes(
  instance: string,
  urls: string[],
  { poll, loaded }: { poll: boolean; loaded: boolean },
) {
  return useQueries({
    queries: urls.map((url) => ({
      queryKey: sqsKeys.attributes(instance, url),
      queryFn: async () => {
        const attributes = await sqs.attributes(instance, url)
        return { details: queueDetails(attributes), settings: queueSettings(attributes) }
      },
      enabled: poll || loaded,
      refetchInterval: poll ? countsPollMs : (false as const),
    })),
  })
}

/** Reads every listed queue's counts again: Refresh counts, when the list doesn't poll. */
export function useRefreshQueueAttributes(instance: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: [...sqsKeys.all(instance), "attributes"] })
}

export function useQueueTags(instance: string, url: string) {
  return useQuery({
    queryKey: sqsKeys.tags(instance, url),
    queryFn: () => sqs.tags(instance, url),
  })
}

/** The queues that send their failed messages to this one. */
export function useDeadLetterSources(instance: string, url: string) {
  return useQuery({
    queryKey: sqsKeys.deadLetterSources(instance, url),
    queryFn: () => sqs.deadLetterSources(instance, url),
  })
}

/** A dead-letter queue's recent redrives, newest first; polled while the latest runs. */
export function useMoveTasks(instance: string, arn: string, enabled: boolean) {
  return useQuery({
    queryKey: sqsKeys.moveTasks(instance, arn),
    queryFn: () => sqs.moveTasks(instance, arn),
    enabled,
    refetchInterval: (q) => (moveTaskIsActive(q.state.data?.[0]) ? moveTaskPollMs : false),
  })
}

/** The Lambda functions reading a queue. */
export function useQueueTriggers(instance: string, arn: string) {
  return useQuery({
    queryKey: sqsKeys.triggers(instance, arn),
    queryFn: () => sqs.triggers(instance, arn),
    retry: false,
  })
}

/** The SNS topics delivering to a queue. */
export function useQueueSubscriptions(instance: string, arn: string) {
  return useQuery({
    queryKey: sqsKeys.subscriptions(instance, arn),
    queryFn: () => sqs.subscriptions(instance, arn),
    retry: false,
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

/** What Create queue sends: the name (with .fifo for FIFO), its settings and tags. */
export type NewQueue = { name: string; fifo: boolean; settings: SettingsForm; tags: Pair[] }

export function useCreateQueue(instance: string) {
  return useSqsMutation(instance, async (queue: NewQueue) => {
    const deadLetterArn = queue.settings.deadLetterQueue
      ? await sqs.queueArn(instance, queue.settings.deadLetterQueue)
      : undefined
    return sqs.createQueue(
      instance,
      queue.name,
      createAttributes(queue.settings, queue.fifo, deadLetterArn),
      tagRecord(queue.tags),
    )
  })
}

/** Saves what changed in Edit settings; the dead-letter queue's ARN is looked up first. */
export function useSaveSettings(instance: string, url: string, fifo: boolean) {
  return useSqsMutation(instance, async (forms: { saved: SettingsForm; next: SettingsForm }) => {
    const deadLetter = forms.next.deadLetterQueue
    const lookUp = deadLetter !== "" && deadLetterChanged(forms.saved, forms.next)
    const deadLetterArn = lookUp ? await sqs.queueArn(instance, deadLetter) : undefined
    const attributes = changedAttributes(forms.saved, forms.next, fifo, deadLetterArn)
    if (Object.keys(attributes).length === 0) return
    await sqs.setAttributes(instance, url, attributes)
  })
}

/** Saves the tags form: TagQueue for new and changed tags, UntagQueue for removed ones. */
export function useSaveTags(instance: string, url: string) {
  return useSqsMutation(instance, async (tags: { saved: Pair[]; next: Pair[] }) => {
    const { set, remove } = tagChanges(tags.saved, tags.next)
    if (Object.keys(set).length > 0) await sqs.tagQueue(instance, url, set)
    if (remove.length > 0) await sqs.untagQueue(instance, url, remove)
  })
}

export function useDeleteQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.deleteQueue(instance, url))
}

export function usePurgeQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.purgeQueue(instance, url))
}

/** Sends one message to a queue, by URL: the queue on the page, or another (Send again). */
export function useSendMessage(instance: string) {
  return useSqsMutation(instance, ({ url, message }: { url: string; message: OutgoingMessage }) =>
    sqs.sendMessage(instance, url, message),
  )
}

export function useSendCopies(instance: string, url: string) {
  return useSqsMutation(
    instance,
    (copies: { message: OutgoingMessage; count: number; newId: () => string }) =>
      sqs.sendCopies(instance, url, copies.message, copies.count, copies.newId),
  )
}

export function useReceiveMessages(instance: string, url: string) {
  return useSqsMutation(instance, (receiving: Receiving) =>
    sqs.receiveMessages(instance, url, receiving),
  )
}

export function useDeleteMessage(instance: string, url: string) {
  return useSqsMutation(instance, (receiptHandle: string) =>
    sqs.deleteMessage(instance, url, receiptHandle),
  )
}

/** Deletes the chosen messages in one batch; resolves to why any couldn't be deleted. */
export function useDeleteMessages(instance: string, url: string) {
  return useSqsMutation(instance, (receiptHandles: string[]) =>
    sqs.deleteMessages(instance, url, receiptHandles),
  )
}

/** Makes a received message available again (its visibility timeout set to 0). */
export function useMakeVisible(instance: string, url: string) {
  return useSqsMutation(instance, (receiptHandle: string) =>
    sqs.changeVisibility(instance, url, receiptHandle, 0),
  )
}

/** Sends a received message to a queue, then deletes it here: Move. */
export function useMoveMessage(instance: string, url: string) {
  return useSqsMutation(
    instance,
    async (move: { message: ReceivedMessage; to: string; outgoing: OutgoingMessage }) => {
      await sqs.sendMessage(instance, move.to, move.outgoing)
      await sqs.deleteMessage(instance, url, move.message.receiptHandle)
    },
  )
}

export function useStartRedrive(instance: string) {
  return useSqsMutation(instance, (redrive: Redrive) => sqs.startMoveTask(instance, redrive))
}

export function useCancelRedrive(instance: string) {
  return useSqsMutation(instance, (handle: string) => sqs.cancelMoveTask(instance, handle))
}

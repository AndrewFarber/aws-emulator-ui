// SQS: TanStack Query hooks for its console, and their query keys.

import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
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

/** SQS's query keys; other consoles refresh SQS's queries through all. */
export const sqsKeys = {
  all: (where: RegionParams) => ["sqs", where] as const,
  queues: (where: RegionParams) => ["sqs", where, "queues"] as const,
  queue: (where: RegionParams, name: string) => ["sqs", where, "queue", name] as const,
  attributes: (where: RegionParams, url: string) => ["sqs", where, "attributes", url] as const,
  tags: (where: RegionParams, url: string) => ["sqs", where, "tags", url] as const,
  deadLetterSources: (where: RegionParams, url: string) =>
    ["sqs", where, "dead-letter-sources", url] as const,
  moveTasks: (where: RegionParams, arn: string) => ["sqs", where, "move-tasks", arn] as const,
  triggers: (where: RegionParams, arn: string) => ["sqs", where, "triggers", arn] as const,
  subscriptions: (where: RegionParams, arn: string) =>
    ["sqs", where, "subscriptions", arn] as const,
}

/** How often a queue's counts are read again while its page or the list is open. */
const countsPollMs = 5_000

/** How often a running redrive's status is read again. */
const moveTaskPollMs = 2_000

export function useQueues(where: RegionParams) {
  return useQuery({ queryKey: sqsKeys.queues(where), queryFn: () => sqs.listQueues(where) })
}

/** A queue's URL, counts and settings, by name; polled, since messages come and go. */
export function useQueue(where: RegionParams, name: string) {
  return useQuery({
    queryKey: sqsKeys.queue(where, name),
    queryFn: async (): Promise<QueueState> => {
      const url = await sqs.queueUrl(where, name)
      const attributes = await sqs.attributes(where, url)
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
  where: RegionParams,
  urls: string[],
  { poll, loaded }: { poll: boolean; loaded: boolean },
) {
  return useQueries({
    queries: urls.map((url) => ({
      queryKey: sqsKeys.attributes(where, url),
      queryFn: async () => {
        const attributes = await sqs.attributes(where, url)
        return { details: queueDetails(attributes), settings: queueSettings(attributes) }
      },
      enabled: poll || loaded,
      refetchInterval: poll ? countsPollMs : (false as const),
    })),
  })
}

/** Reads every listed queue's counts again: Refresh counts, when the list doesn't poll. */
export function useRefreshQueueAttributes(where: RegionParams) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: [...sqsKeys.all(where), "attributes"] })
}

export function useQueueTags(where: RegionParams, url: string) {
  return useQuery({
    queryKey: sqsKeys.tags(where, url),
    queryFn: () => sqs.tags(where, url),
  })
}

/** The queues that send their failed messages to this one. */
export function useDeadLetterSources(where: RegionParams, url: string) {
  return useQuery({
    queryKey: sqsKeys.deadLetterSources(where, url),
    queryFn: () => sqs.deadLetterSources(where, url),
  })
}

/** A dead-letter queue's recent redrives, newest first; polled while the latest runs. */
export function useMoveTasks(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: sqsKeys.moveTasks(where, arn),
    queryFn: () => sqs.moveTasks(where, arn),
    refetchInterval: (q) => (moveTaskIsActive(q.state.data?.[0]) ? moveTaskPollMs : false),
  })
}

/** The Lambda functions reading a queue. */
export function useQueueTriggers(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: sqsKeys.triggers(where, arn),
    queryFn: () => sqs.triggers(where, arn),
    retry: false,
  })
}

/** The SNS topics delivering to a queue. */
export function useQueueSubscriptions(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: sqsKeys.subscriptions(where, arn),
    queryFn: () => sqs.subscriptions(where, arn),
    retry: false,
  })
}

/** What Create queue sends: the name (with .fifo for FIFO), its settings and tags. */
export type NewQueue = { name: string; fifo: boolean; settings: SettingsForm; tags: Pair[] }

export function useCreateQueue(where: RegionParams) {
  return useChange(async (queue: NewQueue) => {
    const deadLetterArn = queue.settings.deadLetterQueue
      ? await sqs.queueArn(where, queue.settings.deadLetterQueue)
      : undefined
    return sqs.createQueue(
      where,
      queue.name,
      createAttributes(queue.settings, queue.fifo, deadLetterArn),
      tagRecord(queue.tags),
    )
  }, sqsKeys.all(where))
}

/** Saves what changed in Edit settings; the dead-letter queue's ARN is looked up first. */
export function useSaveSettings(where: RegionParams, url: string, fifo: boolean) {
  return useChange(async (forms: { saved: SettingsForm; next: SettingsForm }) => {
    const deadLetter = forms.next.deadLetterQueue
    const lookUp = deadLetter !== "" && deadLetterChanged(forms.saved, forms.next)
    const deadLetterArn = lookUp ? await sqs.queueArn(where, deadLetter) : undefined
    const attributes = changedAttributes(forms.saved, forms.next, fifo, deadLetterArn)
    if (Object.keys(attributes).length === 0) return
    await sqs.setAttributes(where, url, attributes)
  }, sqsKeys.all(where))
}

/** Saves the tags form: TagQueue for new and changed tags, UntagQueue for removed ones. */
export function useSaveTags(where: RegionParams, url: string) {
  return useChange(async (tags: { saved: Pair[]; next: Pair[] }) => {
    const { set, remove } = tagChanges(tags.saved, tags.next)
    if (Object.keys(set).length > 0) await sqs.tagQueue(where, url, set)
    if (remove.length > 0) await sqs.untagQueue(where, url, remove)
  }, sqsKeys.all(where))
}

export function useDeleteQueue(where: RegionParams) {
  return useChange((url: string) => sqs.deleteQueue(where, url), sqsKeys.all(where))
}

export function usePurgeQueue(where: RegionParams) {
  return useChange((url: string) => sqs.purgeQueue(where, url), sqsKeys.all(where))
}

/** Sends one message to a queue, by URL: the queue on the page, or another (Send again). */
export function useSendMessage(where: RegionParams) {
  return useChange(
    ({ url, message }: { url: string; message: OutgoingMessage }) =>
      sqs.sendMessage(where, url, message),
    sqsKeys.all(where),
  )
}

export function useSendCopies(where: RegionParams, url: string) {
  return useChange(
    (copies: { message: OutgoingMessage; count: number; newId: () => string }) =>
      sqs.sendCopies(where, url, copies.message, copies.count, copies.newId),
    sqsKeys.all(where),
  )
}

export function useReceiveMessages(where: RegionParams, url: string) {
  return useChange(
    (receiving: Receiving) => sqs.receiveMessages(where, url, receiving),
    sqsKeys.all(where),
  )
}

export function useDeleteMessage(where: RegionParams, url: string) {
  return useChange(
    (receiptHandle: string) => sqs.deleteMessage(where, url, receiptHandle),
    sqsKeys.all(where),
  )
}

/** Deletes the chosen messages in one batch; resolves to why any couldn't be deleted. */
export function useDeleteMessages(where: RegionParams, url: string) {
  return useChange(
    (receiptHandles: string[]) => sqs.deleteMessages(where, url, receiptHandles),
    sqsKeys.all(where),
  )
}

/** Makes a received message available again (its visibility timeout set to 0). */
export function useMakeVisible(where: RegionParams, url: string) {
  return useChange(
    (receiptHandle: string) => sqs.changeVisibility(where, url, receiptHandle, 0),
    sqsKeys.all(where),
  )
}

/** Sends a received message to a queue, then deletes it here: Move. */
export function useMoveMessage(where: RegionParams, url: string) {
  return useChange(
    async (move: { message: ReceivedMessage; to: string; outgoing: OutgoingMessage }) => {
      await sqs.sendMessage(where, move.to, move.outgoing)
      await sqs.deleteMessage(where, url, move.message.receiptHandle)
    },
    sqsKeys.all(where),
  )
}

export function useStartRedrive(where: RegionParams) {
  return useChange((redrive: Redrive) => sqs.startMoveTask(where, redrive), sqsKeys.all(where))
}

export function useCancelRedrive(where: RegionParams) {
  return useChange((handle: string) => sqs.cancelMoveTask(where, handle), sqsKeys.all(where))
}

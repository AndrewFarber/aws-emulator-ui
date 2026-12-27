// The Queues page: which queues a filter keeps, whether their counts are
// polled, and which queues are dead-letter queues. Plain functions, no React,
// so `just test-frontend` tests them under plain Node.

import type { QueueSettings } from "@/api/sqs/client"

/**
 * The most queues whose counts the list polls, one GetQueueAttributes each
 * every 5 s. Above it, counts load when asked, so a big instance isn't flooded.
 */
export const countsPollLimit = 50

/** Whether the list polls its queues' counts, or loads them only when asked. */
export function pollsCounts(shown: number): boolean {
  return shown <= countsPollLimit
}

/** The queues whose names contain the filter, in any case. */
export function filterQueues<Q extends { name: string }>(queues: Q[], filter: string): Q[] {
  const wanted = filter.trim().toLowerCase()
  if (wanted === "") return queues
  return queues.filter((queue) => queue.name.toLowerCase().includes(wanted))
}

/**
 * For each dead-letter queue, by ARN, the names of the queues whose redrive
 * policy names it: read from the attributes the list already has.
 */
export function deadLetterSources(
  queues: { name: string; settings?: Pick<QueueSettings, "deadLetter"> }[],
): Map<string, string[]> {
  const sources = new Map<string, string[]>()
  for (const queue of queues) {
    const deadLetterArn = queue.settings?.deadLetter?.arn
    if (!deadLetterArn) continue
    sources.set(deadLetterArn, [...(sources.get(deadLetterArn) ?? []), queue.name])
  }
  return sources
}

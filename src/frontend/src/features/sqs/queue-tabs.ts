// A queue's page has tabs; the tab shown is in the URL (?tab=settings), so a
// reload or a link keeps it. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A queue page's tabs, in the order they show; Messages is the default. */
export const queueTabs = [
  { value: "messages", label: "Messages" },
  { value: "settings", label: "Settings" },
  { value: "dead-letter", label: "Dead-letter queue" },
  { value: "consumers", label: "Consumers and producers" },
  { value: "tags", label: "Tags" },
] as const

export type QueueTab = (typeof queueTabs)[number]["value"]

/** The default tab, which the URL leaves out. */
export const defaultQueueTab = "messages" satisfies QueueTab

/** A queue page's search: the tab, unless it's the default. */
export type QueueSearch = { tab?: Exclude<QueueTab, typeof defaultQueueTab> }

/** Whether a value names one of a queue page's tabs. */
export function isQueueTab(value: unknown): value is QueueTab {
  return queueTabs.some((tab) => tab.value === value)
}

/** The router's check of a queue page's search: anything but another tab means Messages. */
export function queueSearch(search: Record<string, unknown>): QueueSearch {
  const tab = search.tab
  return isQueueTab(tab) && tab !== defaultQueueTab ? { tab } : {}
}

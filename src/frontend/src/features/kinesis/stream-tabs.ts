// A stream's page has tabs; the tab shown is in the URL (?tab=shards), so a
// reload or a link keeps it. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A stream page's tabs, in the order they show; Data viewer is the default. */
export const streamTabs = [
  { value: "data", label: "Data viewer" },
  { value: "shards", label: "Shards" },
  { value: "consumers", label: "Consumers" },
  { value: "configuration", label: "Configuration" },
] as const

export type StreamTab = (typeof streamTabs)[number]["value"]

/** The default tab, which the URL leaves out. */
export const defaultStreamTab = "data" satisfies StreamTab

/** A stream page's search: the tab, unless it's the default. */
export type StreamSearch = { tab?: Exclude<StreamTab, typeof defaultStreamTab> }

/** Whether a value names one of a stream page's tabs. */
export function isStreamTab(value: unknown): value is StreamTab {
  return streamTabs.some((tab) => tab.value === value)
}

/** The router's check of a stream page's search: anything but another tab means Data viewer. */
export function streamSearch(search: Record<string, unknown>): StreamSearch {
  const tab = search.tab
  return isStreamTab(tab) && tab !== defaultStreamTab ? { tab } : {}
}

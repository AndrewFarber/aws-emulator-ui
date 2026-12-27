// A cluster's page has tabs; the tab shown is in the URL (?tab=tasks), so a
// reload or a link keeps it. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A cluster page's tabs, in the order they show; Services is the default. */
export const clusterTabs = [
  { value: "services", label: "Services" },
  { value: "tasks", label: "Tasks" },
] as const

export type ClusterTab = (typeof clusterTabs)[number]["value"]

/** A cluster page's search: the tab, unless it's the default. */
export type ClusterSearch = { tab?: Exclude<ClusterTab, "services"> }

/** Whether a value names one of a cluster page's tabs. */
export function isClusterTab(value: unknown): value is ClusterTab {
  return clusterTabs.some((tab) => tab.value === value)
}

/** The router's check of a cluster page's search: anything but another tab means Services. */
export function clusterSearch(search: Record<string, unknown>): ClusterSearch {
  const tab = search.tab
  return isClusterTab(tab) && tab !== "services" ? { tab } : {}
}

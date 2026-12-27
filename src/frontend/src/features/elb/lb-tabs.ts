// A load balancer's page has tabs; the tab shown is in the URL (?tab=tester),
// so a reload or a link keeps it. Plain functions, no React, so `just
// test-frontend` tests them under plain Node.

/** A load balancer page's tabs, in the order they show; Listeners and rules is the default. */
export const lbTabs = [
  { value: "listeners", label: "Listeners and rules" },
  { value: "tester", label: "Route tester" },
  { value: "attributes", label: "Attributes" },
  { value: "tags", label: "Tags" },
] as const

export type LbTab = (typeof lbTabs)[number]["value"]

/** A load balancer page's search: the tab, unless it's the default. */
export type LbSearch = { tab?: Exclude<LbTab, "listeners"> }

/** Whether a value names one of a load balancer page's tabs. */
export function isLbTab(value: unknown): value is LbTab {
  return lbTabs.some((tab) => tab.value === value)
}

/** The router's check of a load balancer page's search: anything but another tab means Listeners. */
export function lbSearch(search: Record<string, unknown>): LbSearch {
  const tab = search.tab
  return isLbTab(tab) && tab !== "listeners" ? { tab } : {}
}

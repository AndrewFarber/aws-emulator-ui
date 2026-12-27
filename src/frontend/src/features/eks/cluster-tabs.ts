// An EKS cluster's page has tabs; the tab shown is in the URL (?tab=compute),
// so a reload or a link keeps it. Plain functions, no React, so `just
// test-frontend` tests them under plain Node.

/** A cluster page's tabs, grouped as AWS's console groups them; Overview is the default. */
export const eksTabs = [
  { value: "overview", label: "Overview" },
  { value: "compute", label: "Compute" },
  { value: "addons", label: "Add-ons" },
  { value: "access", label: "Access" },
  { value: "updates", label: "Updates" },
] as const

export type EksTab = (typeof eksTabs)[number]["value"]

/** A cluster page's search: the tab, unless it's the default. */
export type EksSearch = { tab?: Exclude<EksTab, "overview"> }

/** Whether a value names one of a cluster page's tabs. */
export function isEksTab(value: unknown): value is EksTab {
  return eksTabs.some((tab) => tab.value === value)
}

/** The router's check of a cluster page's search: anything but another tab means Overview. */
export function eksSearch(search: Record<string, unknown>): EksSearch {
  const tab = search.tab
  return isEksTab(tab) && tab !== "overview" ? { tab } : {}
}

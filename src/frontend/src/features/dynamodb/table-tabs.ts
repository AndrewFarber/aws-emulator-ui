// A table's page has tabs; the tab shown is in the URL (?tab=settings), so a
// reload or a link keeps it. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A table page's tabs, in the order they show; Items is the default. */
export const tableTabs = [
  { value: "items", label: "Items" },
  { value: "indexes", label: "Indexes" },
  { value: "settings", label: "Settings" },
  { value: "tags", label: "Tags" },
] as const

export type TableTab = (typeof tableTabs)[number]["value"]

/** The default tab, which the URL leaves out. */
export const defaultTableTab = "items" satisfies TableTab

/** A table page's search: the tab unless it's the default, and an index to query. */
export type TableSearch = { tab?: Exclude<TableTab, typeof defaultTableTab>; index?: string }

/** Whether a value names one of a table page's tabs. */
export function isTableTab(value: unknown): value is TableTab {
  return tableTabs.some((tab) => tab.value === value)
}

/** The router's check of a table page's search: anything else means Items, the table itself. */
export function tableSearch(search: Record<string, unknown>): TableSearch {
  const { tab, index } = search
  return {
    ...(isTableTab(tab) && tab !== defaultTableTab && { tab }),
    ...(typeof index === "string" && index !== "" && { index }),
  }
}

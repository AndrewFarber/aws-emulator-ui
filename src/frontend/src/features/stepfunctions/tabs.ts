// A state machine's page and an execution's page have tabs; the tab shown is
// in the URL (?tab=definition), so a reload or a link keeps it. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

/** A state machine page's tabs, in the order they show; Executions is the default. */
export const machineTabs = [
  { value: "executions", label: "Executions" },
  { value: "definition", label: "Definition" },
  { value: "tags", label: "Tags" },
] as const

export type MachineTab = (typeof machineTabs)[number]["value"]

/** An execution page's tabs; Steps is the default. */
export const executionTabs = [
  { value: "steps", label: "Steps" },
  { value: "input", label: "Input and output" },
  { value: "events", label: "Events" },
] as const

export type ExecutionTab = (typeof executionTabs)[number]["value"]

/** A page's search: the tab, unless it's the first. */
export type TabSearch<Tab extends string> = { tab?: Tab }

/** The router's check of a page's search: anything but another of its tabs means the first. */
function tabSearch<Tab extends string>(tabs: readonly { value: Tab }[]) {
  return (search: Record<string, unknown>): TabSearch<Tab> => {
    const tab = tabs.find((t) => t.value === search.tab && t !== tabs[0])
    return tab ? { tab: tab.value } : {}
  }
}

export const machineSearch = tabSearch(machineTabs)
export const executionSearch = tabSearch(executionTabs)

/** Whether a value names one of these tabs. */
export function isTab<Tab extends string>(
  tabs: readonly { value: Tab }[],
  value: unknown,
): value is Tab {
  return tabs.some((t) => t.value === value)
}

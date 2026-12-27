// The Active services page's rows: each active service (ontology rule 14) with
// its name and where it opens, under its category. Plain functions, no React,
// so `just test-frontend` tests them under plain Node.

import type { ActiveService, Category, ServiceSummary } from "@/api/types"

/** Where a service with a custom console opens, and its name there. */
export interface CustomConsole<Path extends string = string> {
  label: string
  /** Its first page's route. */
  path: Path
}

/** One active service, as the page lists it. */
export interface ActiveRow<Path extends string = string> {
  service: string
  /** Its custom console's label if it has one, otherwise its catalog name. */
  label: string
  /** Its custom console's first page; none when it has only the generic console. */
  customPath?: Path
  calls: number
  lastCall: string
}

/** The active services of one category, in the order the engine gave them. */
export interface ActiveCategory<Path extends string = string> {
  category: Category
  rows: ActiveRow<Path>[]
}

/**
 * The active services under their categories, in the categories' order. A
 * service the catalog doesn't list is skipped: there is nothing to open.
 */
export function activeCategories<Path extends string>(
  active: readonly ActiveService[],
  summaries: readonly ServiceSummary[],
  categories: readonly Category[],
  customConsoles: ReadonlyMap<string, CustomConsole<Path>>,
): ActiveCategory<Path>[] {
  const rowsByCategory = new Map<Category, ActiveRow<Path>[]>()
  for (const { service, calls, lastCall } of active) {
    const summary = summaries.find((s) => s.service === service)
    if (!summary) continue
    const custom = customConsoles.get(service)
    const row: ActiveRow<Path> = {
      service,
      label: custom?.label ?? summary.name,
      customPath: custom?.path,
      calls,
      lastCall,
    }
    const rows = rowsByCategory.get(summary.category) ?? []
    rows.push(row)
    rowsByCategory.set(summary.category, rows)
  }
  return categories.flatMap((category) => {
    const rows = rowsByCategory.get(category)
    return rows ? [{ category, rows }] : []
  })
}

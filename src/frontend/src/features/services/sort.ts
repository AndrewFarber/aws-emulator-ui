// Ordering Choose services' rows by one of its columns. Plain functions, no
// React, so `just test-frontend` tests them under plain Node.

import type { ServiceSummary } from "@/api/types"

/** A column the rows can be ordered by: the name, the ID, or the operations not implemented. */
export type SortColumn = "name" | "service" | "notImplemented"

/** The words `aria-sort` uses, so a header can pass its direction on as is. */
export type SortDirection = "ascending" | "descending"

export interface Sort {
  column: SortColumn
  direction: SortDirection
}

/** Rows start ordered by name, A to Z. */
export const defaultSort: Sort = { column: "name", direction: "ascending" }

/** Two services in a column's ascending order; ties go by name. */
function compare(a: ServiceSummary, b: ServiceSummary, column: SortColumn): number {
  if (column === "notImplemented") {
    const difference = a.notImplemented - b.notImplemented
    return difference !== 0 ? difference : a.name.localeCompare(b.name)
  }
  return a[column].localeCompare(b[column])
}

/** A sorted copy of services. */
export function sortServices(services: readonly ServiceSummary[], sort: Sort): ServiceSummary[] {
  const sign = sort.direction === "ascending" ? 1 : -1
  return [...services].sort((a, b) => sign * compare(a, b, sort.column))
}

/** The sort after clicking a column's header: the same column flips, another starts ascending. */
export function nextSort(current: Sort, column: SortColumn): Sort {
  if (current.column !== column) {
    return { column, direction: "ascending" }
  }
  const direction = current.direction === "ascending" ? "descending" : "ascending"
  return { column, direction }
}

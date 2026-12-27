// What the items explorer asks for (a scan, or a query on a key) as a Query
// or Scan input. Every attribute name goes through a placeholder (#n0), so a
// reserved word (status, total, name: hundreds of them) never fails the call.
// Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { DynamoDB, Jsonified } from "../sdk"
import type { AttributeValue, Item } from "./attribute-values"

/** A key attribute: its name and its type, a string, a number or a blob. */
export type KeyAttribute = { name: string; type: "S" | "N" | "B" }

/** A table's or an index's key: its partition key, and its sort key if it has one. */
export type KeySchema = { partition: KeyAttribute; sort?: KeyAttribute }

/** How a query compares the sort key. */
export type SortOperator = "=" | "<" | "<=" | ">" | ">=" | "between" | "begins_with"

export const sortOperators: { value: SortOperator; label: string }[] = [
  { value: "=", label: "Equal to" },
  { value: "<", label: "Less than" },
  { value: "<=", label: "Less than or equal to" },
  { value: ">", label: "Greater than" },
  { value: ">=", label: "Greater than or equal to" },
  { value: "between", label: "Between" },
  { value: "begins_with", label: "Begins with" },
]

/** How a filter compares an attribute. */
export type FilterOperator =
  | "="
  | "<>"
  | "<"
  | "<="
  | ">"
  | ">="
  | "begins_with"
  | "contains"
  | "exists"
  | "not_exists"

export const filterOperators: { value: FilterOperator; label: string }[] = [
  { value: "=", label: "Equal to" },
  { value: "<>", label: "Not equal to" },
  { value: "<", label: "Less than" },
  { value: "<=", label: "Less than or equal to" },
  { value: ">", label: "Greater than" },
  { value: ">=", label: "Greater than or equal to" },
  { value: "begins_with", label: "Begins with" },
  { value: "contains", label: "Contains" },
  { value: "exists", label: "Exists" },
  { value: "not_exists", label: "Doesn't exist" },
]

/** The type a filter's value is compared as. */
export type FilterType = "S" | "N" | "BOOL"

/** One filter: an attribute, how it compares, and to what. */
export type Filter = {
  attribute: string
  operator: FilterOperator
  type: FilterType
  value: string
}

/** What the explorer asks for: a scan of everything, or a query on a key. */
export type Search = {
  mode: "scan" | "query"
  /** An index's name; none reads the table itself. */
  index?: string
  partitionValue: string
  sortOperator: SortOperator
  sortValue: string
  /** The upper bound, for between. */
  sortValueTo: string
  /** Newest first, for a query: the sort key in descending order. */
  descending: boolean
  filters: Filter[]
}

export const newSearch: Search = {
  mode: "scan",
  partitionValue: "",
  sortOperator: "=",
  sortValue: "",
  sortValueTo: "",
  descending: false,
  filters: [],
}

/** The parts Query and Scan share, and Query's key condition. */
export type SearchInput = Pick<
  Jsonified<DynamoDB.QueryInput>,
  | "IndexName"
  | "KeyConditionExpression"
  | "FilterExpression"
  | "ExpressionAttributeNames"
  | "ExpressionAttributeValues"
  | "ScanIndexForward"
>

/** A search's input, or why it can't be sent. */
export type BuiltSearch =
  | { input: SearchInput; problem?: undefined }
  | { input?: undefined; problem: string }

/** A key's value, typed as the key is: a number checked, a blob as base64. */
function keyValue(attribute: KeyAttribute, text: string): AttributeValue | string {
  if (attribute.type === "N") {
    return text.trim() !== "" && Number.isFinite(Number(text))
      ? { N: text.trim() }
      : `${attribute.name} is a number.`
  }
  return attribute.type === "B" ? { B: text } : { S: text }
}

/** A filter's value, typed as chosen. */
function filterValue(filter: Filter): AttributeValue | string {
  if (filter.type === "N") {
    return filter.value.trim() !== "" && Number.isFinite(Number(filter.value))
      ? { N: filter.value.trim() }
      : `${filter.attribute} is compared as a number.`
  }
  if (filter.type === "BOOL") return { BOOL: filter.value === "true" }
  return { S: filter.value }
}

/** Builds a search's expressions over a table's or an index's key. */
export function buildSearch(search: Search, keys: KeySchema): BuiltSearch {
  const names: Record<string, string> = {}
  const values: Record<string, AttributeValue> = {}
  const name = (attribute: string) => {
    const placeholder = `#n${Object.keys(names).length}`
    names[placeholder] = attribute
    return placeholder
  }
  const value = (v: AttributeValue) => {
    const placeholder = `:v${Object.keys(values).length}`
    values[placeholder] = v
    return placeholder
  }

  const input: SearchInput = {}
  if (search.index) input.IndexName = search.index

  if (search.mode === "query") {
    if (search.partitionValue === "") return { problem: `Enter a ${keys.partition.name} value.` }
    const partition = keyValue(keys.partition, search.partitionValue)
    if (typeof partition === "string") return { problem: partition }
    const conditions = [`${name(keys.partition.name)} = ${value(partition)}`]
    if (keys.sort && search.sortValue !== "") {
      const sortName = name(keys.sort.name)
      const from = keyValue(keys.sort, search.sortValue)
      if (typeof from === "string") return { problem: from }
      if (search.sortOperator === "begins_with") {
        conditions.push(`begins_with(${sortName}, ${value(from)})`)
      } else if (search.sortOperator === "between") {
        const to = keyValue(keys.sort, search.sortValueTo)
        if (search.sortValueTo === "") return { problem: "Enter the upper bound too." }
        if (typeof to === "string") return { problem: to }
        conditions.push(`${sortName} BETWEEN ${value(from)} AND ${value(to)}`)
      } else {
        conditions.push(`${sortName} ${search.sortOperator} ${value(from)}`)
      }
    }
    input.KeyConditionExpression = conditions.join(" AND ")
    if (search.descending) input.ScanIndexForward = false
  }

  const filters: string[] = []
  for (const filter of search.filters) {
    if (filter.attribute.trim() === "") return { problem: "Every filter needs an attribute name." }
    const attribute = name(filter.attribute.trim())
    if (filter.operator === "exists") {
      filters.push(`attribute_exists(${attribute})`)
      continue
    }
    if (filter.operator === "not_exists") {
      filters.push(`attribute_not_exists(${attribute})`)
      continue
    }
    const v = filterValue(filter)
    if (typeof v === "string") return { problem: v }
    if (filter.operator === "begins_with" || filter.operator === "contains") {
      filters.push(`${filter.operator}(${attribute}, ${value(v)})`)
    } else {
      filters.push(`${attribute} ${filter.operator} ${value(v)}`)
    }
  }
  if (filters.length > 0) input.FilterExpression = filters.join(" AND ")

  if (Object.keys(names).length > 0) input.ExpressionAttributeNames = names
  if (Object.keys(values).length > 0) input.ExpressionAttributeValues = values
  return { input }
}

/** A page of a search's items, with DynamoDB's counts and where the next page starts. */
export type SearchPage = {
  items: Item[]
  /** Items returned, after filters. */
  count: number
  /** Items read before filters: more than count when a filter dropped some. */
  scanned: number
  /** The next page's start; none on the last page. */
  lastKey?: Item
}

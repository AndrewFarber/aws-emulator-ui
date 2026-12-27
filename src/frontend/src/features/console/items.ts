// A generic console's table: the list operation's items as rows, and the input
// a read or delete operation takes for one row. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import type { OperationDescription, Shape } from "@/api/types"

/** The shape types a table shows as a column. */
const scalarTypes = new Set(["string", "enum", "integer", "long", "double", "boolean", "timestamp"])
/** At most this many columns, so a table stays readable. */
const maxColumns = 4

export type Row = Record<string, unknown>

export interface Table {
  rows: Row[]
  columns: string[]
  /**
   * Whether each row wraps a bare value, such as one of SQS's queue URLs, under
   * the list's member name rather than holding an item's own members.
   */
  bare: boolean
}

/** The list output's items as rows, and the columns to show. */
export function tableOf(
  output: unknown,
  list: OperationDescription,
  shapes: ReadonlyMap<string, Shape>,
): Table {
  const outputShape = list.output ? shapes.get(list.output) : undefined
  const itemsMember =
    outputShape?.members?.find((m) => m.name === list.pagination?.items) ??
    outputShape?.members?.find((m) => shapes.get(m.shape)?.type === "list")
  const items = ((output as Row | undefined)?.[itemsMember?.name ?? ""] ?? []) as unknown[]
  const itemShape = shapes.get(shapes.get(itemsMember?.shape ?? "")?.element ?? "")
  if (itemShape?.type !== "structure") {
    // A list of strings, such as SQS's queue URLs.
    const name = itemsMember?.name ?? "Item"
    return { rows: items.map((item) => ({ [name]: item })), columns: [name], bare: true }
  }
  const columns = (itemShape.members ?? [])
    .filter((member) => scalarTypes.has(shapes.get(member.shape)?.type ?? ""))
    .slice(0, maxColumns)
    .map((member) => member.name)
  return { rows: items as Row[], columns, bare: false }
}

/**
 * An operation's input for one row: each required member, from the row's
 * member of the same name. A bare row's value fills the input only when it
 * requires exactly one member (a queue URL for DeleteQueue's QueueUrl).
 * A member the row lacks comes from the input the person listed with, such as
 * the FunctionName Lambda's ListAliases took, which its aliases don't carry.
 * Undefined when neither has a required member, so no call goes out with a
 * value the person didn't choose.
 */
export function inputFor(
  input: Shape | undefined,
  row: Row,
  bare: boolean,
  listedWith: Row = {},
): Row | undefined {
  if (!input) return undefined
  const required = (input.members ?? []).filter((member) => member.required)
  if (required.length === 0) return undefined
  const values: Row = {}
  if (bare) {
    const unlisted = required.filter((member) => listedWith[member.name] === undefined)
    if (unlisted.length !== 1) return undefined
    const value = Object.values(row)[0]
    if (value === undefined) return undefined
    for (const member of required) {
      values[member.name] = member === unlisted[0] ? value : listedWith[member.name]
    }
    return values
  }
  for (const member of required) {
    const value = row[member.name] ?? listedWith[member.name]
    if (value === undefined) return undefined
    values[member.name] = value
  }
  return values
}

/** Whether two inputs from inputFor name the same item. */
export function sameInput(a: Row | undefined, b: Row | undefined): boolean {
  if (a === undefined || b === undefined) return false
  const names = Object.keys(a)
  if (names.length !== Object.keys(b).length) return false
  return names.every((name) => a[name] === b[name])
}

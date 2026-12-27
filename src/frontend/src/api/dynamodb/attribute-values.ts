// DynamoDB's attribute values (DynamoDB JSON: {"S": "Ann"}, {"N": "42"}) and
// plain JSON, both ways, for showing and editing items. Plain functions, no
// React, so `just test-frontend` tests them under plain Node.

import type { DynamoDB, Jsonified } from "../sdk"

/** One attribute value as it crosses in a call: a blob (B, BS) as base64. */
export type AttributeValue = Jsonified<DynamoDB.AttributeValue>

/** An item: its attributes by name. */
export type Item = Record<string, AttributeValue>

/** A value of plain JSON. */
export type PlainValue =
  | string
  | number
  | boolean
  | null
  | PlainValue[]
  | { [key: string]: PlainValue }

/** How an item's JSON is written: plain JSON, or DynamoDB JSON with each value's type. */
export type ItemFormat = "plain" | "dynamodb"

/** An attribute value's type, as DynamoDB names it: S, N, B, SS, NS, BS, M, L, NULL or BOOL. */
export type AttributeType = "S" | "N" | "B" | "SS" | "NS" | "BS" | "M" | "L" | "NULL" | "BOOL"

const attributeTypes: AttributeType[] = ["S", "N", "B", "SS", "NS", "BS", "M", "L", "NULL", "BOOL"]

/** A value's type, or undefined when it holds none DynamoDB knows. */
export function attributeType(value: AttributeValue): AttributeType | undefined {
  return attributeTypes.find((type) => value[type] !== undefined)
}

/** Whether a number's text survives a trip through a JavaScript number unchanged. */
function exactNumber(text: string): boolean {
  return String(Number(text)) === text
}

/**
 * Whether plain JSON can hold this value exactly, so editing it as plain JSON
 * and saving writes it back unchanged: no sets or blobs (plain JSON has
 * neither), and no number a JavaScript number would round (1.10, 2^53 + 1).
 */
export function plainSafe(value: AttributeValue): boolean {
  if (value.S !== undefined || value.BOOL !== undefined || value.NULL !== undefined) return true
  if (value.N !== undefined) return exactNumber(value.N)
  if (value.L !== undefined) return value.L.every(plainSafe)
  if (value.M !== undefined) return Object.values(value.M).every(plainSafe)
  return false
}

/** Whether plain JSON can hold every attribute of an item exactly. */
export function itemPlainSafe(item: Item): boolean {
  return Object.values(item).every(plainSafe)
}

/**
 * A value as plain JSON: a number as a number (as text when a number would
 * round it), a set as an array, a blob as its base64.
 */
export function toPlain(value: AttributeValue): PlainValue {
  if (value.S !== undefined) return value.S
  if (value.N !== undefined) return exactNumber(value.N) ? Number(value.N) : value.N
  if (value.BOOL !== undefined) return value.BOOL
  if (value.NULL !== undefined) return null
  if (value.B !== undefined) return value.B
  if (value.SS !== undefined) return value.SS
  if (value.BS !== undefined) return value.BS
  if (value.NS !== undefined) return value.NS.map((n) => (exactNumber(n) ? Number(n) : n))
  if (value.L !== undefined) return value.L.map(toPlain)
  if (value.M !== undefined) return plainItem(value.M)
  return null
}

/** An item as plain JSON. */
export function plainItem(item: Item): Record<string, PlainValue> {
  return Object.fromEntries(Object.entries(item).map(([name, value]) => [name, toPlain(value)]))
}

/** A plain JSON value as an attribute value: an array as a list, an object as a map. */
export function fromPlain(value: PlainValue): AttributeValue {
  if (value === null) return { NULL: true }
  if (typeof value === "string") return { S: value }
  if (typeof value === "number") return { N: String(value) }
  if (typeof value === "boolean") return { BOOL: value }
  if (Array.isArray(value)) return { L: value.map(fromPlain) }
  return { M: itemFromPlain(value) }
}

/** A plain JSON object as an item. */
export function itemFromPlain(record: { [key: string]: PlainValue }): Item {
  return Object.fromEntries(Object.entries(record).map(([name, value]) => [name, fromPlain(value)]))
}

/** An item as JSON for its editor, indented. */
export function itemJson(item: Item, format: ItemFormat): string {
  return JSON.stringify(format === "plain" ? plainItem(item) : item, null, 2)
}

/** An item read from its editor's JSON, or why it can't be. */
export type ParsedItem = { item: Item; problem?: undefined } | { item?: undefined; problem: string }

/** Reads an item from JSON in either format, checking DynamoDB JSON's types. */
export function parseItem(text: string, format: ItemFormat): ParsedItem {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return { problem: `Not JSON: ${err instanceof Error ? err.message : String(err)}` }
  }
  if (!isRecord(parsed)) return { problem: "An item is a JSON object of attributes." }
  if (format === "plain") return { item: itemFromPlain(parsed as { [key: string]: PlainValue }) }
  for (const [name, value] of Object.entries(parsed)) {
    const problem = valueProblem(value)
    if (problem) return { problem: `${name}: ${problem}` }
  }
  return { item: parsed as Item }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Why a DynamoDB JSON value isn't one, or undefined when it is. */
function valueProblem(value: unknown): string | undefined {
  if (!isRecord(value)) return 'each value is an object with its type, such as {"S": "text"}'
  const keys = Object.keys(value)
  const type = keys[0] as AttributeType
  if (keys.length !== 1 || !attributeTypes.includes(type)) {
    return `one type of ${attributeTypes.join(", ")}, such as {"S": "text"}`
  }
  const inner = value[type]
  const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string")
  switch (type) {
    case "S":
    case "B":
      return typeof inner === "string" ? undefined : `${type} takes a string`
    case "N":
      return typeof inner === "string" && inner.trim() !== "" && Number.isFinite(Number(inner))
        ? undefined
        : 'N takes a number as a string, such as {"N": "42"}'
    case "SS":
    case "NS":
    case "BS":
      return strings(inner) && (inner as string[]).length > 0
        ? undefined
        : `${type} takes a non-empty array of strings`
    case "BOOL":
      return typeof inner === "boolean" ? undefined : "BOOL takes true or false"
    case "NULL":
      return inner === true ? undefined : "NULL takes true"
    case "L":
      if (!Array.isArray(inner)) return "L takes an array of values"
      return inner.map(valueProblem).find((problem) => problem !== undefined)
    case "M":
      if (!isRecord(inner)) return "M takes an object of values"
      return Object.values(inner)
        .map(valueProblem)
        .find((problem) => problem !== undefined)
  }
}

/** The longest a value shows in a table cell before it's cut. */
const cellLength = 80

/** A value, short, for a table cell: text as is, the rest as compact JSON. */
export function cellText(value: AttributeValue): string {
  let text: string
  if (value.S !== undefined) text = value.S
  else if (value.N !== undefined) text = value.N
  else if (value.B !== undefined) text = `binary, ${base64Bytes(value.B)} bytes`
  else if (value.SS !== undefined || value.NS !== undefined) text = `{${toPlainSet(value)}}`
  else if (value.BS !== undefined) text = `{${value.BS.length} blobs}`
  else text = JSON.stringify(toPlain(value))
  return text.length > cellLength ? `${text.slice(0, cellLength - 1)}…` : text
}

function toPlainSet(value: AttributeValue): string {
  return (value.SS ?? value.NS ?? []).join(", ")
}

/** How many bytes a base64 string holds. */
function base64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0
  return (base64.length / 4) * 3 - padding
}

/**
 * A table's columns for these items: the key attributes first, in the order
 * given, then every other attribute any item has, by name.
 */
export function itemColumns(items: Item[], keyNames: string[]): string[] {
  const others = new Set<string>()
  for (const item of items) {
    for (const name of Object.keys(item)) {
      if (!keyNames.includes(name)) others.add(name)
    }
  }
  return [...keyNames, ...[...others].sort((a, b) => a.localeCompare(b))]
}

/** An item's key: only its key attributes. */
export function itemKey(item: Item, keyNames: string[]): Item {
  return Object.fromEntries(keyNames.filter((name) => item[name]).map((name) => [name, item[name]]))
}

/** A key as one string, the same for equal keys, to tell items apart. */
export function keyId(key: Item): string {
  return JSON.stringify(
    Object.keys(key)
      .sort()
      .map((name) => [name, key[name]]),
  )
}

/**
 * Whether an item's time to live has passed: its TTL attribute is a number
 * of epoch seconds before now. DynamoDB deletes such items within days; this
 * release keeps them, so the console marks them.
 */
export function expired(item: Item, ttlAttribute: string | undefined, nowSeconds: number) {
  if (!ttlAttribute) return false
  const value = item[ttlAttribute]?.N
  return value !== undefined && Number(value) < nowSeconds
}

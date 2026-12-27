// The values a form built from a shape edits (shape-field.tsx): which field
// each shape gets, and how each edit changes the JSON the engine's call takes.
// A member that isn't set is left out (undefined). Plain functions, no React,
// so `just test-frontend` tests them under plain Node.

import type { Member, Shape } from "@/api/types"

/** A JSON object: a structure's members, or a map's entries. */
export type JsonObject = Record<string, unknown>

/** Nesting deeper than this shows a JSON box, so a recursive shape stays finite. */
export const maxDepth = 6

/** The kinds of field a form shows for a value. */
export type FieldKind =
  | "structure"
  | "union"
  | "list"
  | "map"
  | "choice"
  | "boolean"
  | "number"
  | "text"
  | "json"
  | "streaming"

/** Which field a value of this shape gets; a shape the form can't reach gets a JSON box. */
export function fieldKind(shape: Shape | undefined, depth: number): FieldKind {
  if (!shape) return "json"
  if (shape.streaming) return "streaming"
  if (depth > maxDepth) return "json"
  switch (shape.type) {
    case "structure":
      return "structure"
    case "union":
      return "union"
    case "list":
      return "list"
    case "map":
      return "map"
    case "enum":
      return "choice"
    case "boolean":
      return "boolean"
    case "integer":
    case "long":
    case "double":
      return "number"
    case "document":
      return "json"
    default:
      return "text"
  }
}

/** The hint a text field shows for a shape: a timestamp's format, a blob's encoding, a pattern. */
export function textPlaceholder(shape: Shape): string | undefined {
  if (shape.type === "timestamp") return "2026-12-31T00:00:00Z"
  if (shape.type === "blob") return "Base64"
  return shape.constraints?.pattern
}

/** A value as an object; anything else (not set, a list, a string) as an empty one. */
export function asObject(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {}
}

/** A structure's required members, its optional ones, and the optional ones that are set. */
export function memberGroups(members: Member[], object: JsonObject) {
  const required = members.filter((m) => m.required)
  const optional = members.filter((m) => !m.required)
  const setOptional = optional.filter((m) => object[m.name] !== undefined)
  return { required, optional, setOptional }
}

/**
 * A structure with one member set to next, or removed when next is undefined.
 * A nested structure left with no members is itself not set.
 */
export function withMember(
  object: JsonObject,
  name: string,
  next: unknown,
  depth: number,
): JsonObject | undefined {
  const updated = { ...object, [name]: next }
  if (next === undefined) {
    delete updated[name]
  }
  return Object.keys(updated).length === 0 && depth > 0 ? undefined : updated
}

/** Where a member travels, unless in the body: "header x-amz-acl", "uri Bucket", … */
export function memberLocation(member: Member): string | undefined {
  if (member.location === "body") return undefined
  return `${member.location} ${member.wireName ?? ""}`.trim()
}

/** Whether a shape is a structure or a union, which a form nests under its member. */
export function isNested(shape: Shape | undefined): boolean {
  return shape?.type === "structure" || shape?.type === "union"
}

/** The member a union's value has chosen: its only key. */
export function chosenMember(value: unknown): string | undefined {
  return Object.keys(asObject(value))[0]
}

/** A union with the chosen member and its value not set yet; null chooses none. */
export function chooseMember(name: unknown): JsonObject | undefined {
  return name === null ? undefined : { [String(name)]: undefined }
}

/** A union's value: {"Member": value}, null while the member's value isn't set. */
export function unionValue(name: string, next: unknown): JsonObject {
  return { [name]: next ?? null }
}

/** A list's value: its items, or not set when it has none. */
export function listValue(items: unknown[]): unknown[] | undefined {
  return items.length === 0 ? undefined : items
}

/** What a list's add button adds: an empty structure, or an item not set yet. */
export function newListItem(elementType: string | undefined): JsonObject | undefined {
  return elementType === "structure" ? {} : undefined
}

/** A map's value: its entries as an object, or not set when it has none. */
export function mapValue(entries: [string, unknown][]): JsonObject | undefined {
  return entries.length === 0 ? undefined : Object.fromEntries(entries)
}

/** What a map's add button adds: a numbered key with its value not set. */
export function newMapEntry(entries: [string, unknown][]): [string, unknown] {
  return [`key${entries.length + 1}`, undefined]
}

/** A boolean as its choice's text ("true" or "false"), or not set. */
export function booleanText(value: unknown): string | undefined {
  return value === undefined ? undefined : String(value)
}

/** A boolean choice's text as the boolean, or not set. */
export function booleanValue(text: unknown): boolean | undefined {
  return text === undefined ? undefined : text === "true"
}

/** Typed text as a value: an empty field is not set. */
export function textValue(text: string): string | undefined {
  return text === "" ? undefined : text
}

/** A typed number as a value: an empty field is not set. */
export function numberValue(text: string): number | undefined {
  return text === "" ? undefined : Number(text)
}

/** Typed JSON, parsed: blank is not set, and text that isn't JSON yet is invalid. */
export function parseJson(text: string): { value: unknown } | { invalid: true } {
  if (text.trim() === "") return { value: undefined }
  try {
    return { value: JSON.parse(text) }
  } catch {
    return { invalid: true }
  }
}

// A secret's value: how the page shows it, and how the value editor holds it
// while it's typed. Plain functions, no React, so `just test-frontend` tests them.

/** One key/value row. The id keeps React's rows stable while people edit. */
export type Pair = { id: number; key: string; value: string }

/** How the value is typed: as plain text, or as key/value pairs stored as a JSON object. */
export type ValueMode = "text" | "pairs"

/** A secret's value while it's being typed. */
export type ValueDraft = { mode: ValueMode; text: string; pairs: Pair[] }

let nextPairId = 0

/** A pair with a new id, empty unless given a key and value. */
export function newPair(key = "", value = ""): Pair {
  nextPairId += 1
  return { id: nextPairId, key, value }
}

/** A blank draft: plain text, with one empty pair ready if people switch. */
export function emptyDraft(): ValueDraft {
  return { mode: "text", text: "", pairs: [newPair()] }
}

/** A JSON object, parsed, or undefined when the text is anything else. */
function jsonObject(text: string): Record<string, unknown> | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return undefined
  }
  return parsed as Record<string, unknown>
}

/**
 * A draft that starts from a stored value, so one field can change without
 * retyping the rest. Pairs only for a JSON object of strings, since pairs
 * store strings and would turn a number or a nested object into text; any
 * other value is plain text, exactly as stored.
 */
export function draftFromValue(text: string): ValueDraft {
  const object = jsonObject(text)
  const entries = object ? Object.entries(object) : []
  const allStrings = entries.length > 0 && entries.every(([, v]) => typeof v === "string")
  if (allStrings) {
    return { mode: "pairs", text, pairs: entries.map(([key, v]) => newPair(key, v as string)) }
  }
  return { mode: "text", text, pairs: [newPair()] }
}

/**
 * Adds the fields of the database credentials the CDK's DatabaseSecret and
 * RDS store, for a local database, keeping every pair already typed (a field
 * already there keeps its value) and dropping empty rows. The password is
 * left to type or generate.
 */
export function withDatabaseCredentials(pairs: Pair[]): Pair[] {
  const fields = [
    ["username", "admin"],
    ["password", ""],
    ["engine", "postgres"],
    ["host", "localhost"],
    ["port", "5432"],
    ["dbname", ""],
  ]
  const kept = pairs.filter((pair) => pair.key.trim() !== "" || pair.value !== "")
  const keys = new Set(kept.map((pair) => pair.key.trim()))
  const added = fields.filter(([key]) => !keys.has(key)).map(([key, value]) => newPair(key, value))
  return [...kept, ...added]
}

/** The pairs that have a key; a row with no key is ignored. */
function filledPairs(draft: ValueDraft): Pair[] {
  return draft.pairs.filter((pair) => pair.key.trim() !== "")
}

/** The SecretString a draft stores: its text, or its pairs as a JSON object. */
export function draftValue(draft: ValueDraft): string {
  if (draft.mode === "text") return draft.text
  const entries = filledPairs(draft).map((pair) => [pair.key.trim(), pair.value])
  return JSON.stringify(Object.fromEntries(entries))
}

/** The most a value may hold, in bytes (SecretString's limit). */
export const maxValueBytes = 65_536

/** Why a draft can't be saved yet, or undefined when it can. */
export function draftProblem(draft: ValueDraft): string | undefined {
  if (draft.mode === "text" && draft.text === "") return "Enter a value."
  if (draft.mode === "pairs") {
    const keys = filledPairs(draft).map((pair) => pair.key.trim())
    if (keys.length === 0) return "Add at least one key."
    const repeated = keys.find((key, i) => keys.indexOf(key) !== i)
    if (repeated !== undefined) return `The key "${repeated}" appears more than once.`
  }
  const bytes = new TextEncoder().encode(draftValue(draft)).length
  if (bytes > maxValueBytes) return `The value is ${bytes} bytes; the most is ${maxValueBytes}.`
  return undefined
}

/**
 * How the page shows a value: a JSON object with only plain values (strings,
 * numbers, booleans or null) as fields, any other JSON formatted, anything
 * else as its text.
 */
export type ValueView =
  | { kind: "fields"; fields: { key: string; value: string }[] }
  | { kind: "json"; text: string }
  | { kind: "text"; text: string }

export function valueView(text: string): ValueView {
  const object = jsonObject(text)
  if (object) {
    const entries = Object.entries(object)
    const plain = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v)
    if (entries.length > 0 && entries.every(([, v]) => plain(v))) {
      return { kind: "fields", fields: entries.map(([key, v]) => ({ key, value: String(v) })) }
    }
  }
  const formatted = formatJson(text)
  return formatted === undefined ? { kind: "text", text } : { kind: "json", text: formatted }
}

/** JSON text indented two spaces, or undefined when the text isn't JSON (a bare string too). */
export function formatJson(text: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== "object" || parsed === null) return undefined
  return JSON.stringify(parsed, null, 2)
}

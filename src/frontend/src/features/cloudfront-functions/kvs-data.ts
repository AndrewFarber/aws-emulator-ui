// A key value store's keys as people read, paste and export them, and AWS's
// quotas, which the release doesn't enforce (docs/consoles/cloudfrontkeyvaluestore.md),
// so code tested here would still fail on AWS. Plain functions, no React, so
// `just test-web` tests them under plain Node.

import type { KvsKey } from "../../api/cloudfront-functions/client.ts"

/** AWS's longest key, in bytes. */
export const maxKeyBytes = 512

/** AWS's longest value, in bytes. */
export const maxValueBytes = 1024

/** The most keys one UpdateKeys change may put and delete. */
export const maxKeysPerChange = 50

/** AWS's largest store, in bytes. */
export const maxStoreBytes = 5_000_000

/** How many bytes a string takes in UTF-8. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

/** Why a key can't be saved on AWS, or undefined when it can. */
export function keyProblem(key: string): string | undefined {
  if (key === "") return "Enter a key."
  if (byteLength(key) > maxKeyBytes) return `Keys are at most ${maxKeyBytes} bytes on AWS.`
  return undefined
}

/** Why a value can't be saved on AWS, or undefined when it can. */
export function valueProblem(value: string): string | undefined {
  if (byteLength(value) > maxValueBytes) return `Values are at most ${maxValueBytes} bytes on AWS.`
  return undefined
}

/** A value formatted when it's a JSON object or array, else undefined. */
export function formattedJson(value: string): string | undefined {
  const trimmed = value.trim()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return undefined
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return undefined
  }
}

/** Whether a key or its value contains the filter text, ignoring case. */
export function matchesFilter(entry: KvsKey, filter: string): boolean {
  const wanted = filter.trim().toLowerCase()
  if (wanted === "") return true
  return entry.key.toLowerCase().includes(wanted) || entry.value.toLowerCase().includes(wanted)
}

/** Pasted keys, or why they can't be read. */
export type ParsedKeys = { keys: KvsKey[]; problem?: string }

/** AWS's import format: {"data": [{"key": "…", "value": "…"}, …]}. */
function parseImportJson(text: string): ParsedKeys {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { keys: [], problem: 'Not valid JSON. Expected {"data": [{"key": …, "value": …}]}.' }
  }
  const data = (parsed as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) {
    return { keys: [], problem: 'Expected {"data": [{"key": …, "value": …}]}, as AWS imports.' }
  }
  const keys: KvsKey[] = []
  for (const [index, item] of data.entries()) {
    const key = (item as { key?: unknown } | null)?.key
    const value = (item as { value?: unknown } | null)?.value
    if (typeof key !== "string" || typeof value !== "string") {
      return { keys: [], problem: `Item ${index + 1} needs a string key and a string value.` }
    }
    keys.push({ key, value })
  }
  return { keys }
}

/** "key=value" lines; a line without "=" is a problem, and values keep their spaces. */
function parseLines(text: string): ParsedKeys {
  const keys: KvsKey[] = []
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim() === "") continue
    const equals = line.indexOf("=")
    if (equals <= 0) return { keys: [], problem: `Line ${index + 1} has no key=value.` }
    keys.push({ key: line.slice(0, equals).trim(), value: line.slice(equals + 1) })
  }
  return { keys }
}

/**
 * Keys pasted in AWS's import format or as key=value lines, checked against
 * AWS's quotas and for duplicates. A text starting with "{" is JSON.
 */
export function parseKeys(text: string): ParsedKeys {
  const parsed = text.trim().startsWith("{") ? parseImportJson(text) : parseLines(text)
  if (parsed.problem) return parsed
  const seen = new Set<string>()
  for (const entry of parsed.keys) {
    const problem = keyProblem(entry.key) ?? valueProblem(entry.value)
    if (problem) return { keys: [], problem: `${entry.key || "(empty key)"}: ${problem}` }
    if (seen.has(entry.key)) return { keys: [], problem: `${entry.key} is there twice.` }
    seen.add(entry.key)
  }
  return parsed
}

/** Every key in AWS's import format, for a file the CDK's ImportSource reads. */
export function exportKeys(keys: KvsKey[]): string {
  const data = keys.map((entry) => ({ key: entry.key, value: entry.value }))
  return `${JSON.stringify({ data }, null, 2)}\n`
}

/** The keys to delete so that only the imported ones are left. */
export function keysMissingFrom(current: KvsKey[], imported: KvsKey[]): string[] {
  const kept = new Set(imported.map((entry) => entry.key))
  return current.map((entry) => entry.key).filter((key) => !kept.has(key))
}

/** One UpdateKeys change: keys to put and keys to delete. */
export type KeysChange = { puts: KvsKey[]; deletes: string[] }

/** Puts and deletes split into changes of at most 50 keys each, deletes first. */
export function changesOf(puts: KvsKey[], deletes: string[]): KeysChange[] {
  const items = [
    ...deletes.map((key) => ({ kind: "delete" as const, key })),
    ...puts.map((entry) => ({ kind: "put" as const, entry })),
  ]
  const changes: KeysChange[] = []
  for (let start = 0; start < items.length; start += maxKeysPerChange) {
    const slice = items.slice(start, start + maxKeysPerChange)
    changes.push({
      puts: slice.flatMap((item) => (item.kind === "put" ? [item.entry] : [])),
      deletes: slice.flatMap((item) => (item.kind === "delete" ? [item.key] : [])),
    })
  }
  return changes
}

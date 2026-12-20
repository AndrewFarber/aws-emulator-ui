// Parameter values in the console: how one shows, the references and commands
// to copy, parameters pasted as JSON or .env lines, a path's parameters copied
// back out, and calls in SSM's batches. Plain functions, no React, so
// `just test-web` tests them under plain Node.

import type { ParameterTag, ParameterType, ReadParameter } from "../../api/ssm/client.ts"
import { runFolderEnv, shellQuote } from "../../lib/shell.ts"
import { baseName } from "./paths.ts"

/** How a value shows: formatted when it is a JSON object or array, else as written. */
export type ShownValue = { kind: "json" | "text"; text: string }

/** A value formatted as JSON when it is an object or array; any other value as written. */
export function showValue(value: string): ShownValue {
  const trimmed = value.trim()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return { kind: "text", text: value }
  try {
    return { kind: "json", text: JSON.stringify(JSON.parse(trimmed), null, 2) }
  } catch {
    return { kind: "text", text: value }
  }
}

/**
 * A CloudFormation dynamic reference to a parameter: {{resolve:ssm:name:3}},
 * or ssm-secure for a SecureString. version pins it; without one, the latest.
 */
export function resolveReference(name: string, type: ParameterType, version?: number): string {
  const kind = type === "SecureString" ? "ssm-secure" : "ssm"
  const pin = version === undefined ? "" : `:${version}`
  return `{{resolve:${kind}:${name}${pin}}}`
}

/** Where the CLI command reaches the instance: its run folder when known, else its endpoint. */
export type CliTarget = { endpoint: string; region?: string; runDir?: string }

/**
 * The AWS CLI command that reads a parameter from the instance; a SecureString
 * decrypted. With the run folder it uses the instance's own profile (endpoint,
 * region, CA and keys), as Secrets Manager's command does; an external
 * instance gets its endpoint and region instead.
 */
export function cliCommand(name: string, type: ParameterType, target: CliTarget): string {
  const command = ["aws", "ssm", "get-parameter", "--name", shellQuote(name)]
  if (type === "SecureString") command.push("--with-decryption")
  if (target.runDir) return [...runFolderEnv(target.runDir), ...command].join(" ")
  command.push("--endpoint-url", shellQuote(target.endpoint))
  if (target.region) command.push("--region", shellQuote(target.region))
  return command.join(" ")
}

/** One parameter to write, from pasted text. */
export type Pasted = { name: string; value: string }

/** What pasted text makes: the parameters to write, and why any line or key was left out. */
export type PasteResult = { parameters: Pasted[]; problems: string[] }

/** Pasted text is JSON when it starts with "{", else .env lines. */
export function pasteFormat(text: string): "json" | "env" {
  return text.trim().startsWith("{") ? "json" : "env"
}

/**
 * Parameters from pasted text, named under path. A JSON object gives one per
 * key, nested objects joining their keys with "/" ({"db": {"host": "x"}} is
 * db/host); a string stays as is, a number or boolean is written as text, an
 * array as JSON. .env lines give one per KEY=value line, skipping blank lines
 * and # comments, an optional "export " and quotes around the value.
 */
export function parsePasted(text: string, path: string): PasteResult {
  const result: PasteResult = { parameters: [], problems: [] }
  if (pasteFormat(text) === "json") {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (err) {
      result.problems.push(`Not valid JSON: ${err instanceof Error ? err.message : String(err)}`)
      return result
    }
    addJson(result, parsed as Record<string, unknown>, path)
  } else {
    addEnvLines(result, text, path)
  }
  return result
}

function addJson(result: PasteResult, object: Record<string, unknown>, prefix: string) {
  for (const [key, value] of Object.entries(object)) {
    const name = `${prefix}${key.replace(/^\/+|\/+$/g, "")}`
    if (key.replace(/\//g, "") === "") {
      result.problems.push(`A key under ${prefix} has no name.`)
    } else if (value === null) {
      result.problems.push(`${name} is null; a parameter needs a value.`)
    } else if (typeof value === "string") {
      addValue(result, name, value)
    } else if (typeof value === "number" || typeof value === "boolean") {
      addValue(result, name, String(value))
    } else if (Array.isArray(value)) {
      addValue(result, name, JSON.stringify(value))
    } else {
      addJson(result, value as Record<string, unknown>, `${name}/`)
    }
  }
}

function addEnvLines(result: PasteResult, text: string, path: string) {
  const lines = text.split(/\r?\n/)
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim().replace(/^export\s+/, "")
    if (line === "" || line.startsWith("#")) continue
    const equals = line.indexOf("=")
    const key = equals === -1 ? "" : line.slice(0, equals).trim()
    if (key === "") {
      result.problems.push(`Line ${index + 1} isn't KEY=value.`)
      continue
    }
    addValue(result, `${path}${key}`, unquote(line.slice(equals + 1).trim()))
  }
}

/** A value without the matching quotes around it, if it has them. */
function unquote(value: string): string {
  const quoted = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value)
  return quoted ? quoted[1] : value
}

/** Adds a parameter, unless its value is empty (SSM refuses one) or its name came before. */
function addValue(result: PasteResult, name: string, value: string) {
  if (value === "") {
    result.problems.push(`${name} is empty; a parameter needs a value.`)
  } else if (result.parameters.some((p) => p.name === name)) {
    result.problems.push(`${name} appears twice; only the first is written.`)
  } else {
    result.parameters.push({ name, value })
  }
}

/**
 * A path's parameters as a JSON object, keyed by their names under the path
 * ("db/host"), which Paste parameters reads back under the same path. A
 * SecureString read without decryption is left out.
 */
export function toJsonObject(parameters: ReadParameter[], path: string): string {
  const shown = parameters.filter((p) => !p.hidden)
  const object = Object.fromEntries(shown.map((p) => [baseName(p.name, path), p.value]))
  return JSON.stringify(object, null, 2)
}

/**
 * A path's parameters as .env lines: each name under the path in capitals,
 * with every character but letters and digits as "_" ("db/host" is DB_HOST).
 * A value with spaces, quotes, # or a line break is written in double quotes.
 * A SecureString read without decryption is left out.
 */
export function toEnvLines(parameters: ReadParameter[], path: string): string {
  return parameters
    .filter((p) => !p.hidden)
    .map((p) => `${envKey(baseName(p.name, path))}=${envValue(p.value)}`)
    .join("\n")
}

function envKey(relative: string): string {
  return relative.toUpperCase().replace(/[^A-Z0-9]/g, "_")
}

function envValue(value: string): string {
  return /[\s"'#\\]/.test(value) ? JSON.stringify(value) : value
}

/** GetParameters and DeleteParameters take at most this many names at once. */
export const nameBatch = 10

/** The items in batches of at most size. */
export function batches<T>(items: T[], size: number = nameBatch): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/**
 * What saving edited tags calls: the keys to remove (RemoveTagsFromResource),
 * and the tags that are new or changed (AddTagsToResource, which overwrites).
 */
export function tagChanges(
  saved: ParameterTag[],
  edited: ParameterTag[],
): { add: ParameterTag[]; remove: string[] } {
  const before = new Map(saved.map((t) => [t.key, t.value]))
  const after = new Map(edited.map((t) => [t.key.trim(), t.value]))
  const remove = [...before.keys()].filter((key) => !after.has(key))
  const add = [...after.entries()]
    .filter(([key, value]) => before.get(key) !== value)
    .map(([key, value]) => ({ key, value }))
  return { add, remove }
}

/** The key picker's choice for SSM's default key (alias/aws/ssm): no KeyId in the call. */
export const defaultKey = "default"

/** The key picker's choice for a parameter's KeyId: SSM's default key reads as the default. */
export function keyChoice(keyId: string): string {
  return keyId === "" || keyId === "alias/aws/ssm" ? defaultKey : keyId
}

/** The KeyId a key picker's choice sends: none for the default key. */
export function keyIdOf(choice: string): string | undefined {
  return choice === defaultKey ? undefined : choice
}

/** A count of parameters in words: "1 parameter", "3 parameters". */
export function parameterCount(count: number): string {
  return `${count} ${count === 1 ? "parameter" : "parameters"}`
}

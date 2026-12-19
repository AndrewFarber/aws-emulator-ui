// A message to publish as the form holds it: typed attributes checked as SNS
// checks them, and a message per protocol. Plain functions, no React, so
// `just test-web` tests them under plain Node.

import type { PublishedAttribute } from "./filter-policy.ts"

/** The data types a message attribute may have. */
export const attributeTypes = ["String", "Number", "String.Array", "Binary"] as const

export type AttributeType = (typeof attributeTypes)[number]

/** One message attribute, as a row of the form. */
export type AttributeRow = { name: string; type: AttributeType; value: string }

/** Why an attribute can't be sent, or undefined when it can. */
export function attributeProblem(row: AttributeRow): string | undefined {
  const name = row.name.trim()
  if (name === "") return undefined // rows without a name are left out
  if (row.value === "") return `${name} needs a value.`
  if (row.type === "Number" && !Number.isFinite(Number(row.value))) {
    return `${name} isn't a number.`
  }
  if (row.type === "String.Array") {
    try {
      if (!Array.isArray(JSON.parse(row.value))) throw new Error()
    } catch {
      return `${name} needs a JSON array, as ["a", "b"].`
    }
  }
  if (row.type === "Binary" && !/^[A-Za-z0-9+/]*={0,2}$/.test(row.value.trim())) {
    return `${name} needs base64.`
  }
  return undefined
}

/** The named rows as the attributes a filter policy reads. */
export function publishedAttributes(rows: AttributeRow[]): Record<string, PublishedAttribute> {
  const named = rows.filter((row) => row.name.trim() !== "")
  return Object.fromEntries(
    named.map((row) => [row.name.trim(), { type: row.type, value: row.value }]),
  )
}

/** Why a message per protocol (MessageStructure json) can't be sent, or undefined. */
export function perProtocolProblem(body: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return "A message per protocol is a JSON object."
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return "A message per protocol is a JSON object."
  }
  if (typeof (parsed as Record<string, unknown>).default !== "string") {
    return 'It needs a "default" message, as SNS requires.'
  }
  return undefined
}

/** The message a protocol gets: its own key when the body is per protocol, else the body. */
export function messageFor(body: string, perProtocol: boolean, protocol: string): string {
  if (!perProtocol) return body
  const parsed = JSON.parse(body) as Record<string, unknown>
  const own = parsed[protocol]
  return typeof own === "string" ? own : String(parsed.default)
}

/** The body formatted when it's JSON, else undefined. */
export function formattedBody(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body)
    if (typeof parsed !== "object" || parsed === null) return undefined
    return JSON.stringify(parsed, null, 2)
  } catch {
    return undefined
  }
}

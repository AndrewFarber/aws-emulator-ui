// A subscription's settings as the console edits them: its filter policy and
// what it reads, and its dead-letter queue. Plain functions, no React, so
// `just test-web` tests them under plain Node.

/** What a filter policy reads, by FilterPolicyScope. */
export const filterScopes = [
  { value: "MessageAttributes", label: "attributes" },
  { value: "MessageBody", label: "body (JSON)" },
] as const

/**
 * Why a filter policy can't be saved, or undefined when it can (or is empty,
 * which removes it). SNS wants a JSON object whose values are lists of
 * conditions, or objects of them for nested body keys.
 */
export function filterPolicyProblem(text: string): string | undefined {
  if (text.trim() === "") return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return "Not valid JSON."
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return "A filter policy is a JSON object."
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "object" || value === null) {
      return `"${key}" needs a list of values, as ["${String(value)}"].`
    }
  }
  return undefined
}

/** A filter policy formatted for reading, or the text as it is when it isn't JSON. */
export function formattedPolicy(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** A subscription's RedrivePolicy sending to a queue; empty removes it. */
export function redrivePolicy(deadLetterArn: string | undefined): string {
  return deadLetterArn ? JSON.stringify({ deadLetterTargetArn: deadLetterArn }) : ""
}

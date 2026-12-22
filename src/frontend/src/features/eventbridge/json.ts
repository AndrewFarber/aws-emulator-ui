/**
 * Why a text isn't a JSON object, or undefined when it is. Event patterns and
 * an event's detail must both be JSON objects.
 */
export function jsonObjectError(text: string): string | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (err) {
    return `Not valid JSON: ${err instanceof Error ? err.message : String(err)}`
  }
  const isObject = typeof value === "object" && value !== null && !Array.isArray(value)
  return isObject ? undefined : "Must be a JSON object, in braces"
}

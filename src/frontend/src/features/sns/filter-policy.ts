// Whether a subscription's filter policy lets a published message through, as
// SNS decides it (the release applies filter policies; docs/consoles/sns.md),
// so the console can say where a message went. AWS's operators are covered;
// one it doesn't know answers "unknown" rather than a guess. Plain functions,
// no React, so `just test-frontend` tests them under plain Node.

/** A message attribute as Publish sends it, and as a filter policy reads it. */
export type PublishedAttribute = {
  type: "String" | "Number" | "String.Array" | "Binary"
  value: string
}

/** What a filter policy decides about one message. */
export type FilterOutcome =
  | { kind: "match" }
  | { kind: "no-match"; reason: string }
  | { kind: "unknown"; reason: string }

/** A value a condition is tested against: a string, a number, a boolean, or null. */
type Leaf = string | number | boolean | null

class UnknownOperator extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The numeric operators "numeric" takes, in pairs: [">", 0, "<=", 5]. */
function numericMatches(spec: unknown, value: Leaf): boolean {
  if (typeof value !== "number" || !Array.isArray(spec)) return false
  for (let i = 0; i + 1 < spec.length; i += 2) {
    const op = spec[i]
    const bound = Number(spec[i + 1])
    const ok =
      (op === "=" && value === bound) ||
      (op === "<" && value < bound) ||
      (op === "<=" && value <= bound) ||
      (op === ">" && value > bound) ||
      (op === ">=" && value >= bound)
    if (!ok) return false
  }
  return true
}

/** Whether one condition of a policy's list matches one value. */
function conditionMatches(condition: unknown, value: Leaf): boolean {
  if (!isObject(condition)) {
    // A literal: a string matches exactly, a number numerically, as do true, false and null.
    if (typeof condition === "number") return typeof value === "number" && value === condition
    return condition === value
  }
  const [operator, spec] = Object.entries(condition)[0] ?? []
  switch (operator) {
    case "prefix":
      return typeof value === "string" && typeof spec === "string" && value.startsWith(spec)
    case "suffix":
      return typeof value === "string" && typeof spec === "string" && value.endsWith(spec)
    case "equals-ignore-case":
      return (
        typeof value === "string" &&
        typeof spec === "string" &&
        value.toLowerCase() === spec.toLowerCase()
      )
    case "numeric":
      return numericMatches(spec, value)
    case "anything-but": {
      if (isObject(spec)) {
        if (typeof spec.prefix === "string") {
          return typeof value === "string" && !value.startsWith(spec.prefix)
        }
        throw new UnknownOperator(`anything-but ${Object.keys(spec)[0]}`)
      }
      const excluded = Array.isArray(spec) ? spec : [spec]
      return !excluded.some((item) => conditionMatches(item, value))
    }
    case "exists":
      // Handled where the key is looked up: here the key is there.
      return spec === true
    default:
      throw new UnknownOperator(String(operator))
  }
}

/** Whether a key's conditions match the values found for it (any value, any condition). */
function keyMatches(conditions: unknown, values: Leaf[] | undefined): boolean {
  const list = Array.isArray(conditions) ? conditions : [conditions]
  if (values === undefined) {
    // A missing key matches only {"exists": false}.
    return list.some((c) => isObject(c) && c.exists === false)
  }
  return list.some((c) => values.some((v) => conditionMatches(c, v)))
}

/** The leaf values an attribute stands for: a number, a string, or an array's items. */
function attributeValues(attribute: PublishedAttribute): Leaf[] | undefined {
  if (attribute.type === "Number") return [Number(attribute.value)]
  if (attribute.type === "String.Array") {
    try {
      const items: unknown = JSON.parse(attribute.value)
      if (Array.isArray(items)) return items as Leaf[]
    } catch {
      return [attribute.value]
    }
  }
  // Binary attributes aren't matched by filter policies.
  if (attribute.type === "Binary") return undefined
  return [attribute.value]
}

/** The leaf values at a body's key: an array's items, or the value itself. */
function bodyValues(value: unknown): Leaf[] | undefined {
  if (value === undefined) return undefined
  if (Array.isArray(value)) return value as Leaf[]
  if (isObject(value)) return undefined
  return [value as Leaf]
}

/** Every key of a policy matches (AND); "$or" takes any of its sub-policies. */
function policyMatches(
  policy: Record<string, unknown>,
  lookUp: (path: string[]) => Leaf[] | undefined,
  path: string[],
  nested: (path: string[]) => boolean,
): string | undefined {
  for (const [key, conditions] of Object.entries(policy)) {
    if (key === "$or") {
      const options = Array.isArray(conditions) ? conditions : []
      const any = options.some(
        (option) => isObject(option) && policyMatches(option, lookUp, path, nested) === undefined,
      )
      if (!any) return "none of its $or options matches"
      continue
    }
    const keyPath = [...path, key]
    if (isObject(conditions)) {
      // A nested object: the body's nested keys.
      if (!nested(keyPath)) return `${keyPath.join(".")} isn't in the message`
      const failed = policyMatches(conditions, lookUp, keyPath, nested)
      if (failed) return failed
      continue
    }
    if (!keyMatches(conditions, lookUp(keyPath))) {
      return `${keyPath.join(".")} doesn't match ${JSON.stringify(conditions)}`
    }
  }
  return undefined
}

/**
 * Whether a filter policy (its JSON) lets a message through, on its message
 * attributes (scope MessageAttributes) or its body as JSON (scope MessageBody).
 * No policy lets everything through.
 */
export function filterOutcome(
  policyText: string | undefined,
  scope: string | undefined,
  message: { body: string; attributes: Record<string, PublishedAttribute> },
): FilterOutcome {
  if (!policyText || policyText.trim() === "") return { kind: "match" }
  let policy: unknown
  try {
    policy = JSON.parse(policyText)
  } catch {
    return { kind: "unknown", reason: "its filter policy isn't JSON" }
  }
  if (!isObject(policy)) return { kind: "unknown", reason: "its filter policy isn't an object" }
  let lookUp: (path: string[]) => Leaf[] | undefined
  let nested: (path: string[]) => boolean
  if (scope === "MessageBody") {
    let body: unknown
    try {
      body = JSON.parse(message.body)
    } catch {
      return { kind: "no-match", reason: "the message body isn't JSON" }
    }
    const at = (path: string[]) =>
      path.reduce<unknown>((value, key) => (isObject(value) ? value[key] : undefined), body)
    lookUp = (path) => bodyValues(at(path))
    nested = (path) => isObject(at(path))
  } else {
    lookUp = (path) => {
      const attribute = message.attributes[path.join(".")]
      return attribute ? attributeValues(attribute) : undefined
    }
    nested = () => false
  }
  try {
    const failed = policyMatches(policy, lookUp, [], nested)
    return failed ? { kind: "no-match", reason: failed } : { kind: "match" }
  } catch (err) {
    if (err instanceof UnknownOperator) {
      return { kind: "unknown", reason: `the console doesn't evaluate "${err.message}"` }
    }
    throw err
  }
}

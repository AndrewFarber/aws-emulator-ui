// A user's or role's effective permissions: every statement of every policy
// that applies to it (inline, attached managed, and for a user its groups'),
// each saying which policy it comes from. Plain functions, no React, so
// `just test-web` tests them under plain Node.

/** Where a policy comes from, as the page names it. */
export type PolicySource = {
  kind: "inline" | "managed"
  policy: string
  /** The group it comes through, for a user's group policies. */
  group?: string
  /** A managed policy's ARN, to link to it. */
  arn?: string
}

/** A policy's document and where it comes from. */
export type SourcedPolicy = { source: PolicySource; document: string }

/** One statement, flattened for a table. */
export type EffectiveStatement = {
  source: PolicySource
  sid?: string
  effect: "Allow" | "Deny"
  /** Action, or NotAction (every action but these) when notActions is set. */
  actions: string[]
  notActions: boolean
  resources: string[]
  notResources: boolean
  /** The Condition block as JSON, when there is one. */
  condition?: string
}

/** A string or a list of strings as a list; anything else as none. */
function asList(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string")
  return []
}

/** Every statement of one document; a document that isn't JSON gives none. */
export function statementsOf(policy: SourcedPolicy): EffectiveStatement[] {
  let parsed: { Statement?: unknown }
  try {
    parsed = JSON.parse(policy.document) as { Statement?: unknown }
  } catch {
    return []
  }
  const raw = Array.isArray(parsed.Statement) ? parsed.Statement : [parsed.Statement]
  const statements: EffectiveStatement[] = []
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue
    const s = item as Record<string, unknown>
    const notActions = s.NotAction !== undefined
    const notResources = s.NotResource !== undefined
    statements.push({
      source: policy.source,
      sid: typeof s.Sid === "string" && s.Sid !== "" ? s.Sid : undefined,
      effect: s.Effect === "Deny" ? "Deny" : "Allow",
      actions: asList(notActions ? s.NotAction : s.Action),
      notActions,
      resources: asList(notResources ? s.NotResource : s.Resource),
      notResources,
      condition: s.Condition === undefined ? undefined : JSON.stringify(s.Condition),
    })
  }
  return statements
}

/** Every statement of every policy, denies first (they win), then in the policies' order. */
export function effectiveStatements(policies: SourcedPolicy[]): EffectiveStatement[] {
  const all = policies.flatMap(statementsOf)
  return [...all.filter((s) => s.effect === "Deny"), ...all.filter((s) => s.effect === "Allow")]
}

/** A source in words: "inline", "managed", "group developers, inline". */
export function sourceLabel(source: PolicySource): string {
  return source.group ? `group ${source.group}, ${source.kind}` : source.kind
}

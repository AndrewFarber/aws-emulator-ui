// A user's or role's effective permissions: every statement of every policy
// that applies to it (inline, attached managed, and for a user its groups'),
// each saying which policy it comes from. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import { parseStatements, stringList } from "./policies.ts"

/** Where a policy comes from, as the page names it. */
export type PolicySource = {
  kind: "inline" | "managed"
  policy: string
  /** The group it comes through, for a user's group policies. */
  group?: string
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

/** Every statement of one document; a document that isn't JSON gives none. */
export function statementsOf(policy: SourcedPolicy): EffectiveStatement[] {
  return parseStatements(policy.document).map((s) => {
    const notActions = s.NotAction !== undefined
    const notResources = s.NotResource !== undefined
    return {
      source: policy.source,
      sid: typeof s.Sid === "string" && s.Sid !== "" ? s.Sid : undefined,
      effect: s.Effect === "Deny" ? "Deny" : "Allow",
      actions: stringList(notActions ? s.NotAction : s.Action),
      notActions,
      resources: stringList(notResources ? s.NotResource : s.Resource),
      notResources,
      condition: s.Condition === undefined ? undefined : JSON.stringify(s.Condition),
    }
  })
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

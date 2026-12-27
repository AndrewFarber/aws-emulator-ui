// A web ACL's rules as the rules table switches and orders them: a rule's
// action (or a group rule's override) changed in place, and a rule moved with
// every priority renumbered. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A rule as WAF returns it. */
type RuleJson = Record<string, unknown>

/** The actions a plain rule can take on a request it matches. */
export const ruleActions = ["Allow", "Block", "Count"] as const

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
}

/** Whether a rule runs a rule group (managed or the account's): its action is an override. */
export function isGroupRule(rule: RuleJson): boolean {
  return rule.OverrideAction !== undefined
}

/** The actions a rule's switch offers: a group rule counts or keeps its rules' own actions. */
export function switchActions(rule: RuleJson): string[] {
  return isGroupRule(rule) ? ["Rule group's own", "Count"] : [...ruleActions]
}

/** The switch's value for a rule now. */
export function switchValue(rule: RuleJson): string {
  if (isGroupRule(rule)) {
    return "Count" in asObject(rule.OverrideAction) ? "Count" : "Rule group's own"
  }
  return Object.keys(asObject(rule.Action))[0] ?? "Block"
}

/**
 * A rule with another action: Allow, Block or Count for a plain rule; Count
 * or the group's own (None) as a group rule's override. The rest stays.
 */
export function withAction(rule: RuleJson, action: string): RuleJson {
  if (isGroupRule(rule)) {
    return { ...rule, OverrideAction: action === "Count" ? { Count: {} } : { None: {} } }
  }
  return { ...rule, Action: { [action]: {} } }
}

/**
 * The rules with one moved up (-1) or down (+1) in the order they run, every
 * priority renumbered from 0 so the order is exactly the list's.
 */
export function moved(rules: RuleJson[], name: string, delta: -1 | 1): RuleJson[] {
  const ordered = [...rules].sort((a, b) => Number(a.Priority) - Number(b.Priority))
  const from = ordered.findIndex((r) => r.Name === name)
  const to = from + delta
  if (from < 0 || to < 0 || to >= ordered.length) return ordered
  const [rule] = ordered.splice(from, 1)
  ordered.splice(to, 0, rule)
  return ordered.map((r, priority) => ({ ...r, Priority: priority }))
}

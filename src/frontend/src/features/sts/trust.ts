// Who a role's trust policy lets assume it, read before AssumeRole is called,
// so the role picker can say why a role can't be picked. Plain functions, no
// React, so `just test-web` tests them under plain Node.

/** What a trust policy says about assuming its role with AssumeRole. */
export type Trust = {
  /** Whether the caller may call AssumeRole on it, as far as the policy alone says. */
  assumable: boolean
  /** Who the policy lets in: "this account", a principal's ARN, a service, a federated provider. */
  principals: string[]
  /** The external ID a statement requires (sts:ExternalId), if any. */
  externalId?: string
}

type Statement = {
  Effect?: unknown
  Action?: unknown
  Principal?: unknown
  Condition?: unknown
}

/** A value that may be one string or a list of them, as a list. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string")
  return []
}

/** Whether a statement's actions include AssumeRole. */
function allowsAssumeRole(statement: Statement): boolean {
  const actions = strings(statement.Action)
  return actions.some((action) => ["sts:AssumeRole", "sts:*", "*"].includes(action))
}

/** The external ID a statement's condition requires, if it names one. */
function externalIdOf(statement: Statement): string | undefined {
  const condition = statement.Condition
  if (typeof condition !== "object" || condition === null) return undefined
  for (const test of Object.values(condition)) {
    if (typeof test !== "object" || test === null) continue
    const value = (test as Record<string, unknown>)["sts:ExternalId"]
    const [first] = strings(value)
    if (first !== undefined) return first
  }
  return undefined
}

/** Whether an AWS principal names the caller: anyone, its account, or the caller's own ARN. */
function namesCaller(principal: string, account: string, callerArn: string): boolean {
  return (
    principal === "*" ||
    principal === account ||
    principal === `arn:aws:iam::${account}:root` ||
    principal === callerArn
  )
}

/** How the picker names an AWS principal: "this account" for the account itself. */
function principalLabel(principal: string, account: string): string {
  if (principal === account || principal === `arn:aws:iam::${account}:root`) return "this account"
  if (principal === "*") return "anyone"
  return principal
}

/** The statements of a trust policy, or none when it isn't one. */
function statementsOf(document: string): Statement[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(document)
  } catch {
    return []
  }
  if (typeof parsed !== "object" || parsed === null) return []
  const statement = (parsed as { Statement?: unknown }).Statement
  if (Array.isArray(statement)) return statement as Statement[]
  if (typeof statement === "object" && statement !== null) return [statement as Statement]
  return []
}

/**
 * What a role's trust policy (as JSON, decoded) says about the caller assuming
 * it. Only Allow statements for AssumeRole count; other conditions than the
 * external ID aren't evaluated, so the emulator still has the last word.
 */
export function trustOf(document: string, account: string, callerArn: string): Trust {
  const principals: string[] = []
  let assumable = false
  let externalId: string | undefined
  for (const statement of statementsOf(document)) {
    if (statement.Effect !== "Allow" || !allowsAssumeRole(statement)) continue
    const principal = statement.Principal
    const aws =
      principal === "*" ? ["*"] : strings((principal as { AWS?: unknown } | undefined)?.AWS)
    const services = strings((principal as { Service?: unknown } | undefined)?.Service)
    const federated = strings((principal as { Federated?: unknown } | undefined)?.Federated)
    principals.push(...aws.map((p) => principalLabel(p, account)), ...services, ...federated)
    if (aws.some((p) => namesCaller(p, account, callerArn))) {
      assumable = true
      externalId ??= externalIdOf(statement)
    }
  }
  return { assumable, principals: [...new Set(principals)], externalId }
}

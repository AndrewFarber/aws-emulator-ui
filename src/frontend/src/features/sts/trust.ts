// Who a role's trust policy lets assume it, read before AssumeRole is called,
// so the role picker can say why a role can't be picked. Plain functions, no
// React, so `just test-frontend` tests them under plain Node.

import { type PolicyStatement, parseStatements, stringList } from "../../api/iam/policies.ts"

/** What a trust policy says about assuming its role with AssumeRole. */
export type Trust = {
  /** Whether the caller may call AssumeRole on it, as far as the policy alone says. */
  assumable: boolean
  /** Who the policy lets in: "this account", a principal's ARN, a service, a federated provider. */
  principals: string[]
  /** The external ID a statement requires (sts:ExternalId), if any. */
  externalId?: string
}

/** Whether a statement's actions include AssumeRole. */
function allowsAssumeRole(statement: PolicyStatement): boolean {
  const actions = stringList(statement.Action)
  return actions.some((action) => ["sts:AssumeRole", "sts:*", "*"].includes(action))
}

/** The external ID a statement's condition requires, if it names one. */
function externalIdOf(statement: PolicyStatement): string | undefined {
  const condition = statement.Condition
  if (typeof condition !== "object" || condition === null) return undefined
  for (const test of Object.values(condition)) {
    if (typeof test !== "object" || test === null) continue
    const value = (test as Record<string, unknown>)["sts:ExternalId"]
    const [first] = stringList(value)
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

/**
 * What a role's trust policy (as JSON, decoded) says about the caller assuming
 * it. Only Allow statements for AssumeRole count; other conditions than the
 * external ID aren't evaluated, so the emulator still has the last word.
 */
export function trustOf(document: string, account: string, callerArn: string): Trust {
  const principals: string[] = []
  let assumable = false
  let externalId: string | undefined
  for (const statement of parseStatements(document)) {
    if (statement.Effect !== "Allow" || !allowsAssumeRole(statement)) continue
    const principal = statement.Principal
    const aws =
      principal === "*" ? ["*"] : stringList((principal as { AWS?: unknown } | undefined)?.AWS)
    const services = stringList((principal as { Service?: unknown } | undefined)?.Service)
    const federated = stringList((principal as { Federated?: unknown } | undefined)?.Federated)
    principals.push(...aws.map((p) => principalLabel(p, account)), ...services, ...federated)
    if (aws.some((p) => namesCaller(p, account, callerArn))) {
      assumable = true
      externalId ??= externalIdOf(statement)
    }
  }
  return { assumable, principals: [...new Set(principals)], externalId }
}

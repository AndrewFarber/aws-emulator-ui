// Policy documents: starters people can edit, trust policies for a service or
// the account, a check before sending one, and statements added once to a
// resource's policy. Plain functions, no React, so `just test-frontend` tests them.

import { errorMessage } from "../../lib/format.ts"

/** A policy document, parsed from the JSON a service keeps it in. */
export type PolicyDocument = { Version?: string; Statement?: PolicyStatement | PolicyStatement[] }
export type PolicyStatement = { Sid?: string } & Record<string, unknown>

/** The policy language version every document here uses. */
const policyVersion = "2012-10-17"

/** A document as the editor shows it: indented JSON. */
function pretty(document: object): string {
  return JSON.stringify(document, null, 2)
}

/** A starter permissions policy: read objects from any S3 bucket. */
export const starterPolicy = pretty({
  Version: policyVersion,
  Statement: [{ Effect: "Allow", Action: ["s3:GetObject"], Resource: "*" }],
})

/** The AWS services a role's trust policy can name, for the "AWS service" preset. */
export const trustedServices = [
  "lambda.amazonaws.com",
  "ecs-tasks.amazonaws.com",
  "events.amazonaws.com",
] as const

export type TrustedService = (typeof trustedServices)[number]

/** A trust policy that lets an AWS service assume the role. */
export function serviceTrustPolicy(service: string): string {
  return pretty({
    Version: policyVersion,
    Statement: [{ Effect: "Allow", Principal: { Service: service }, Action: "sts:AssumeRole" }],
  })
}

/** A permissions policy that allows every action on every resource: for roles the consoles make. */
export const anyActionPolicy = pretty({
  Version: policyVersion,
  Statement: [{ Effect: "Allow", Action: "*", Resource: "*" }],
})

/** A trust policy that lets any principal in the account assume the role. */
export function accountTrustPolicy(account: string): string {
  return pretty({
    Version: policyVersion,
    Statement: [
      {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${account}:root` },
        Action: "sts:AssumeRole",
      },
    ],
  })
}

/** Why a policy document can't be sent yet, or undefined when it looks right. */
export function policyDocumentProblem(text: string): string | undefined {
  if (text.trim() === "") return "Enter a policy document."
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return `Not valid JSON: ${errorMessage(err)}`
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return "A policy document is one JSON object."
  }
  if (!("Statement" in parsed)) return "A policy document needs a Statement."
  return undefined
}

/** A value as JSON with its objects' keys sorted, so equal statements compare equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`
  }
  return JSON.stringify(value)
}

/** A statement without its Sid, to compare by what it allows. */
function withoutSid(statement: PolicyStatement): string {
  const { Sid: _, ...rest } = statement
  return canonical(rest)
}

/**
 * A resource policy (as the JSON its service keeps, or none yet) with
 * statements added, as the AWS console adds them when one service is let into
 * another. A statement already there, by its Sid or alike apart from its Sid,
 * isn't added again, and the policy's other statements are kept. Undefined
 * when there's nothing to add.
 */
export function withStatements(
  current: string | undefined,
  statements: PolicyStatement[],
): string | undefined {
  const policy: PolicyDocument = current ? JSON.parse(current) : { Version: policyVersion }
  const existing = [policy.Statement ?? []].flat()
  const present = (s: PolicyStatement) =>
    existing.some(
      (e) => (s.Sid !== undefined && e.Sid === s.Sid) || withoutSid(e) === withoutSid(s),
    )
  const missing = statements.filter((s) => !present(s))
  if (missing.length === 0) return undefined
  return JSON.stringify({ ...policy, Statement: [...existing, ...missing] })
}

/** One string or a list of them, as a list, as policies write Action, Resource and principals. */
export function stringList(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string")
  return []
}

/** A policy document's statements, one or a list; none when it isn't JSON or has none. */
export function parseStatements(document: string | undefined): PolicyStatement[] {
  if (!document) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(document)
  } catch {
    return []
  }
  const statement = (parsed as PolicyDocument | null)?.Statement
  if (statement === undefined) return []
  return [statement]
    .flat()
    .filter((s): s is PolicyStatement => typeof s === "object" && s !== null && !Array.isArray(s))
}

/** Whether a trust policy (JSON) lets an AWS service (its principal) assume the role. */
export function trustsService(trustPolicy: string, principal: string): boolean {
  return parseStatements(trustPolicy).some((s) => {
    const service = (s.Principal as { Service?: unknown } | undefined)?.Service
    const actions = stringList(s.Action)
    return (
      s.Effect === "Allow" &&
      stringList(service).includes(principal) &&
      actions.some((a) => a === "sts:AssumeRole" || a === "sts:*" || a === "*")
    )
  })
}

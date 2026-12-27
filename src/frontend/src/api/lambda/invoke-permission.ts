// Whether a function lets an API invoke it: the instance enforces the
// function's resource policy, so an API whose function has no statement for
// API Gateway answers 500 (the probe). Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import { parseStatements, stringList } from "../iam/policies.ts"

/**
 * The function's ARN in an integration's URI: the ARN itself, or inside API
 * Gateway's form, arn:aws:apigateway:<region>:lambda:path/…/functions/<arn>/invocations.
 */
export function functionArnOf(uri: string): string | undefined {
  const match = uri.match(/arn:aws:lambda:[^:/]+:\d+:function:[^:/]+(?::[^/]+)?/)
  return match?.[0]
}

/** The SourceArn a statement's condition names, under any operator (ArnLike, ArnEquals, StringLike…). */
function sourceArns(condition: unknown): string[] {
  if (typeof condition !== "object" || condition === null) return []
  const arns: string[] = []
  for (const block of Object.values(condition as Record<string, unknown>)) {
    if (typeof block !== "object" || block === null) continue
    for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
      if (key.toLowerCase() === "aws:sourcearn") arns.push(...stringList(value))
    }
  }
  return arns
}

/**
 * Whether the function's resource policy (GetPolicy's JSON) has an Allow for
 * apigateway.amazonaws.com to invoke it from this API: no SourceArn, or one
 * whose fixed part before any wildcard could name one of the API's routes.
 */
export function allowsApi(policy: string, functionArn: string, apiId: string): boolean {
  const [, , , region, account] = functionArn.split(":")
  const apiArn = `arn:aws:execute-api:${region}:${account}:${apiId}/`
  return parseStatements(policy).some((s) => {
    if (s.Effect !== "Allow") return false
    const principal = s.Principal as { Service?: unknown } | string | undefined
    const services = typeof principal === "string" ? [principal] : stringList(principal?.Service)
    if (!services.some((p) => p === "apigateway.amazonaws.com" || p === "*")) return false
    const actions = stringList(s.Action)
    if (!actions.some((a) => a === "lambda:InvokeFunction" || a === "lambda:*" || a === "*")) {
      return false
    }
    const arns = sourceArns(s.Condition)
    if (arns.length === 0) return true
    return arns.some((pattern) => {
      const fixed = pattern.split(/[*?]/)[0] ?? ""
      return apiArn.startsWith(fixed) || fixed.startsWith(apiArn)
    })
  })
}

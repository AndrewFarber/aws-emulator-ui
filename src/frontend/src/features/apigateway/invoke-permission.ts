// Whether a function lets an API invoke it: the instance enforces the
// function's resource policy, so an API whose function has no statement for
// API Gateway answers 500 (the probe). Plain functions, no React, so
// `just test-web` tests them under plain Node.

/**
 * The function's ARN in an integration's URI: the ARN itself, or inside API
 * Gateway's form, arn:aws:apigateway:<region>:lambda:path/…/functions/<arn>/invocations.
 */
export function functionArnOf(uri: string): string | undefined {
  const match = uri.match(/arn:aws:lambda:[^:/]+:\d+:function:[^:/]+(?::[^/]+)?/)
  return match?.[0]
}

/** A function's name, from its ARN. */
export function functionNameOf(functionArn: string): string {
  return functionArn.split(":")[6] ?? functionArn
}

/** A string or a list of strings as a list. */
function asList(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string")
  return []
}

/** The SourceArn a statement's condition names, under any operator (ArnLike, ArnEquals, StringLike…). */
function sourceArns(condition: unknown): string[] {
  if (typeof condition !== "object" || condition === null) return []
  const arns: string[] = []
  for (const block of Object.values(condition as Record<string, unknown>)) {
    if (typeof block !== "object" || block === null) continue
    for (const [key, value] of Object.entries(block as Record<string, unknown>)) {
      if (key.toLowerCase() === "aws:sourcearn") arns.push(...asList(value))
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
  let parsed: { Statement?: unknown }
  try {
    parsed = JSON.parse(policy) as { Statement?: unknown }
  } catch {
    return false
  }
  const [, , , region, account] = functionArn.split(":")
  const apiArn = `arn:aws:execute-api:${region}:${account}:${apiId}/`
  const statements = Array.isArray(parsed.Statement) ? parsed.Statement : [parsed.Statement]
  return statements.some((item) => {
    if (typeof item !== "object" || item === null) return false
    const s = item as Record<string, unknown>
    if (s.Effect !== "Allow") return false
    const principal = s.Principal as { Service?: unknown } | string | undefined
    const services = typeof principal === "string" ? [principal] : asList(principal?.Service)
    if (!services.some((p) => p === "apigateway.amazonaws.com" || p === "*")) return false
    const actions = asList(s.Action)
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

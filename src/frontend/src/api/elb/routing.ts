// Which of a listener's rules a request matches, as an Application Load
// Balancer decides: rules in priority order, every condition of a rule must
// match, any of a condition's values will do, the default rule last. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import type { ElasticLoadBalancingV2, Jsonified } from "../sdk"

export type RuleCondition = Jsonified<ElasticLoadBalancingV2.RuleCondition>

/** A request to try against a listener's rules. */
export type TestRequest = {
  method: string
  /** The Host header, without a port. */
  host: string
  /** The path, without the query string. */
  path: string
  /** The query string, without its question mark: a=1&b=2. */
  query: string
  headers: Record<string, string>
  sourceIp: string
}

/** A pattern with ALB's wildcards (* any characters, ? one) as a regular expression. */
function wildcard(pattern: string, ignoreCase: boolean): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("*", ".*")
    .replaceAll("?", ".")
  return new RegExp(`^${escaped}$`, ignoreCase ? "i" : "")
}

/** Whether an IPv4 address is in a CIDR block. */
export function inCidr(ip: string, cidr: string): boolean {
  const [base, bits = "32"] = cidr.split("/")
  const toNumber = (a: string) => {
    const parts = a.split(".").map(Number)
    if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255))
      return undefined
    return parts.reduce((n, p) => n * 256 + p, 0)
  }
  const address = toNumber(ip)
  const network = toNumber(base)
  const size = Number(bits)
  if (address === undefined || network === undefined || !(size >= 0 && size <= 32)) return false
  const block = 2 ** (32 - size)
  return Math.floor(address / block) === Math.floor(network / block)
}

/** A query string's pairs, decoded. */
function queryPairs(query: string): { key: string; value: string }[] {
  if (query === "") return []
  return query.split("&").map((pair) => {
    const eq = pair.indexOf("=")
    const decode = (s: string) => {
      try {
        return decodeURIComponent(s.replaceAll("+", " "))
      } catch {
        return s
      }
    }
    return eq < 0
      ? { key: decode(pair), value: "" }
      : { key: decode(pair.slice(0, eq)), value: decode(pair.slice(eq + 1)) }
  })
}

/** A condition's values, from its config or the older Values member. */
function values(c: RuleCondition, config: { Values?: string[] } | undefined): string[] {
  return config?.Values ?? c.Values ?? []
}

/** Whether a request meets one condition. */
export function conditionMatches(c: RuleCondition, r: TestRequest): boolean {
  switch (c.Field) {
    case "path-pattern":
      return values(c, c.PathPatternConfig).some((p) => wildcard(p, false).test(r.path))
    case "host-header":
      return values(c, c.HostHeaderConfig).some((p) => wildcard(p, true).test(r.host))
    case "http-header": {
      const name = c.HttpHeaderConfig?.HttpHeaderName ?? ""
      const header = Object.entries(r.headers).find(([k]) => k.toLowerCase() === name.toLowerCase())
      return (
        header !== undefined &&
        (c.HttpHeaderConfig?.Values ?? []).some((p) => wildcard(p, true).test(header[1]))
      )
    }
    case "http-request-method":
      return (c.HttpRequestMethodConfig?.Values ?? []).includes(r.method)
    case "query-string": {
      const pairs = queryPairs(r.query)
      return (c.QueryStringConfig?.Values ?? []).some((want) =>
        pairs.some(
          (p) =>
            (want.Key === undefined || wildcard(want.Key, true).test(p.key)) &&
            wildcard(want.Value ?? "", true).test(p.value),
        ),
      )
    }
    case "source-ip":
      return (c.SourceIpConfig?.Values ?? []).some((cidr) => inCidr(r.sourceIp, cidr))
    default:
      return false
  }
}

/** A condition in words: "path is /api/* or /v1/*". */
export function conditionLabel(c: RuleCondition): string {
  const or = (vs: string[]) => vs.join(" or ")
  switch (c.Field) {
    case "path-pattern":
      return `path is ${or(values(c, c.PathPatternConfig))}`
    case "host-header":
      return `host is ${or(values(c, c.HostHeaderConfig))}`
    case "http-header":
      return `header ${c.HttpHeaderConfig?.HttpHeaderName ?? ""} is ${or(c.HttpHeaderConfig?.Values ?? [])}`
    case "http-request-method":
      return `method is ${or(c.HttpRequestMethodConfig?.Values ?? [])}`
    case "query-string":
      return `query has ${or((c.QueryStringConfig?.Values ?? []).map((v) => (v.Key ? `${v.Key}=${v.Value ?? ""}` : `a value ${v.Value ?? ""}`)))}`
    case "source-ip":
      return `source IP in ${or(c.SourceIpConfig?.Values ?? [])}`
    default:
      return c.Field ?? "a condition"
  }
}

/** A rule as the tester needs it: its priority ("default" last) and conditions. */
export type TestableRule = { priority: string; conditions: RuleCondition[] }

/** How one rule fared: each condition, and whether all of them matched. */
export type RuleOutcome = {
  priority: string
  matched: boolean
  conditions: { label: string; matched: boolean }[]
}

/** Rules in the order an ALB evaluates them: by number, the default last. */
export function inPriorityOrder<Rule extends { priority: string }>(rules: Rule[]): Rule[] {
  const rank = (p: string) => (p === "default" ? Number.POSITIVE_INFINITY : Number(p))
  return [...rules].sort((a, b) => rank(a.priority) - rank(b.priority))
}

/** Every rule's outcome, in priority order, and the index of the first match (the one that acts). */
export function routeRequest(
  rules: TestableRule[],
  r: TestRequest,
): { outcomes: RuleOutcome[]; winner: number } {
  const outcomes = inPriorityOrder(rules).map((rule) => {
    const conditions = rule.conditions.map((c) => ({
      label: conditionLabel(c),
      matched: conditionMatches(c, r),
    }))
    return { priority: rule.priority, matched: conditions.every((c) => c.matched), conditions }
  })
  return { outcomes, winner: outcomes.findIndex((o) => o.matched) }
}

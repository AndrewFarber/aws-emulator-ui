// WAF: its outputs, as they cross in a call, in the shapes its console works
// with. Plain functions, no React, so `just test-frontend` tests them under plain Node.

import type { Jsonified, WAFV2 } from "../sdk"
import type {
  WafIpSet,
  WafManagedRuleGroup,
  WafSampledRequest,
  WafScope,
  WafWebAcl,
} from "./client"

/** GetWebACL's output, with the web ACL it always returns. */
export type WafGetWebAclOutput = { WebACL: Jsonified<WAFV2.WebACL>; LockToken?: string }

/** The members of WebACL that UpdateWebACL takes back, besides the ones it names itself. */
const wafKeptWebAclMembers = [
  "Description",
  "DataProtectionConfig",
  "CustomResponseBodies",
  "CaptchaConfig",
  "ChallengeConfig",
  "TokenDomains",
  "AssociationConfig",
  "OnSourceDDoSProtectionConfig",
  "ApplicationConfig",
  "MonetizationConfig",
  "AnalyticsConfig",
] as const satisfies readonly (keyof WAFV2.WebACL & keyof WAFV2.UpdateWebACLRequest)[]

/**
 * A value without its null members, at every depth. The engine writes each
 * member WAF left out as null, and a union's unused variants too, so a value
 * read from WAF is sent back without them.
 */
export function wafWithoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(wafWithoutNulls)
  }
  if (typeof value !== "object" || value === null) {
    return value
  }
  const kept: Record<string, unknown> = {}
  for (const [key, member] of Object.entries(value)) {
    if (member === null) continue
    kept[key] = wafWithoutNulls(member)
  }
  return kept
}

/** One web ACL in the UI's shape, its rules by priority. */
export function toWafWebAcl(scope: WafScope, output: WafGetWebAclOutput): WafWebAcl {
  const acl = output.WebACL
  const rules = (acl.Rules ?? []).map((rule) => {
    const raw = wafWithoutNulls(rule) as Record<string, unknown>
    return { name: String(raw.Name), priority: Number(raw.Priority), raw }
  })
  return {
    scope,
    name: acl.Name ?? "",
    id: acl.Id ?? "",
    arn: acl.ARN ?? "",
    description: acl.Description ?? "",
    capacity: acl.Capacity ?? 0,
    defaultAction: acl.DefaultAction?.Block ? "Block" : "Allow",
    labelNamespace: acl.LabelNamespace ?? "",
    metricName: acl.VisibilityConfig?.MetricName ?? "",
    rules: rules.sort((a, b) => a.priority - b.priority),
  }
}

/**
 * The members of a web ACL (read without its nulls) that UpdateWebACL must be
 * sent again so they stay, leaving out an empty description, which it refuses.
 */
export function wafKeptMembers(acl: Jsonified<WAFV2.WebACL>): Record<string, unknown> {
  const kept: Record<string, unknown> = {}
  for (const member of wafKeptWebAclMembers) {
    const value = acl[member]
    // An empty description reads back as "", which UpdateWebACL refuses.
    if (value === undefined || value === "") continue
    kept[member] = value
  }
  return kept
}

/** One managed rule group of ListAvailableManagedRuleGroups. */
export function wafManagedRuleGroup(
  g: Jsonified<WAFV2.ManagedRuleGroupSummary>,
): WafManagedRuleGroup {
  return {
    vendor: g.VendorName ?? "",
    name: g.Name ?? "",
    description: g.Description ?? "",
  }
}

/** GetSampledRequests' samples in the UI's shape, newest first. */
export function wafSampledRequests(
  samples: Jsonified<WAFV2.SampledHTTPRequest>[],
): WafSampledRequest[] {
  const mapped = samples.map((s) => ({
    time: s.Timestamp ?? "",
    clientIp: s.Request?.ClientIP ?? "",
    country: s.Request?.Country ?? "",
    method: s.Request?.Method ?? "",
    uri: s.Request?.URI ?? "",
    action: s.Action ?? "",
    ruleInGroup: s.RuleNameWithinRuleGroup ?? "",
  }))
  return mapped.sort((a, b) => b.time.localeCompare(a.time))
}

/** One IP set of GetIPSet in the UI's shape. */
export function wafIpSet(scope: WafScope, ipSet: Jsonified<WAFV2.IPSet>): WafIpSet {
  return {
    scope,
    name: ipSet.Name ?? "",
    id: ipSet.Id ?? "",
    arn: ipSet.ARN ?? "",
    description: ipSet.Description ?? "",
    version: ipSet.IPAddressVersion ?? "IPV4",
    addresses: ipSet.Addresses ?? [],
  }
}

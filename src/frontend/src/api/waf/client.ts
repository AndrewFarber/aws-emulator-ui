// WAF: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { RegionParams } from "@/api/types"
import { moved, withAction } from "@/api/waf/rule-order"
import { sdkCall } from "../client"
import type { Jsonified, WAFV2 } from "../sdk"
import {
  toWafWebAcl,
  type WafGetWebAclOutput,
  wafIpSet,
  wafKeptMembers,
  wafManagedRuleGroup,
  wafSampledRequests,
  wafWithoutNulls,
} from "./map"
import { scopeWhere } from "./scope"

export { cloudFrontScopeRegion, scopeWhere } from "./scope"

/** AWS WAF (v2)'s service ID. */
const wafService = "wafv2"

/** Where a WAF resource lives: in front of regional resources, or of CloudFront. */
export type WafScope = "REGIONAL" | "CLOUDFRONT"

/** Both scopes, Regional first, with the names the app shows. */
export const wafScopes: { value: WafScope; label: string }[] = [
  { value: "REGIONAL", label: "Regional" },
  { value: "CLOUDFRONT", label: "CloudFront" },
]

/** What a web ACL does with a request no rule decided. */
export type WafDefaultAction = "Allow" | "Block"

/** Which web ACL, as every WAF call names one. */
export type WafWebAclRef = { scope: WafScope; name: string; id: string }

/** A web ACL as the list shows it. */
export type WafWebAclSummary = WafWebAclRef & {
  arn: string
  description: string
  /** Web ACL capacity units its rules use. */
  capacity: number
}

/**
 * One rule of a web ACL. raw is the rule as WAF returned it, without its
 * empty members, so an update can send it back unchanged.
 */
export type WafRule = {
  name: string
  priority: number
  raw: Record<string, unknown>
}

/** One web ACL, with its rules and the lock token it was read with. */
export type WafWebAcl = WafWebAclSummary & {
  defaultAction: WafDefaultAction
  labelNamespace: string
  rules: WafRule[]
  /** The metric name of the web ACL itself, for its default action's samples. */
  metricName: string
}

/** What the create form sends. */
export type WafNewWebAcl = {
  scope: WafScope
  name: string
  description: string
  defaultAction: WafDefaultAction
}

/** An IP set as the list shows it. */
export type WafIpSet = {
  scope: WafScope
  name: string
  id: string
  arn: string
  description: string
  version: WafIpVersion
  addresses: string[]
}

/** The IP version an IP set holds addresses of. */
export type WafIpVersion = "IPV4" | "IPV6"

/** What the IP set create form sends. */
export type WafNewIpSet = {
  scope: WafScope
  name: string
  description: string
  version: WafIpVersion
  addresses: string[]
}

/** A managed rule group a web ACL can run, such as AWSManagedRulesCommonRuleSet. */
export type WafManagedRuleGroup = { vendor: string; name: string; description: string }

/** One resource a web ACL is in front of. */
export type WafAssociation = { resourceType: WafResourceType; arn: string }

/** One request WAF sampled. */
export type WafSampledRequest = {
  time: string
  clientIp: string
  country: string
  method: string
  uri: string
  action: string
  /** The rule inside a rule group that decided it, if one did. */
  ruleInGroup: string
}

/**
 * The resource types AssociateWebACL takes that the emulator can look up,
 * with their names. CloudFront isn't one: a distribution names its web ACL itself.
 */
export const wafResourceTypes = [
  { value: "API_GATEWAY", label: "API Gateway REST API stage" },
  { value: "APPLICATION_LOAD_BALANCER", label: "Application Load Balancer" },
  { value: "APPSYNC", label: "AppSync GraphQL API" },
  { value: "COGNITO_USER_POOL", label: "Cognito user pool" },
  { value: "APP_RUNNER_SERVICE", label: "App Runner service" },
  { value: "VERIFIED_ACCESS_INSTANCE", label: "Verified Access instance" },
  { value: "AMPLIFY", label: "Amplify app" },
  { value: "AGENTCORE_GATEWAY", label: "Bedrock AgentCore gateway" },
] as const

export type WafResourceType = (typeof wafResourceTypes)[number]["value"]

/** How far back WAF keeps sampled requests. */
const wafSampleHours = 3

/** The most samples GetSampledRequests returns at once. */
const wafMaxSamples = 500

// WAF's summaries and web ACLs, as they cross in a call. Web ACLs' and IP sets'
// summaries have the same members.
type WafSummaryJson = Jsonified<WAFV2.WebACLSummary>
type WafWebAclJson = Jsonified<WAFV2.WebACL>

/** Every page of a WAF list, following NextMarker until a page comes back empty. */
async function wafListAll(
  where: RegionParams,
  operation: "ListWebACLs" | "ListIPSets",
  scope: WafScope,
): Promise<WafSummaryJson[]> {
  const items: WafSummaryJson[] = []
  let marker: string | undefined
  do {
    const output = await sdkCall<
      WAFV2.ListWebACLsRequest | WAFV2.ListIPSetsRequest,
      WAFV2.ListWebACLsResponse & WAFV2.ListIPSetsResponse
    >(scopeWhere(where, scope), wafService, operation, {
      Scope: scope,
      ...(marker ? { NextMarker: marker } : {}),
    })
    const page = (operation === "ListWebACLs" ? output.WebACLs : output.IPSets) ?? []
    items.push(...page)
    // WAF hands back a marker even on the last page, so an empty page ends the list.
    marker = page.length > 0 ? (output.NextMarker ?? undefined) : undefined
  } while (marker)
  return items
}

/** One web ACL as WAF holds it now, with a fresh lock token. */
async function wafGetWebAclJson(
  where: RegionParams,
  ref: WafWebAclRef,
): Promise<WafGetWebAclOutput> {
  const output = await sdkCall<WAFV2.GetWebACLRequest, WAFV2.GetWebACLResponse>(
    scopeWhere(where, ref.scope),
    wafService,
    "GetWebACL",
    { Scope: ref.scope, Name: ref.name, Id: ref.id },
  )
  if (!output.WebACL) {
    throw new Error(`WAF returned no web ACL for ${ref.name}`)
  }
  return { WebACL: output.WebACL, LockToken: output.LockToken }
}

/**
 * Replaces a web ACL's rules. It reads the web ACL first, for a fresh lock
 * token and the rest of its configuration, which UpdateWebACL replaces too.
 * change gets the current rules and returns the new ones.
 */
async function wafUpdateRules(
  where: RegionParams,
  ref: WafWebAclRef,
  change: (rules: Record<string, unknown>[]) => Record<string, unknown>[],
) {
  const current = await wafGetWebAclJson(where, ref)
  const acl = wafWithoutNulls(current.WebACL) as WafWebAclJson
  const rules = (acl.Rules ?? []) as Record<string, unknown>[]
  const kept = wafKeptMembers(acl)
  return sdkCall<WAFV2.UpdateWebACLRequest, WAFV2.UpdateWebACLResponse>(
    scopeWhere(where, ref.scope),
    wafService,
    "UpdateWebACL",
    {
      ...(kept as Partial<Jsonified<WAFV2.UpdateWebACLRequest>>),
      Scope: ref.scope,
      Name: ref.name,
      Id: ref.id,
      LockToken: current.LockToken,
      DefaultAction: acl.DefaultAction,
      VisibilityConfig: acl.VisibilityConfig,
      Rules: change(rules) as Jsonified<WAFV2.Rule>[],
    },
  )
}

/** The visibility settings the app gives a new web ACL or rule: metrics and samples on. */
export function wafVisibility(metricName: string) {
  return {
    MetricName: metricName,
    SampledRequestsEnabled: true,
    CloudWatchMetricsEnabled: true,
  }
}

/** One IP set as WAF holds it now, with a fresh lock token. */
async function wafGetIpSetJson(
  where: RegionParams,
  ipSet: { scope: WafScope; name: string; id: string },
) {
  const output = await sdkCall<WAFV2.GetIPSetRequest, WAFV2.GetIPSetResponse>(
    scopeWhere(where, ipSet.scope),
    wafService,
    "GetIPSet",
    { Scope: ipSet.scope, Name: ipSet.name, Id: ipSet.id },
  )
  if (!output.IPSet) {
    throw new Error(`WAF returned no IP set for ${ipSet.name}`)
  }
  return { IPSet: output.IPSet, LockToken: output.LockToken }
}

export const waf = {
  /** Every web ACL in a scope, with the capacity each one's rules use, sorted by name. */
  listWebAcls: async (where: RegionParams, scope: WafScope): Promise<WafWebAclSummary[]> => {
    const summaries = await wafListAll(where, "ListWebACLs", scope)
    // The list leaves out capacity, so each web ACL is read too.
    const acls = await Promise.all(
      summaries.map(async (s) => {
        const ref = { scope, name: s.Name ?? "", id: s.Id ?? "" }
        const output = await wafGetWebAclJson(where, ref)
        return toWafWebAcl(scope, output)
      }),
    )
    return acls.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** One web ACL by its ID, looked for in the Regional scope first, then CloudFront. */
  getWebAcl: async (where: RegionParams, id: string): Promise<WafWebAcl> => {
    for (const { value: scope } of wafScopes) {
      const summaries = await wafListAll(where, "ListWebACLs", scope)
      const found = summaries.find((s) => s.Id === id)
      if (!found) continue
      const output = await wafGetWebAclJson(where, { scope, name: found.Name ?? "", id })
      return toWafWebAcl(scope, output)
    }
    throw new Error(`No web ACL with ID ${id} on ${where.instance}.`)
  },

  /** Creates a web ACL with no rules and returns its ID. */
  createWebAcl: async (where: RegionParams, acl: WafNewWebAcl): Promise<string> => {
    const defaultAction = acl.defaultAction === "Block" ? { Block: {} } : { Allow: {} }
    const output = await sdkCall<WAFV2.CreateWebACLRequest, WAFV2.CreateWebACLResponse>(
      scopeWhere(where, acl.scope),
      wafService,
      "CreateWebACL",
      {
        Scope: acl.scope,
        Name: acl.name,
        ...(acl.description ? { Description: acl.description } : {}),
        DefaultAction: defaultAction,
        VisibilityConfig: wafVisibility(acl.name),
      },
    )
    if (!output.Summary?.Id) {
      throw new Error(`WAF returned no ID for web ACL ${acl.name}`)
    }
    return output.Summary.Id
  },

  /** Deletes a web ACL, with the lock token it has now. */
  deleteWebAcl: async (where: RegionParams, ref: WafWebAclRef) => {
    const current = await wafGetWebAclJson(where, ref)
    await sdkCall<WAFV2.DeleteWebACLRequest, WAFV2.DeleteWebACLResponse>(
      scopeWhere(where, ref.scope),
      wafService,
      "DeleteWebACL",
      { Scope: ref.scope, Name: ref.name, Id: ref.id, LockToken: current.LockToken },
    )
  },

  /**
   * Adds a rule to a web ACL, or with replacing set, puts it in place of the
   * rule of that name. rule is a whole WAF Rule.
   */
  putRule: (
    where: RegionParams,
    ref: WafWebAclRef,
    rule: Record<string, unknown>,
    replacing?: string,
  ) =>
    wafUpdateRules(where, ref, (rules) => {
      const others = rules.filter((r) => r.Name !== replacing)
      return [...others, rule]
    }),

  /** Changes one rule's action (or a group rule's override), leaving the rest as it is. */
  setRuleAction: (where: RegionParams, ref: WafWebAclRef, name: string, action: string) =>
    wafUpdateRules(where, ref, (rules) =>
      rules.map((r) => (r.Name === name ? withAction(r, action) : r)),
    ),

  /** Moves a rule one place earlier (-1) or later (+1), renumbering every priority. */
  moveRule: (where: RegionParams, ref: WafWebAclRef, name: string, delta: -1 | 1) =>
    wafUpdateRules(where, ref, (rules) => moved(rules, name, delta)),

  /** The whole web ACL as WAF returns it, formatted, without its lock token. */
  webAclJson: async (where: RegionParams, ref: WafWebAclRef): Promise<string> => {
    const current = await wafGetWebAclJson(where, ref)
    return JSON.stringify(wafWithoutNulls(current.WebACL), null, 2)
  },

  /** Removes the rule of that name from a web ACL. */
  deleteRule: (where: RegionParams, ref: WafWebAclRef, name: string) =>
    wafUpdateRules(where, ref, (rules) => rules.filter((r) => r.Name !== name)),

  /** The managed rule groups a web ACL in a scope can run. */
  listManagedRuleGroups: async (
    where: RegionParams,
    scope: WafScope,
  ): Promise<WafManagedRuleGroup[]> => {
    const groups: WafManagedRuleGroup[] = []
    let marker: string | undefined
    do {
      const output = await sdkCall<
        WAFV2.ListAvailableManagedRuleGroupsRequest,
        WAFV2.ListAvailableManagedRuleGroupsResponse
      >(scopeWhere(where, scope), wafService, "ListAvailableManagedRuleGroups", {
        Scope: scope,
        ...(marker ? { NextMarker: marker } : {}),
      })
      const page = output.ManagedRuleGroups ?? []
      for (const g of page) groups.push(wafManagedRuleGroup(g))
      marker = page.length > 0 ? (output.NextMarker ?? undefined) : undefined
    } while (marker)
    return groups
  },

  /** Every resource a web ACL is in front of, one ListResourcesForWebACL per resource type. */
  listAssociations: async (where: RegionParams, arn: string): Promise<WafAssociation[]> => {
    const perType = await Promise.all(
      wafResourceTypes.map(async ({ value }) => {
        const output = await sdkCall<
          WAFV2.ListResourcesForWebACLRequest,
          WAFV2.ListResourcesForWebACLResponse
        >(where, wafService, "ListResourcesForWebACL", { WebACLArn: arn, ResourceType: value })
        return (output.ResourceArns ?? []).map((resource) => ({
          resourceType: value,
          arn: resource,
        }))
      }),
    )
    return perType.flat()
  },

  /** Puts a web ACL in front of a resource, by the resource's ARN. */
  associate: (where: RegionParams, aclArn: string, resourceArn: string) =>
    sdkCall<WAFV2.AssociateWebACLRequest, WAFV2.AssociateWebACLResponse>(
      where,
      wafService,
      "AssociateWebACL",
      { WebACLArn: aclArn, ResourceArn: resourceArn },
    ),

  /** Takes whatever web ACL is in front of a resource away from it. */
  disassociate: (where: RegionParams, resourceArn: string) =>
    sdkCall<WAFV2.DisassociateWebACLRequest, WAFV2.DisassociateWebACLResponse>(
      where,
      wafService,
      "DisassociateWebACL",
      { ResourceArn: resourceArn },
    ),

  /**
   * The requests WAF sampled for one rule's (or the web ACL's own) metric
   * name over the last three hours, newest first.
   */
  sampledRequests: async (
    where: RegionParams,
    acl: { scope: WafScope; arn: string },
    metricName: string,
  ): Promise<WafSampledRequest[]> => {
    const end = new Date()
    // A minute inside the window, since WAF refuses a start that is three hours old.
    const start = new Date(end.getTime() - wafSampleHours * 3600_000 + 60_000)
    const output = await sdkCall<WAFV2.GetSampledRequestsRequest, WAFV2.GetSampledRequestsResponse>(
      scopeWhere(where, acl.scope),
      wafService,
      "GetSampledRequests",
      {
        WebAclArn: acl.arn,
        Scope: acl.scope,
        RuleMetricName: metricName,
        MaxItems: wafMaxSamples,
        TimeWindow: { StartTime: start.toISOString(), EndTime: end.toISOString() },
      },
    )
    return wafSampledRequests(output.SampledRequests ?? [])
  },

  /** Every IP set in a scope, with its addresses, sorted by name. */
  listIpSets: async (where: RegionParams, scope: WafScope): Promise<WafIpSet[]> => {
    const summaries = await wafListAll(where, "ListIPSets", scope)
    // The list leaves out the addresses, so each IP set is read too.
    const ipSets = await Promise.all(
      summaries.map(async (s): Promise<WafIpSet> => {
        const ref = { scope, name: s.Name ?? "", id: s.Id ?? "" }
        const output = await wafGetIpSetJson(where, ref)
        return wafIpSet(scope, output.IPSet)
      }),
    )
    return ipSets.sort((a, b) => a.name.localeCompare(b.name))
  },

  /** Creates an IP set and returns its ID. */
  createIpSet: async (where: RegionParams, ipSet: WafNewIpSet): Promise<string> => {
    const output = await sdkCall<WAFV2.CreateIPSetRequest, WAFV2.CreateIPSetResponse>(
      scopeWhere(where, ipSet.scope),
      wafService,
      "CreateIPSet",
      {
        Scope: ipSet.scope,
        Name: ipSet.name,
        ...(ipSet.description ? { Description: ipSet.description } : {}),
        IPAddressVersion: ipSet.version,
        Addresses: ipSet.addresses,
      },
    )
    if (!output.Summary?.Id) {
      throw new Error(`WAF returned no ID for IP set ${ipSet.name}`)
    }
    return output.Summary.Id
  },

  /** Replaces an IP set's addresses, with the lock token it has now; its description stays. */
  setIpSetAddresses: async (where: RegionParams, ipSet: WafIpSet, addresses: string[]) => {
    const current = await wafGetIpSetJson(where, ipSet)
    const description = current.IPSet.Description
    await sdkCall<WAFV2.UpdateIPSetRequest, WAFV2.UpdateIPSetResponse>(
      scopeWhere(where, ipSet.scope),
      wafService,
      "UpdateIPSet",
      {
        Scope: ipSet.scope,
        Name: ipSet.name,
        Id: ipSet.id,
        ...(description ? { Description: description } : {}),
        Addresses: addresses,
        LockToken: current.LockToken,
      },
    )
  },

  /** Deletes an IP set, with the lock token it has now. */
  deleteIpSet: async (where: RegionParams, ipSet: WafIpSet) => {
    const current = await wafGetIpSetJson(where, ipSet)
    await sdkCall<WAFV2.DeleteIPSetRequest, WAFV2.DeleteIPSetResponse>(
      scopeWhere(where, ipSet.scope),
      wafService,
      "DeleteIPSet",
      { Scope: ipSet.scope, Name: ipSet.name, Id: ipSet.id, LockToken: current.LockToken },
    )
  },
}

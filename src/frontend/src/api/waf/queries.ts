// WAF: TanStack Query hooks for its console, and their query keys.

import { useQuery } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import {
  type WafIpSet,
  type WafNewIpSet,
  type WafNewWebAcl,
  type WafScope,
  type WafWebAclRef,
  waf,
} from "./client"

const wafKeys = {
  all: (where: RegionParams) => ["waf", where] as const,
  webAcls: (where: RegionParams, scope: WafScope) => ["waf", where, "acls", scope] as const,
  webAcl: (where: RegionParams, id: string) => ["waf", where, "acl", id] as const,
  webAclJson: (where: RegionParams, id: string) => ["waf", where, "json", id] as const,
  associations: (where: RegionParams, arn: string) =>
    ["waf", where, "acl", "associations", arn] as const,
  samples: (where: RegionParams, arn: string, metricName: string) =>
    ["waf", where, "acl", "samples", arn, metricName] as const,
  managedRuleGroups: (where: RegionParams, scope: WafScope) =>
    ["waf", where, "managed", scope] as const,
  ipSets: (where: RegionParams, scope: WafScope) => ["waf", where, "ipsets", scope] as const,
}

/** Every web ACL in a scope. */
export function useWafWebAcls(where: RegionParams, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.webAcls(where, scope),
    queryFn: () => waf.listWebAcls(where, scope),
  })
}

/** One web ACL, by its ID, in whichever scope holds it. */
export function useWafWebAcl(where: RegionParams, id: string) {
  return useQuery({
    queryKey: wafKeys.webAcl(where, id),
    queryFn: () => waf.getWebAcl(where, id),
  })
}

/** Creates a web ACL; resolves to its ID. */
export function useCreateWafWebAcl(where: RegionParams) {
  return useChange((acl: WafNewWebAcl) => waf.createWebAcl(where, acl), wafKeys.all(where))
}

export function useDeleteWafWebAcl(where: RegionParams) {
  return useChange((ref: WafWebAclRef) => waf.deleteWebAcl(where, ref), wafKeys.all(where))
}

/** Adds a rule, or replaces the rule named in replacing. */
export function usePutWafRule(where: RegionParams, ref: WafWebAclRef) {
  return useChange(
    ({ rule, replacing }: { rule: Record<string, unknown>; replacing?: string }) =>
      waf.putRule(where, ref, rule, replacing),
    wafKeys.all(where),
  )
}

export function useSetWafRuleAction(where: RegionParams, ref: WafWebAclRef) {
  return useChange(
    ({ name, action }: { name: string; action: string }) =>
      waf.setRuleAction(where, ref, name, action),
    wafKeys.all(where),
  )
}

export function useMoveWafRule(where: RegionParams, ref: WafWebAclRef) {
  return useChange(
    ({ name, delta }: { name: string; delta: -1 | 1 }) => waf.moveRule(where, ref, name, delta),
    wafKeys.all(where),
  )
}

/** The whole web ACL as JSON, read when asked for. */
export function useWafWebAclJson(where: RegionParams, ref: WafWebAclRef, enabled: boolean) {
  return useQuery({
    queryKey: wafKeys.webAclJson(where, ref.id),
    queryFn: () => waf.webAclJson(where, ref),
    enabled,
  })
}

export function useDeleteWafRule(where: RegionParams, ref: WafWebAclRef) {
  return useChange((name: string) => waf.deleteRule(where, ref, name), wafKeys.all(where))
}

/** The managed rule groups a web ACL in a scope can run. */
export function useWafManagedRuleGroups(where: RegionParams, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.managedRuleGroups(where, scope),
    queryFn: () => waf.listManagedRuleGroups(where, scope),
  })
}

/** The resources a web ACL is in front of. */
export function useWafAssociations(where: RegionParams, arn: string) {
  return useQuery({
    queryKey: wafKeys.associations(where, arn),
    queryFn: () => waf.listAssociations(where, arn),
  })
}

export function useAssociateWafWebAcl(where: RegionParams, aclArn: string) {
  return useChange(
    (resourceArn: string) => waf.associate(where, aclArn, resourceArn),
    wafKeys.all(where),
  )
}

export function useDisassociateWafWebAcl(where: RegionParams) {
  return useChange(
    (resourceArn: string) => waf.disassociate(where, resourceArn),
    wafKeys.all(where),
  )
}

/** The requests sampled for one metric name over the last three hours. */
export function useWafSampledRequests(
  where: RegionParams,
  acl: { scope: WafScope; arn: string },
  metricName: string,
) {
  return useQuery({
    queryKey: wafKeys.samples(where, acl.arn, metricName),
    queryFn: () => waf.sampledRequests(where, acl, metricName),
  })
}

/** Every IP set in a scope, with its addresses. */
export function useWafIpSets(where: RegionParams, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.ipSets(where, scope),
    queryFn: () => waf.listIpSets(where, scope),
  })
}

/** Creates an IP set; resolves to its ID. */
export function useCreateWafIpSet(where: RegionParams) {
  return useChange((ipSet: WafNewIpSet) => waf.createIpSet(where, ipSet), wafKeys.all(where))
}

export function useSetWafIpSetAddresses(where: RegionParams) {
  return useChange(
    ({ ipSet, addresses }: { ipSet: WafIpSet; addresses: string[] }) =>
      waf.setIpSetAddresses(where, ipSet, addresses),
    wafKeys.all(where),
  )
}

export function useDeleteWafIpSet(where: RegionParams) {
  return useChange((ipSet: WafIpSet) => waf.deleteIpSet(where, ipSet), wafKeys.all(where))
}

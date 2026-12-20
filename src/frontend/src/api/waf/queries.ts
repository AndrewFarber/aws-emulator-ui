// WAF: TanStack Query hooks for its console, and their query keys.

import { useQuery } from "@tanstack/react-query"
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
  all: (instance: string) => ["waf", instance] as const,
  webAcls: (instance: string, scope: WafScope) => ["waf", instance, "acls", scope] as const,
  webAcl: (instance: string, id: string) => ["waf", instance, "acl", id] as const,
  webAclJson: (instance: string, id: string) => ["waf", instance, "json", id] as const,
  associations: (instance: string, arn: string) =>
    ["waf", instance, "acl", "associations", arn] as const,
  samples: (instance: string, arn: string, metricName: string) =>
    ["waf", instance, "acl", "samples", arn, metricName] as const,
  managedRuleGroups: (instance: string, scope: WafScope) =>
    ["waf", instance, "managed", scope] as const,
  ipSets: (instance: string, scope: WafScope) => ["waf", instance, "ipsets", scope] as const,
}

/** Every web ACL in a scope. */
export function useWafWebAcls(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.webAcls(instance, scope),
    queryFn: () => waf.listWebAcls(instance, scope),
  })
}

/** One web ACL, by its ID, in whichever scope holds it. */
export function useWafWebAcl(instance: string, id: string) {
  return useQuery({
    queryKey: wafKeys.webAcl(instance, id),
    queryFn: () => waf.getWebAcl(instance, id),
  })
}

/** Creates a web ACL; resolves to its ID. */
export function useCreateWafWebAcl(instance: string) {
  return useChange((acl: WafNewWebAcl) => waf.createWebAcl(instance, acl), wafKeys.all(instance))
}

export function useDeleteWafWebAcl(instance: string) {
  return useChange((ref: WafWebAclRef) => waf.deleteWebAcl(instance, ref), wafKeys.all(instance))
}

/** Adds a rule, or replaces the rule named in replacing. */
export function usePutWafRule(instance: string, ref: WafWebAclRef) {
  return useChange(
    ({ rule, replacing }: { rule: Record<string, unknown>; replacing?: string }) =>
      waf.putRule(instance, ref, rule, replacing),
    wafKeys.all(instance),
  )
}

export function useSetWafRuleAction(instance: string, ref: WafWebAclRef) {
  return useChange(
    ({ name, action }: { name: string; action: string }) =>
      waf.setRuleAction(instance, ref, name, action),
    wafKeys.all(instance),
  )
}

export function useMoveWafRule(instance: string, ref: WafWebAclRef) {
  return useChange(
    ({ name, delta }: { name: string; delta: -1 | 1 }) => waf.moveRule(instance, ref, name, delta),
    wafKeys.all(instance),
  )
}

/** The whole web ACL as JSON, read when asked for. */
export function useWafWebAclJson(instance: string, ref: WafWebAclRef, enabled: boolean) {
  return useQuery({
    queryKey: wafKeys.webAclJson(instance, ref.id),
    queryFn: () => waf.webAclJson(instance, ref),
    enabled,
  })
}

export function useDeleteWafRule(instance: string, ref: WafWebAclRef) {
  return useChange((name: string) => waf.deleteRule(instance, ref, name), wafKeys.all(instance))
}

/** The managed rule groups a web ACL in a scope can run. */
export function useWafManagedRuleGroups(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.managedRuleGroups(instance, scope),
    queryFn: () => waf.listManagedRuleGroups(instance, scope),
  })
}

/** The resources a web ACL is in front of. */
export function useWafAssociations(instance: string, arn: string) {
  return useQuery({
    queryKey: wafKeys.associations(instance, arn),
    queryFn: () => waf.listAssociations(instance, arn),
  })
}

export function useAssociateWafWebAcl(instance: string, aclArn: string) {
  return useChange(
    (resourceArn: string) => waf.associate(instance, aclArn, resourceArn),
    wafKeys.all(instance),
  )
}

export function useDisassociateWafWebAcl(instance: string) {
  return useChange(
    (resourceArn: string) => waf.disassociate(instance, resourceArn),
    wafKeys.all(instance),
  )
}

/** The requests sampled for one metric name over the last three hours. */
export function useWafSampledRequests(
  instance: string,
  acl: { scope: WafScope; arn: string },
  metricName: string,
) {
  return useQuery({
    queryKey: wafKeys.samples(instance, acl.arn, metricName),
    queryFn: () => waf.sampledRequests(instance, acl, metricName),
  })
}

/** Every IP set in a scope, with its addresses. */
export function useWafIpSets(instance: string, scope: WafScope) {
  return useQuery({
    queryKey: wafKeys.ipSets(instance, scope),
    queryFn: () => waf.listIpSets(instance, scope),
  })
}

/** Creates an IP set; resolves to its ID. */
export function useCreateWafIpSet(instance: string) {
  return useChange((ipSet: WafNewIpSet) => waf.createIpSet(instance, ipSet), wafKeys.all(instance))
}

export function useSetWafIpSetAddresses(instance: string) {
  return useChange(
    ({ ipSet, addresses }: { ipSet: WafIpSet; addresses: string[] }) =>
      waf.setIpSetAddresses(instance, ipSet, addresses),
    wafKeys.all(instance),
  )
}

export function useDeleteWafIpSet(instance: string) {
  return useChange((ipSet: WafIpSet) => waf.deleteIpSet(instance, ipSet), wafKeys.all(instance))
}
